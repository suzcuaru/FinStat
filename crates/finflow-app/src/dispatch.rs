//! Единый маршрутизатор действий: перенос `POST /api/data`. Транспорт передаёт сессию и тело запроса,
//! здесь проверяются права и вызываются сценарии.

use serde_json::{json, Value};

use crate::actions;
use crate::auth::{RateLimiter, UserRow};
use crate::backups::{self, BackupStore, MAINTENANCE_MESSAGE};
use crate::ctx::Ctx;
use crate::store::{ensure_ledger, seed_default_categories};
use crate::AppError;

/// Состояние приложения, общее для обработчиков.
#[derive(Clone)]
pub struct AppState {
    pub ctx: Ctx,
    /// Резервные копии: каталог, режим обслуживания, настройки расписания.
    pub backups: BackupStore,
    /// Вход: 10 неудач за 15 минут с адреса, затем 429.
    pub login_limiter: RateLimiter,
    /// Регистрация: 20 за час с адреса, затем 429.
    pub register_limiter: RateLimiter,
    /// Доверять `X-Forwarded-For` (только за прокси).
    pub trust_proxy: bool,
}

impl AppState {
    pub fn new(ctx: Ctx, trust_proxy: bool, backups: BackupStore) -> Self {
        Self {
            ctx,
            backups,
            login_limiter: RateLimiter::new(10, 15 * 60 * 1000),
            register_limiter: RateLimiter::new(20, 60 * 60 * 1000),
            trust_proxy,
        }
    }
}

/// Выполняет действие. `session` — пользователь сессии или `None`.
pub async fn dispatch(
    state: &AppState,
    session: Option<UserRow>,
    action: &str,
    data: Value,
) -> Result<Value, AppError> {
    let maintenance = state.backups.is_maintenance();
    if action == "getAuth" {
        return Ok(match &session {
            Some(user) => {
                let mut payload = user.auth_payload();
                payload["maintenance"] = json!(maintenance);
                payload
            }
            None => {
                json!({ "isFirstLaunch": crate::auth::user_count(&state.ctx.pool).await? == 0, "maintenance": maintenance })
            }
        });
    }
    // Режим обслуживания (идёт восстановление): всё, кроме самого восстановления, получает 503
    if action != "restoreBackup" && maintenance {
        return Err(AppError::new(503, MAINTENANCE_MESSAGE));
    }
    if action == "healthCheck" {
        let _: (i64,) = sqlx::query_as("SELECT count(*) FROM User")
            .fetch_one(&state.ctx.pool)
            .await
            .map_err(crate::store::db)?;
        return Ok(json!({ "ok": true }));
    }
    if action == "checkIntegrity" {
        return actions::check_integrity(&state.ctx, session.as_ref().map(|u| u.id.as_str())).await;
    }

    // Всё остальное требует сессии; данные ограничены вошедшим пользователем
    let user = session.ok_or_else(AppError::unauthorized)?;
    let actor = user.principal();
    let ctx = &state.ctx;

    let mut tx = ctx.pool.begin().await.map_err(crate::store::db)?;
    seed_default_categories(&mut tx, &user.id).await?;
    tx.commit().await.map_err(crate::store::db)?;
    ensure_ledger(&ctx.pool, &user.id).await?;

    let v = &data;
    let s = |v: &Value| v.as_str().map(str::to_owned);

    let result = match action {
        // ─── Профиль ───
        "changePassword" => actions::change_password(ctx, &user, v).await?,
        "completeOnboarding" => {
            actions::set_user_field(ctx, &user, "onboardingCompleted", "1".into()).await?
        }
        "setAiEnabled" => {
            actions::set_user_field(
                ctx,
                &user,
                "aiEnabled",
                if v.get("enabled").and_then(Value::as_bool).unwrap_or(false) {
                    "1"
                } else {
                    "0"
                }
                .to_owned(),
            )
            .await?
        }
        "setTransactionPeriod" => {
            actions::set_user_field(
                ctx,
                &user,
                "transactionPeriod",
                s(&v["transactionPeriod"].clone())
                    .unwrap_or_else(|| v["period"].as_str().unwrap_or("this-month").to_owned()),
            )
            .await?
        }
        "setAiProviders" => {
            actions::set_user_field(
                ctx,
                &user,
                "aiProviders",
                v["providers"].as_str().unwrap_or("[]").to_owned(),
            )
            .await?;
            actions::set_user_field(
                ctx,
                &user,
                "activeAiProvider",
                v["activeProvider"].as_str().unwrap_or("").to_owned(),
            )
            .await?
        }
        "setUserName" => actions::set_user_name(ctx, &user, v).await?,

        // ─── Счета ───
        "getAccounts" => {
            json!({ "accounts": crate::store::load_accounts(&ctx.pool, &user.id).await? })
        }
        "addAccount" => actions::add_account(ctx, &actor, v).await?,
        "updateAccount" => actions::update_account(ctx, &actor, v).await?,
        "deleteAccount" => actions::delete_account(ctx, &actor, v).await?,

        // ─── Операции ───
        "getTransactions" => {
            json!({ "transactions": crate::store::load_transactions(&ctx.pool, &user.id).await? })
        }
        "addTransaction" => actions::add_transaction(ctx, &actor, v).await?,
        "updateTransaction" => actions::update_transaction(ctx, &actor, v).await?,
        "deleteTransaction" => actions::delete_transaction(ctx, &actor, v).await?,

        // ─── Категории ───
        "getCategories" => {
            json!({ "categories": crate::store::load_categories(&ctx.pool, &user.id).await? })
        }
        "addCategory" => actions::add_category(ctx, &actor, v).await?,
        "updateCategory" => actions::update_category(ctx, &actor, v).await?,
        "deleteCategory" => actions::delete_category(ctx, &actor, v).await?,
        "deleteCategoryWithAction" => actions::delete_category_with_action(ctx, &actor, v).await?,

        // ─── Бюджеты ───
        "getBudgets" => {
            json!({ "budgets": crate::store::load_budgets(&ctx.pool, &user.id).await? })
        }
        "addBudget" => actions::add_budget(ctx, &actor, v).await?,
        "updateBudget" => actions::update_budget(ctx, &actor, v).await?,
        "deleteBudget" => actions::delete_budget(ctx, &actor, v).await?,

        // ─── Цели ───
        "getGoals" => json!({ "goals": crate::store::load_goals(&ctx.pool, &user.id).await? }),
        "addGoal" => actions::add_goal(ctx, &actor, v).await?,
        "updateGoal" => actions::update_goal(ctx, &actor, v).await?,
        "deleteGoal" => actions::delete_goal(ctx, &actor, v).await?,
        "addToGoal" => actions::add_to_goal(ctx, &actor, v).await?,

        // ─── Регулярные платежи ───
        "getRecurring" => {
            json!({ "recurring": crate::store::load_recurring(&ctx.pool, &user.id).await? })
        }
        "addRecurring" => actions::add_recurring(ctx, &actor, v).await?,
        "updateRecurring" => actions::update_recurring(ctx, &actor, v).await?,
        "deleteRecurring" => actions::delete_recurring(ctx, &actor, v).await?,
        "toggleRecurring" => actions::toggle_recurring(ctx, &actor, v).await?,
        "generateRecurring" => actions::generate_recurring(ctx, &actor).await?,

        // ─── Данные ───
        "getAllData" => crate::store::data_payload(&ctx.pool, &user.id).await?,
        "importData" => actions::import_data(ctx, &actor, v).await?,
        "clearAllData" => {
            actions::clear_all_user_data(ctx, &user.id).await?;
            refreshed_payload(ctx, &user.id).await?
        }
        "resetData" => {
            crate::demo::reset_and_seed_demo_data(&ctx.pool, &user.id).await?;
            refreshed_payload(ctx, &user.id).await?
        }
        "initializeDemo" => {
            let mut tx = ctx.pool.begin().await.map_err(crate::store::db)?;
            crate::demo::seed_demo_data(&mut tx, &user.id).await?;
            finflow_core::rebuild_ledger(&mut tx, &user.id)
                .await
                .map_err(crate::store::ledger)?;
            tx.commit().await.map_err(crate::store::db)?;
            refreshed_payload(ctx, &user.id).await?
        }
        // ─── Настройки ───
        "getSettings" | "getAllSettings" => actions::get_settings(ctx, &user.id).await?,
        "setSetting" => actions::set_setting(ctx, &user.id, v).await?,

        // ─── Администрирование ───
        "listUsers" | "setUserRole" | "setUserPassword" | "deleteUser" => {
            actor.require_admin()?;
            match action {
                "listUsers" => actions::list_users(ctx).await?,
                "setUserRole" => actions::set_user_role(ctx, &actor, v).await?,
                "setUserPassword" => actions::set_user_password(ctx, v).await?,
                _ => actions::delete_user(ctx, &actor, v).await?,
            }
        }

        // ─── Резервные копии (только администратору) ───
        other if backups::actions::is_backup_action(other) => {
            actor.require_admin()?;
            let session_id = user.session_id.clone().unwrap_or_default();
            backups::actions::handle(&state.backups, &ctx.pool, &user, &session_id, action, v)
                .await?
        }

        other => {
            return Err(AppError::bad_request(format!(
                "Неизвестное действие: {other}"
            )))
        }
    };
    Ok(result)
}

/// Данные пользователя после массовой замены: `{ success: true, ...данные }`, как в legacy.
async fn refreshed_payload(ctx: &Ctx, user_id: &str) -> Result<Value, AppError> {
    let mut payload = crate::store::data_payload(&ctx.pool, user_id).await?;
    payload["success"] = json!(true);
    Ok(payload)
}
