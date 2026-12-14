//! Единый маршрутизатор действий: перенос `POST /api/data`. Транспорт передаёт сессию и тело запроса,
//! здесь проверяются права и вызываются сценарии.

use serde_json::{json, Value};

use crate::actions;
use crate::auth::{RateLimiter, UserRow};
use crate::backups::{self, BackupStore, MAINTENANCE_MESSAGE};
use crate::ctx::Ctx;
use crate::store::{ensure_ledger, seed_default_categories};
use crate::{plugins, tinkoff, AppError};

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
            finstat_core::rebuild_ledger(&mut tx, &user.id)
                .await
                .map_err(crate::store::ledger)?;
            tx.commit().await.map_err(crate::store::db)?;
            refreshed_payload(ctx, &user.id).await?
        }
        // ─── Настройки ───
        "getSettings" | "getAllSettings" => actions::get_settings(ctx, &user.id).await?,
        "setSetting" => actions::set_setting(ctx, &user.id, v).await?,

        // ─── Плагины (R5-7) ───
        "listPlugins" => plugins_payload().await,
        "getTinkoffStatus" => {
            json!({
                "pluginId": tinkoff::PLUGIN_ID,
                "connected": tinkoff::token_set(&ctx.pool).await?,
            })
        }
        "setTinkoffToken" => {
            actor.require_admin()?;
            let token = v["token"].as_str().unwrap_or("").trim();
            if token.is_empty() {
                return Err(AppError::bad_request("Введите токен Т-Инвестиций"));
            }
            if token.len() > 4096 {
                return Err(AppError::bad_request("Токен Т-Инвестиций слишком длинный"));
            }
            let key = state.backups.secret()?;
            tinkoff::save_token(&ctx.pool, &key, token).await?;
            json!({ "success": true, "connected": true })
        }
        "deleteTinkoffToken" => {
            actor.require_admin()?;
            tinkoff::delete_token(&ctx.pool).await?;
            json!({ "success": true, "connected": false })
        }
        "getPortfolio" => portfolio_payload(ctx, &state.backups).await?,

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

/// Встроенный плагин Т-Инвестиций: доступен всегда, без загрузки каталога.
fn built_in_plugin() -> Value {
    json!({
        "id": tinkoff::PLUGIN_ID,
        "name": "Т-Инвестиции",
        "description": "Счета и позиции брокерского счёта",
        "version": "1.0.0",
        "minAppVersion": "0.1.0",
        "builtIn": true,
    })
}

/// Каталог плагинов: встроенный плюс совместимые записи удалённого каталога.
/// Нет сети — возвращаем встроенный плагин и предупреждение, без ошибки запроса.
async fn plugins_payload() -> Value {
    let version = env!("CARGO_PKG_VERSION");
    let mut items = vec![built_in_plugin()];
    let mut updated = None;
    let mut warning = None;
    match plugins::fetch_catalog().await {
        Ok(catalog) => {
            updated = catalog.updated.clone();
            for plugin in catalog.plugins {
                if !plugins::is_available(&plugin, version) {
                    continue;
                }
                if items
                    .iter()
                    .any(|item| item["id"].as_str() == Some(plugin.id.as_str()))
                {
                    continue;
                }
                items.push(json!({
                    "id": plugin.id,
                    "name": plugin.name,
                    "description": plugin.description,
                    "version": plugin.version,
                    "minAppVersion": plugin.min_app_version,
                    "builtIn": false,
                }));
            }
        }
        Err(err) => warning = Some(format!("Каталог плагинов недоступен: {err}")),
    }
    json!({ "plugins": items, "updated": updated, "warning": warning })
}

/// Портфель Т-Инвестиций: счета с позициями. Сетевые ошибки попадают в поле `error`
/// вместо HTTP 500 — интерфейс показывает понятное состояние.
async fn portfolio_payload(ctx: &Ctx, backups: &BackupStore) -> Result<Value, AppError> {
    let key = backups.secret()?;
    let Some(token) = tinkoff::load_token(&ctx.pool, &key).await? else {
        return Ok(json!({ "connected": false, "accounts": [], "error": null }));
    };
    let accounts = match tinkoff::fetch_accounts(&token).await {
        Ok(list) => list,
        Err(err) => return Ok(json!({ "connected": true, "accounts": [], "error": err })),
    };
    let mut items = Vec::with_capacity(accounts.len());
    let mut errors = Vec::new();
    for account in accounts {
        let label = account
            .title
            .as_deref()
            .unwrap_or(account.id.as_str())
            .to_owned();
        let positions = match tinkoff::fetch_positions(&token, &account.id).await {
            Ok(list) => list,
            Err(err) => {
                errors.push(format!("{label}: {err}"));
                Vec::new()
            }
        };
        items.push(json!({
            "id": account.id,
            "kind": account.kind,
            "title": account.title,
            "positions": positions,
        }));
    }
    let error = if errors.is_empty() {
        None
    } else {
        Some(errors.join("; "))
    };
    Ok(json!({ "connected": true, "accounts": items, "error": error }))
}

/// Данные пользователя после массовой замены: `{ success: true, ...данные }`, как в legacy.
async fn refreshed_payload(ctx: &Ctx, user_id: &str) -> Result<Value, AppError> {
    let mut payload = crate::store::data_payload(&ctx.pool, user_id).await?;
    payload["success"] = json!(true);
    Ok(payload)
}
