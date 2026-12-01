//! Действия приложения. Перенос обработчиков `legacy/src/app/api/data/route.ts`:
//! те же проверки, те же тексты ошибок, та же форма ответов. Каждая функция получает исполнителя явно.

use chrono::TimeZone as _;
use serde_json::{json, Value};
use sqlx::SqliteConnection;

use crate::auth::UserRow;
use crate::ctx::{now_ms, parse_client_date, Ctx, DateValue};
use crate::store::*;
use crate::{AppError, Principal};
use chrono::Datelike as _;
use finflow_core::ledger::*;
use finflow_core::{OperationType, Posting};

fn text<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

fn number(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(Value::as_f64)
}

fn flag(v: &Value, key: &str) -> Option<bool> {
    v.get(key).and_then(Value::as_bool)
}

fn integer(v: &Value, key: &str) -> Option<i64> {
    v.get(key).and_then(Value::as_i64)
}

/// Дата от клиента в мс эпохи; null/пусто — NULL в базе.
fn date_ms(v: &Value, key: &str) -> Result<Option<i64>, AppError> {
    match v.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.trim().is_empty() => Ok(None),
        Some(Value::String(s)) => parse_client_date(s)
            .map(|d| Some(d.timestamp_millis()))
            .ok_or_else(|| AppError::bad_request("Некорректная дата")),
        Some(other) => other
            .as_i64()
            .map(Some)
            .ok_or_else(|| AppError::bad_request("Некорректная дата")),
    }
}

fn to_minor(amount: f64) -> i64 {
    (amount * 100.0).round() as i64
}

// ─── Счета ─────────────────────────────────────────────────────────────────

pub async fn add_account(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let id = finflow_core::new_id("acc");
    let now = now_ms();
    let opening = to_minor(number(v, "balance").unwrap_or(0.0));
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    sqlx::query(
        "INSERT INTO Account (id, name, type, balance, currency, color, excludeFromBalance, creditLimit, interestRate, gracePeriodDays, paymentDueDay, minimumPayment, createdAt, updatedAt, userId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(text(v, "name").unwrap_or(""))
    .bind(text(v, "type").unwrap_or(""))
    .bind(number(v, "balance").unwrap_or(0.0))
    .bind(text(v, "currency").unwrap_or("RUB"))
    .bind(text(v, "color").unwrap_or(""))
    .bind(flag(v, "excludeFromBalance").unwrap_or(false))
    .bind(number(v, "creditLimit"))
    .bind(number(v, "interestRate"))
    .bind(integer(v, "gracePeriodDays"))
    .bind(integer(v, "paymentDueDay"))
    .bind(number(v, "minimumPayment"))
    .bind(now)
    .bind(now)
    .bind(&actor.user_id)
    .execute(&mut *tx)
    .await
    .map_err(db)?;
    // Начальный остаток — вводная запись в журнале
    ensure_account_ledger_account(
        &mut tx,
        &id,
        text(v, "currency").unwrap_or("RUB"),
        &actor.user_id,
    )
    .await
    .map_err(ledger)?;
    if opening != 0 {
        write_ledger_entry(
            &mut tx,
            &EntryInput {
                kind: EntryKind::Opening,
                date: now,
                description: "Начальный остаток".into(),
                source: "manual".into(),
                transaction_id: None,
                related_entry_id: None,
                user_id: actor.user_id.clone(),
                postings: vec![
                    Posting {
                        ledger_account_id: id.clone(),
                        amount_minor: opening,
                    },
                    Posting {
                        ledger_account_id: EQUITY_ACCOUNT_ID.into(),
                        amount_minor: -opening,
                    },
                ],
            },
        )
        .await
        .map_err(ledger)?;
    }
    let account = account_by_id(&mut *tx, &actor.user_id, &id).await?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "account": account }))
}

pub async fn update_account(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите счёт"));
    };
    if !owned_account(&ctx.pool, &actor.user_id, id).await? {
        return Err(AppError::not_found("Счёт не найден"));
    }
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    // Остаток принадлежит журналу: запрошенный остаток становится записью-корректировкой
    if let Some(balance) = v.get("balance") {
        if !balance.is_null() {
            let requested = to_minor(
                balance
                    .as_f64()
                    .ok_or_else(|| AppError::bad_request("Некорректный остаток"))?,
            );
            let has_ledger: Option<(String,)> =
                sqlx::query_as("SELECT id FROM LedgerAccount WHERE id = ? AND userId = ?")
                    .bind(id)
                    .bind(&actor.user_id)
                    .fetch_optional(&mut *tx)
                    .await
                    .map_err(db)?;
            if has_ledger.is_none() {
                return Err(AppError::internal("Журнал проводок не содержит этот счёт"));
            }
            let current = ledger_sum(&mut tx, id).await.map_err(ledger)?;
            let delta = requested - current;
            if delta != 0 {
                write_ledger_entry(
                    &mut tx,
                    &EntryInput {
                        kind: EntryKind::Adjustment,
                        date: now_ms(),
                        description: "Корректировка остатка".into(),
                        source: "manual".into(),
                        transaction_id: None,
                        related_entry_id: None,
                        user_id: actor.user_id.clone(),
                        postings: vec![
                            Posting {
                                ledger_account_id: id.to_owned(),
                                amount_minor: delta,
                            },
                            Posting {
                                ledger_account_id: EQUITY_ACCOUNT_ID.into(),
                                amount_minor: -delta,
                            },
                        ],
                    },
                )
                .await
                .map_err(ledger)?;
            }
        }
    }
    sqlx::query(
        "UPDATE Account SET name = COALESCE(?, name), type = COALESCE(?, type), currency = COALESCE(?, currency), color = COALESCE(?, color),
            excludeFromBalance = COALESCE(?, excludeFromBalance), creditLimit = COALESCE(?, creditLimit), interestRate = COALESCE(?, interestRate),
            gracePeriodDays = COALESCE(?, gracePeriodDays), paymentDueDay = COALESCE(?, paymentDueDay), minimumPayment = COALESCE(?, minimumPayment),
            updatedAt = ? WHERE id = ?",
    )
    .bind(text(v, "name"))
    .bind(text(v, "type"))
    .bind(text(v, "currency"))
    .bind(text(v, "color"))
    .bind(flag(v, "excludeFromBalance"))
    .bind(number(v, "creditLimit"))
    .bind(number(v, "interestRate"))
    .bind(integer(v, "gracePeriodDays"))
    .bind(integer(v, "paymentDueDay"))
    .bind(number(v, "minimumPayment"))
    .bind(now_ms())
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(db)?;
    refresh_account_balances(&mut tx, &[id.to_owned()], Some(&actor.user_id))
        .await
        .map_err(ledger)?;
    let account = account_by_id(&mut *tx, &actor.user_id, id).await?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "account": account }))
}

pub async fn delete_account(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите счёт"));
    };
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    // Журнал хранит историю счёта: его счёт плана счетов архивируется, а не удаляется
    sqlx::query("UPDATE LedgerAccount SET archived = 1 WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    let deleted = sqlx::query("DELETE FROM Account WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?
        .rows_affected();
    tx.commit().await.map_err(db)?;
    if deleted == 0 {
        return Err(AppError::not_found("Счёт не найден"));
    }
    Ok(json!({ "success": true }))
}

// ─── Операции ───────────────────────────────────────────────────────────────

/// Строка операции с её журнальными полями.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct TxnRow {
    pub id: String,
    #[sqlx(rename = "type")]
    pub kind: String,
    pub amount: f64,
    pub description: String,
    #[sqlx(rename = "categoryId")]
    pub category_id: String,
    #[sqlx(rename = "accountId")]
    pub account_id: String,
    #[sqlx(rename = "toAccountId")]
    pub to_account_id: Option<String>,
    #[sqlx(rename = "dateText")]
    pub date_text: String,
}

const TXN_RAW: &str = "id, type, amount, description, categoryId, accountId, toAccountId, CAST(date AS TEXT) AS dateText";

pub async fn txn_row(
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    user_id: &str,
    id: &str,
) -> Result<Option<TxnRow>, AppError> {
    sqlx::query_as::<_, TxnRow>(&format!(
        "SELECT {TXN_RAW} FROM \"Transaction\" WHERE id = ? AND userId = ?"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(exec)
    .await
    .map_err(db)
}

fn operation_of(row: &TxnRow, user_id: &str) -> Result<OperationRecord, AppError> {
    let kind = OperationType::parse(&row.kind)
        .ok_or_else(|| AppError::bad_request(format!("Неизвестный тип операции: {}", row.kind)))?;
    Ok(OperationRecord {
        id: Some(row.id.clone()),
        user_id: user_id.to_owned(),
        kind,
        amount_minor: to_minor(row.amount),
        account_id: row.account_id.clone(),
        to_account_id: row.to_account_id.clone(),
        category_id: row.category_id.clone(),
        date: finflow_core::stored_date_ms(&row.date_text),
        description: Some(row.description.clone()),
        source: None,
    })
}

async fn check_refs(
    tx: &mut SqliteConnection,
    user_id: &str,
    account: &str,
    to: Option<&str>,
    category: &str,
) -> Result<(), AppError> {
    if !owned_account(&mut *tx, user_id, account).await? {
        return Err(AppError::bad_request("Указанный счёт не найден"));
    }
    if let Some(to) = to.filter(|t| !t.is_empty()) {
        if !owned_account(&mut *tx, user_id, to).await? {
            return Err(AppError::bad_request("Указанный счёт получателя не найден"));
        }
    }
    if !owned_category(&mut *tx, user_id, category).await? {
        return Err(AppError::bad_request("Указанная категория не найдена"));
    }
    Ok(())
}

pub async fn add_transaction(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let (account, category) = (
        text(v, "accountId").unwrap_or(""),
        text(v, "categoryId").unwrap_or(""),
    );
    let to = text(v, "toAccountId").filter(|t| !t.is_empty());
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    check_refs(&mut tx, &actor.user_id, account, to, category).await?;
    let kind = text(v, "type").unwrap_or("");
    if OperationType::parse(kind).is_none() {
        return Err(AppError::bad_request(format!(
            "Неизвестный тип операции: {kind}"
        )));
    }
    let amount = number(v, "amount").ok_or_else(|| AppError::bad_request("Укажите сумму"))?;
    let date = date_ms(v, "date")?.unwrap_or_else(now_ms);
    let id = finflow_core::new_id("txn");
    let now = now_ms();
    sqlx::query(
        "INSERT INTO \"Transaction\" (id, type, amount, description, categoryId, accountId, toAccountId, date, createdAt, updatedAt, userId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id).bind(kind).bind(amount).bind(text(v, "description").unwrap_or("")).bind(category).bind(account)
    .bind(to).bind(date).bind(now).bind(now).bind(&actor.user_id)
    .execute(&mut *tx).await.map_err(db)?;
    let row = txn_row(&mut *tx, &actor.user_id, &id)
        .await?
        .ok_or_else(|| AppError::internal("Операция не создана"))?;
    // Сначала журнал, затем остаток из него — в одной транзакции
    record_operation(&mut tx, &operation_of(&row, &actor.user_id)?)
        .await
        .map_err(ledger)?;
    let mut touched = vec![account.to_owned()];
    if let Some(to) = to {
        touched.push(to.to_owned());
    }
    refresh_account_balances(&mut tx, &touched, Some(&actor.user_id))
        .await
        .map_err(ledger)?;
    let transaction = transaction_by_id(&mut *tx, &actor.user_id, &id).await?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "transaction": transaction }))
}

pub async fn update_transaction(
    ctx: &Ctx,
    actor: &Principal,
    v: &Value,
) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите операцию"));
    };
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    let Some(old) = txn_row(&mut *tx, &actor.user_id, id).await? else {
        return Err(AppError::not_found("Транзакция не найдена"));
    };
    let next_kind = text(v, "type").unwrap_or(&old.kind).to_owned();
    let next_amount = number(v, "amount").unwrap_or(old.amount);
    let next_account = text(v, "accountId").unwrap_or(&old.account_id).to_owned();
    let next_to = match v.get("toAccountId") {
        None => old.to_account_id.clone(),
        Some(Value::Null) => None,
        Some(Value::String(s)) if s.is_empty() => None,
        Some(Value::String(s)) => Some(s.clone()),
        _ => old.to_account_id.clone(),
    };
    let next_category = text(v, "categoryId").unwrap_or(&old.category_id).to_owned();
    let next_date =
        date_ms(v, "date")?.unwrap_or_else(|| finflow_core::stored_date_ms(&old.date_text));
    check_refs(
        &mut tx,
        &actor.user_id,
        &next_account,
        next_to.as_deref(),
        &next_category,
    )
    .await?;
    let next = TxnRow {
        id: id.to_owned(),
        kind: next_kind,
        amount: next_amount,
        description: text(v, "description")
            .unwrap_or(&old.description)
            .to_owned(),
        category_id: next_category,
        account_id: next_account,
        to_account_id: next_to,
        date_text: next_date.to_string(),
    };
    let before = operation_of(&old, &actor.user_id)?;
    let after = operation_of(&next, &actor.user_id)?;
    // Записи журнала не правятся: изменение, которое двигает деньги, — сторно и новая запись
    let money_moves = touches_money(&before, &after);
    if money_moves {
        reverse_operation(&mut tx, &before, now_ms())
            .await
            .map_err(ledger)?;
    }
    sqlx::query(
        "UPDATE \"Transaction\" SET type = ?, amount = ?, description = ?, categoryId = ?, accountId = ?, toAccountId = ?, date = ?, updatedAt = ? WHERE id = ?",
    )
    .bind(&next.kind).bind(next.amount).bind(&next.description).bind(&next.category_id).bind(&next.account_id)
    .bind(next.to_account_id.as_deref()).bind(next_date).bind(now_ms()).bind(id)
    .execute(&mut *tx).await.map_err(db)?;
    if money_moves {
        record_operation(&mut tx, &after).await.map_err(ledger)?;
        let mut touched = vec![old.account_id.clone(), next.account_id.clone()];
        touched.extend(
            old.to_account_id
                .iter()
                .chain(next.to_account_id.iter())
                .cloned(),
        );
        refresh_account_balances(&mut tx, &touched, Some(&actor.user_id))
            .await
            .map_err(ledger)?;
    }
    let transaction = transaction_by_id(&mut *tx, &actor.user_id, id).await?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "transaction": transaction }))
}

pub async fn delete_transaction(
    ctx: &Ctx,
    actor: &Principal,
    v: &Value,
) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите операцию"));
    };
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    let Some(row) = txn_row(&mut *tx, &actor.user_id, id).await? else {
        return Err(AppError::not_found("Транзакция не найдена"));
    };
    reverse_operation(&mut tx, &operation_of(&row, &actor.user_id)?, now_ms())
        .await
        .map_err(ledger)?;
    sqlx::query("DELETE FROM \"Transaction\" WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    let mut touched = vec![row.account_id.clone()];
    touched.extend(row.to_account_id.iter().cloned());
    refresh_account_balances(&mut tx, &touched, Some(&actor.user_id))
        .await
        .map_err(ledger)?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "success": true }))
}

// ─── Категории ──────────────────────────────────────────────────────────────

pub async fn add_category(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    // Идентификатор несёт владельца: идентификаторы разных пользователей не совпадают
    let id = format!("cat-{}-{}", actor.user_id, uuid::Uuid::new_v4().simple());
    let (name, kind, icon, color) = (
        text(v, "name").unwrap_or(""),
        text(v, "type").unwrap_or(""),
        text(v, "icon").unwrap_or(""),
        text(v, "color").unwrap_or(""),
    );
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    sqlx::query(
        "INSERT INTO Category (id, name, type, icon, color, userId) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(name)
    .bind(kind)
    .bind(icon)
    .bind(color)
    .bind(&actor.user_id)
    .execute(&mut *tx)
    .await
    .map_err(db)?;
    ensure_category_ledger_account(&mut tx, &id, kind, &actor.user_id)
        .await
        .map_err(ledger)?;
    let category = category_by_id(&mut *tx, &actor.user_id, &id).await?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "category": category }))
}

pub async fn update_category(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите категорию"));
    };
    let updated = sqlx::query("UPDATE Category SET name = COALESCE(?, name), color = COALESCE(?, color), icon = COALESCE(?, icon) WHERE id = ? AND userId = ?")
        .bind(text(v, "name")).bind(text(v, "color")).bind(text(v, "icon")).bind(id).bind(&actor.user_id)
        .execute(&ctx.pool).await.map_err(db)?.rows_affected();
    if updated == 0 {
        return Err(AppError::not_found("Категория не найдена"));
    }
    Ok(json!({ "category": category_by_id(&ctx.pool, &actor.user_id, id).await? }))
}

pub async fn delete_category(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите категорию"));
    };
    if DEFAULT_CATEGORIES
        .iter()
        .any(|(key, ..)| user_category_id(&actor.user_id, key) == id)
    {
        return Err(AppError::bad_request(
            "Нельзя удалить стандартную категорию",
        ));
    }
    // Счёт плана счетов уходит, только если журнал его не использовал
    sqlx::query("DELETE FROM LedgerAccount WHERE id = ? AND userId = ? AND NOT EXISTS (SELECT 1 FROM Posting WHERE ledgerAccountId = LedgerAccount.id)")
        .bind(id).bind(&actor.user_id).execute(&ctx.pool).await.map_err(db)?;
    let deleted = sqlx::query("DELETE FROM Category WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::not_found("Категория не найдена"));
    }
    Ok(json!({ "success": true }))
}

pub async fn delete_category_with_action(
    ctx: &Ctx,
    actor: &Principal,
    v: &Value,
) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите категорию"));
    };
    let mode = text(v, "deleteMode").unwrap_or("");
    let target = text(v, "targetCategoryId").filter(|t| !t.is_empty());
    if mode == "move" && target.is_none() {
        return Err(AppError::bad_request(
            "Не указана целевая категория для переноса",
        ));
    }
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    if !owned_category(&mut *tx, &actor.user_id, id).await? {
        return Err(AppError::not_found("Категория не найдена"));
    }
    if let Some(target) = target {
        if !owned_category(&mut *tx, &actor.user_id, target).await? {
            return Err(AppError::bad_request("Целевая категория не найдена"));
        }
    }
    let rows: Vec<TxnRow> = sqlx::query_as(&format!(
        "SELECT {TXN_RAW} FROM \"Transaction\" WHERE categoryId = ? AND userId = ?"
    ))
    .bind(id)
    .bind(&actor.user_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(db)?;
    // Каждая затронутая операция отменяется, а перенесённая записывается заново
    let mut touched: Vec<String> = Vec::new();
    for row in &rows {
        reverse_operation(&mut tx, &operation_of(row, &actor.user_id)?, now_ms())
            .await
            .map_err(ledger)?;
        touched.push(row.account_id.clone());
        touched.extend(row.to_account_id.iter().cloned());
    }
    if let Some(target) = target {
        for table in ["\"Transaction\"", "Budget", "RecurringTransaction"] {
            sqlx::query(&format!(
                "UPDATE {table} SET categoryId = ? WHERE categoryId = ? AND userId = ?"
            ))
            .bind(target)
            .bind(id)
            .bind(&actor.user_id)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        }
        for row in &rows {
            let mut moved = operation_of(row, &actor.user_id)?;
            moved.category_id = target.to_owned();
            record_operation(&mut tx, &moved).await.map_err(ledger)?;
        }
    } else {
        for table in ["\"Transaction\"", "Budget", "RecurringTransaction"] {
            sqlx::query(&format!(
                "DELETE FROM {table} WHERE categoryId = ? AND userId = ?"
            ))
            .bind(id)
            .bind(&actor.user_id)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        }
    }
    sqlx::query("UPDATE LedgerAccount SET archived = 1 WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    sqlx::query("DELETE FROM Category WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    refresh_account_balances(&mut tx, &touched, Some(&actor.user_id))
        .await
        .map_err(ledger)?;
    tx.commit().await.map_err(db)?;
    let (transaction_count,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM \"Transaction\" WHERE userId = ?")
            .bind(&actor.user_id)
            .fetch_one(&ctx.pool)
            .await
            .map_err(db)?;
    let (budget_count,): (i64,) = sqlx::query_as("SELECT count(*) FROM Budget WHERE userId = ?")
        .bind(&actor.user_id)
        .fetch_one(&ctx.pool)
        .await
        .map_err(db)?;
    Ok(
        json!({ "success": true, "transactionCount": transaction_count, "budgetCount": budget_count }),
    )
}

// ─── Бюджеты, цели, регулярные платежи ──────────────────────────────────────

pub async fn add_budget(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let category = text(v, "categoryId").unwrap_or("");
    if !owned_category(&ctx.pool, &actor.user_id, category).await? {
        return Err(AppError::bad_request("Указанная категория не найдена"));
    }
    let id = finflow_core::new_id("bgt");
    sqlx::query(
        "INSERT INTO Budget (id, categoryId, amount, month, userId) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(category)
    .bind(number(v, "amount").unwrap_or(0.0))
    .bind(text(v, "month").unwrap_or(""))
    .bind(&actor.user_id)
    .execute(&ctx.pool)
    .await
    .map_err(db)?;
    Ok(json!({ "budget": budget_by_id(&ctx.pool, &actor.user_id, &id).await? }))
}

pub async fn update_budget(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите бюджет"));
    };
    if budget_by_id(&ctx.pool, &actor.user_id, id).await?.is_none() {
        return Err(AppError::not_found("Бюджет не найден"));
    }
    if let Some(category) = text(v, "categoryId") {
        if !owned_category(&ctx.pool, &actor.user_id, category).await? {
            return Err(AppError::bad_request("Указанная категория не найдена"));
        }
    }
    sqlx::query("UPDATE Budget SET categoryId = COALESCE(?, categoryId), amount = COALESCE(?, amount), month = COALESCE(?, month) WHERE id = ?")
        .bind(text(v, "categoryId")).bind(number(v, "amount")).bind(text(v, "month")).bind(id)
        .execute(&ctx.pool).await.map_err(db)?;
    Ok(json!({ "budget": budget_by_id(&ctx.pool, &actor.user_id, id).await? }))
}

pub async fn delete_budget(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите бюджет"));
    };
    let deleted = sqlx::query("DELETE FROM Budget WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::not_found("Бюджет не найден"));
    }
    Ok(json!({ "success": true }))
}

pub async fn add_goal(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let id = finflow_core::new_id("goal");
    sqlx::query("INSERT INTO Goal (id, name, targetAmount, currentAmount, deadline, color, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(&id).bind(text(v, "name").unwrap_or("")).bind(number(v, "targetAmount").unwrap_or(0.0))
        .bind(number(v, "currentAmount").unwrap_or(0.0)).bind(date_ms(v, "deadline")?).bind(text(v, "color").unwrap_or("#3b82f6"))
        .bind(now_ms()).bind(now_ms()).bind(&actor.user_id)
        .execute(&ctx.pool).await.map_err(db)?;
    Ok(json!({ "goal": goal_by_id(&ctx.pool, &actor.user_id, &id).await? }))
}

pub async fn update_goal(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите цель"));
    };
    if goal_by_id(&ctx.pool, &actor.user_id, id).await?.is_none() {
        return Err(AppError::not_found("Цель не найдена"));
    }
    sqlx::query("UPDATE Goal SET name = COALESCE(?, name), targetAmount = COALESCE(?, targetAmount), currentAmount = COALESCE(?, currentAmount), color = COALESCE(?, color), updatedAt = ? WHERE id = ?")
        .bind(text(v, "name")).bind(number(v, "targetAmount")).bind(number(v, "currentAmount")).bind(text(v, "color")).bind(now_ms()).bind(id)
        .execute(&ctx.pool).await.map_err(db)?;
    if v.get("deadline").is_some() {
        sqlx::query("UPDATE Goal SET deadline = ? WHERE id = ?")
            .bind(date_ms(v, "deadline")?)
            .bind(id)
            .execute(&ctx.pool)
            .await
            .map_err(db)?;
    }
    Ok(json!({ "goal": goal_by_id(&ctx.pool, &actor.user_id, id).await? }))
}

pub async fn delete_goal(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите цель"));
    };
    let deleted = sqlx::query("DELETE FROM Goal WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::not_found("Цель не найдена"));
    }
    Ok(json!({ "success": true }))
}

pub async fn add_to_goal(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите цель"));
    };
    let Some(goal) = goal_by_id(&ctx.pool, &actor.user_id, id).await? else {
        return Err(AppError::not_found("Цель не найдена"));
    };
    let target = goal["targetAmount"].as_f64().unwrap_or(0.0);
    let current =
        goal["currentAmount"].as_f64().unwrap_or(0.0) + number(v, "amount").unwrap_or(0.0);
    sqlx::query("UPDATE Goal SET currentAmount = ?, updatedAt = ? WHERE id = ?")
        .bind(target.min(current))
        .bind(now_ms())
        .bind(id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?;
    Ok(json!({ "goal": goal_by_id(&ctx.pool, &actor.user_id, id).await? }))
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct RecurringRow {
    id: String,
    #[sqlx(rename = "type")]
    kind: String,
    amount: f64,
    description: String,
    #[sqlx(rename = "categoryId")]
    category_id: String,
    #[sqlx(rename = "accountId")]
    account_id: String,
    frequency: String,
    #[sqlx(rename = "startDateText")]
    start_date: String,
    #[sqlx(rename = "endDateText")]
    end_date: Option<String>,
    #[sqlx(rename = "lastGeneratedText")]
    last_generated: Option<String>,
}

const RT_RAW: &str = "id, type, amount, description, categoryId, accountId, frequency, CAST(startDate AS TEXT) AS startDateText, CAST(endDate AS TEXT) AS endDateText, CAST(lastGenerated AS TEXT) AS lastGeneratedText";

/// Пора ли создавать операцию из шаблона (как `date-fns differenceIn…` ≥ 1 периода).
fn recurring_is_due(row: &RecurringRow, today: chrono::NaiveDateTime) -> bool {
    let local = |ms: i64| {
        chrono::Local
            .timestamp_millis_opt(ms)
            .single()
            .map(|d| d.naive_local())
    };
    let Some(start) = local(finflow_core::stored_date_ms(&row.start_date)) else {
        return false;
    };
    if start > today {
        return false;
    }
    if let Some(end) = row
        .end_date
        .as_deref()
        .map(finflow_core::stored_date_ms)
        .and_then(local)
    {
        if end < today {
            return false;
        }
    }
    let last = row
        .last_generated
        .as_deref()
        .map(finflow_core::stored_date_ms)
        .and_then(local)
        .unwrap_or(start);
    let passed = match row.frequency.as_str() {
        "daily" => (today - last).num_days() >= 1,
        "weekly" => (today - last).num_weeks() >= 1,
        "monthly" => {
            let months =
                (today.year() - last.year()) * 12 + (today.month() as i32 - last.month() as i32);
            months >= 1 && (months > 1 || today.day() >= last.day())
        }
        "yearly" => {
            let years = today.year() - last.year();
            years >= 1 && (years > 1 || (today.month(), today.day()) >= (last.month(), last.day()))
        }
        _ => false,
    };
    passed
}

pub async fn generate_recurring(ctx: &Ctx, actor: &Principal) -> Result<Value, AppError> {
    let now = now_ms();
    let today = chrono::Local
        .timestamp_millis_opt(now)
        .single()
        .map(|d| d.naive_local())
        .unwrap_or_default();
    let rows: Vec<RecurringRow> = sqlx::query_as(&format!(
        "SELECT {RT_RAW} FROM RecurringTransaction WHERE isActive = 1 AND userId = ?"
    ))
    .bind(&actor.user_id)
    .fetch_all(&ctx.pool)
    .await
    .map_err(db)?;
    let due: Vec<&RecurringRow> = rows.iter().filter(|r| recurring_is_due(r, today)).collect();
    // Все созданные операции и остатки — в одной транзакции
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    let mut touched = Vec::new();
    for row in &due {
        let id = finflow_core::new_id("txn");
        sqlx::query("INSERT INTO \"Transaction\" (id, type, amount, description, categoryId, accountId, date, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&id).bind(&row.kind).bind(row.amount).bind(&row.description).bind(&row.category_id).bind(&row.account_id)
            .bind(now).bind(now).bind(now).bind(&actor.user_id).execute(&mut *tx).await.map_err(db)?;
        // У шаблона нет счёта получателя: перевод деньги не двигает
        if row.kind != "transfer" {
            let txn = TxnRow {
                id: id.clone(),
                kind: row.kind.clone(),
                amount: row.amount,
                description: row.description.clone(),
                category_id: row.category_id.clone(),
                account_id: row.account_id.clone(),
                to_account_id: None,
                date_text: now.to_string(),
            };
            record_operation(&mut tx, &operation_of(&txn, &actor.user_id)?)
                .await
                .map_err(ledger)?;
        }
        sqlx::query(
            "UPDATE RecurringTransaction SET lastGenerated = ?, updatedAt = ? WHERE id = ?",
        )
        .bind(now)
        .bind(now)
        .bind(&row.id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
        touched.push(row.account_id.clone());
    }
    refresh_account_balances(&mut tx, &touched, Some(&actor.user_id))
        .await
        .map_err(ledger)?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "createdCount": due.len() }))
}

pub async fn add_recurring(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let (category, account) = (
        text(v, "categoryId").unwrap_or(""),
        text(v, "accountId").unwrap_or(""),
    );
    if !owned_category(&ctx.pool, &actor.user_id, category).await? {
        return Err(AppError::bad_request("Указанная категория не найдена"));
    }
    if !owned_account(&ctx.pool, &actor.user_id, account).await? {
        return Err(AppError::bad_request("Указанный счёт не найден"));
    }
    let id = finflow_core::new_id("rt");
    let now = now_ms();
    sqlx::query(
        "INSERT INTO RecurringTransaction (id, type, amount, description, categoryId, accountId, frequency, dayOfWeek, dayOfMonth, startDate, endDate, isActive, createdAt, updatedAt, userId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id).bind(text(v, "type").unwrap_or("")).bind(number(v, "amount").unwrap_or(0.0)).bind(text(v, "description").unwrap_or(""))
    .bind(category).bind(account).bind(text(v, "frequency").unwrap_or("")).bind(integer(v, "dayOfWeek")).bind(integer(v, "dayOfMonth"))
    .bind(date_ms(v, "startDate")?.unwrap_or(now)).bind(date_ms(v, "endDate")?).bind(flag(v, "isActive").unwrap_or(true))
    .bind(now).bind(now).bind(&actor.user_id)
    .execute(&ctx.pool).await.map_err(db)?;
    Ok(json!({ "recurring": recurring_by_id(&ctx.pool, &actor.user_id, &id).await? }))
}

pub async fn update_recurring(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите шаблон"));
    };
    if recurring_by_id(&ctx.pool, &actor.user_id, id)
        .await?
        .is_none()
    {
        return Err(AppError::not_found("Повторяющаяся транзакция не найдена"));
    }
    if let Some(category) = text(v, "categoryId") {
        if !owned_category(&ctx.pool, &actor.user_id, category).await? {
            return Err(AppError::bad_request("Указанная категория не найдена"));
        }
    }
    if let Some(account) = text(v, "accountId") {
        if !owned_account(&ctx.pool, &actor.user_id, account).await? {
            return Err(AppError::bad_request("Указанный счёт не найден"));
        }
    }
    sqlx::query(
        "UPDATE RecurringTransaction SET type = COALESCE(?, type), amount = COALESCE(?, amount), description = COALESCE(?, description), categoryId = COALESCE(?, categoryId),
            accountId = COALESCE(?, accountId), frequency = COALESCE(?, frequency), dayOfWeek = COALESCE(?, dayOfWeek), dayOfMonth = COALESCE(?, dayOfMonth),
            startDate = COALESCE(?, startDate), endDate = COALESCE(?, endDate), isActive = COALESCE(?, isActive), updatedAt = ? WHERE id = ?",
    )
    .bind(text(v, "type")).bind(number(v, "amount")).bind(text(v, "description")).bind(text(v, "categoryId"))
    .bind(text(v, "accountId")).bind(text(v, "frequency")).bind(integer(v, "dayOfWeek")).bind(integer(v, "dayOfMonth"))
    .bind(date_ms(v, "startDate")?).bind(date_ms(v, "endDate")?).bind(flag(v, "isActive")).bind(now_ms()).bind(id)
    .execute(&ctx.pool).await.map_err(db)?;
    Ok(json!({ "recurring": recurring_by_id(&ctx.pool, &actor.user_id, id).await? }))
}

pub async fn delete_recurring(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите шаблон"));
    };
    let deleted = sqlx::query("DELETE FROM RecurringTransaction WHERE id = ? AND userId = ?")
        .bind(id)
        .bind(&actor.user_id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?
        .rows_affected();
    if deleted == 0 {
        return Err(AppError::not_found("Повторяющаяся транзакция не найдена"));
    }
    Ok(json!({ "success": true }))
}

pub async fn toggle_recurring(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(id) = text(v, "id") else {
        return Err(AppError::bad_request("Укажите шаблон"));
    };
    let updated = sqlx::query("UPDATE RecurringTransaction SET isActive = NOT isActive, updatedAt = ? WHERE id = ? AND userId = ?")
        .bind(now_ms()).bind(id).bind(&actor.user_id).execute(&ctx.pool).await.map_err(db)?.rows_affected();
    if updated == 0 {
        return Err(AppError::not_found("Повторяющаяся транзакция не найдена"));
    }
    Ok(json!({ "recurring": recurring_by_id(&ctx.pool, &actor.user_id, id).await? }))
}

// ─── Профиль, настройки, данные ─────────────────────────────────────────────

pub async fn change_password(ctx: &Ctx, user: &UserRow, v: &Value) -> Result<Value, AppError> {
    let (Some(current), Some(new)) = (text(v, "currentPassword"), text(v, "newPassword")) else {
        return Err(AppError::bad_request("Укажите текущий и новый пароль"));
    };
    if let Some(error) = crate::auth::validate_password(Some(new)) {
        return Err(AppError::bad_request(error));
    }
    if !crate::auth::verify_password(current, &user.password_hash) {
        return Err(AppError::bad_request("Неверный текущий пароль"));
    }
    // Новый хеш заодно заменяет прежний формат
    sqlx::query("UPDATE User SET passwordHash = ?, updatedAt = ? WHERE id = ?")
        .bind(crate::auth::hash_password(new)?)
        .bind(now_ms())
        .bind(&user.id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?;
    Ok(json!({ "success": true }))
}

pub async fn set_user_field(
    ctx: &Ctx,
    user: &UserRow,
    column: &str,
    value: String,
) -> Result<Value, AppError> {
    // Имя колонки — только из этого списка
    let column = [
        "name",
        "onboardingCompleted",
        "aiEnabled",
        "transactionPeriod",
        "aiProviders",
        "activeAiProvider",
    ]
    .iter()
    .find(|c| **c == column)
    .copied()
    .unwrap_or("name");
    sqlx::query(&format!(
        "UPDATE User SET {column} = ?, updatedAt = ? WHERE id = ?"
    ))
    .bind(value)
    .bind(now_ms())
    .bind(&user.id)
    .execute(&ctx.pool)
    .await
    .map_err(db)?;
    Ok(json!({ "success": true }))
}

pub async fn set_user_name(ctx: &Ctx, user: &UserRow, v: &Value) -> Result<Value, AppError> {
    if let Some(error) = crate::auth::validate_name(text(v, "name")) {
        return Err(AppError::bad_request(error));
    }
    let name = text(v, "name").unwrap_or("").trim().to_owned();
    if crate::auth::find_user_by_name(&ctx.pool, &name)
        .await?
        .is_some_and(|other| other.id != user.id)
    {
        return Err(AppError::new(409, "Это имя уже занято"));
    }
    sqlx::query("UPDATE User SET name = ?, updatedAt = ? WHERE id = ?")
        .bind(name)
        .bind(now_ms())
        .bind(&user.id)
        .execute(&ctx.pool)
        .await
        .map_err(db)?;
    Ok(json!({ "success": true }))
}

pub async fn get_settings(ctx: &Ctx, user_id: &str) -> Result<Value, AppError> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key, value FROM Setting WHERE userId = ?")
            .bind(user_id)
            .fetch_all(&ctx.pool)
            .await
            .map_err(db)?;
    let settings: serde_json::Map<String, Value> =
        rows.into_iter().map(|(k, v)| (k, json!(v))).collect();
    Ok(json!({ "settings": settings }))
}

pub async fn set_setting(ctx: &Ctx, user_id: &str, v: &Value) -> Result<Value, AppError> {
    let (Some(key), Some(value)) = (text(v, "key"), text(v, "value")) else {
        return Err(AppError::bad_request("Нужны ключ и значение"));
    };
    let now = now_ms();
    let updated =
        sqlx::query("UPDATE Setting SET value = ?, updatedAt = ? WHERE userId = ? AND key = ?")
            .bind(value)
            .bind(now)
            .bind(user_id)
            .bind(key)
            .execute(&ctx.pool)
            .await
            .map_err(db)?
            .rows_affected();
    if updated == 0 {
        sqlx::query("INSERT INTO Setting (id, key, value, updatedAt, userId, scope) VALUES (?, ?, ?, ?, ?, 'synced')")
            .bind(finflow_core::new_id("set")).bind(key).bind(value).bind(now).bind(user_id).execute(&ctx.pool).await.map_err(db)?;
    }
    Ok(json!({ "success": true }))
}

pub async fn check_integrity(ctx: &Ctx, user_id: Option<&str>) -> Result<Value, AppError> {
    let mut conn = ctx.pool.acquire().await.map_err(db)?;
    // Без сессии проверяются все, с сессией — только balances этого пользователя
    let report = ledger_integrity(&mut conn, user_id).await.map_err(ledger)?;
    drop(conn);
    if !report.mismatches.is_empty() {
        let mut tx = ctx.pool.begin().await.map_err(db)?;
        refresh_account_balances(&mut tx, &[], user_id)
            .await
            .map_err(ledger)?;
        tx.commit().await.map_err(db)?;
    }
    Ok(
        json!({ "ok": true, "ledger": { "correctedBalances": report.mismatches.len(), "unbalancedEntries": report.unbalanced_entries } }),
    )
}

// ─── Администрирование ──────────────────────────────────────────────────────

fn is_valid_role(role: &str) -> bool {
    role == "admin" || role == "user"
}

async fn admin_count(pool: &sqlx::SqlitePool) -> Result<i64, AppError> {
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM User WHERE role = 'admin'")
        .fetch_one(pool)
        .await
        .map_err(db)?;
    Ok(count)
}

pub async fn list_users(ctx: &Ctx) -> Result<Value, AppError> {
    let rows: Vec<(String, String, String, String)> = sqlx::query_as(
        "SELECT id, name, role, CAST(createdAt AS TEXT) FROM User ORDER BY createdAt ASC",
    )
    .fetch_all(&ctx.pool)
    .await
    .map_err(db)?;
    let users: Vec<Value> = rows.into_iter().map(|(id, name, role, created)| json!({ "id": id, "name": name, "role": role, "createdAt": DateValue::from_stored(&created).to_iso() })).collect();
    Ok(json!({ "users": users }))
}

/// Сменить роль: не себе и не последнему администратору.
pub async fn set_user_role(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(role) = text(v, "role").filter(|r| is_valid_role(r)) else {
        return Err(AppError::bad_request(
            "Роль может быть только admin или user",
        ));
    };
    let Some(target) = text(v, "userId") else {
        return Err(AppError::bad_request("Укажите пользователя"));
    };
    if target == actor.user_id {
        return Err(AppError::bad_request("Нельзя изменить собственную роль"));
    }
    let Some(user) = crate::auth::find_user(&ctx.pool, target).await? else {
        return Err(AppError::not_found("Пользователь не найден"));
    };
    if user.role == "admin" && admin_count(&ctx.pool).await? <= 1 {
        return Err(AppError::bad_request(
            "Нельзя лишить роли последнего администратора",
        ));
    }
    sqlx::query("UPDATE User SET role = ?, updatedAt = ? WHERE id = ?")
        .bind(role)
        .bind(now_ms())
        .bind(target)
        .execute(&ctx.pool)
        .await
        .map_err(db)?;
    Ok(json!({ "success": true }))
}

pub async fn set_user_password(ctx: &Ctx, v: &Value) -> Result<Value, AppError> {
    if let Some(error) = crate::auth::validate_password(text(v, "newPassword")) {
        return Err(AppError::bad_request(error));
    }
    let Some(target) = text(v, "userId") else {
        return Err(AppError::bad_request("Укажите пользователя"));
    };
    if crate::auth::find_user(&ctx.pool, target).await?.is_none() {
        return Err(AppError::not_found("Пользователь не найден"));
    }
    sqlx::query("UPDATE User SET passwordHash = ?, updatedAt = ? WHERE id = ?")
        .bind(crate::auth::hash_password(
            text(v, "newPassword").unwrap_or(""),
        )?)
        .bind(now_ms())
        .bind(target)
        .execute(&ctx.pool)
        .await
        .map_err(db)?;
    Ok(json!({ "success": true }))
}

pub async fn delete_user(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let Some(target) = text(v, "userId") else {
        return Err(AppError::bad_request("Укажите пользователя"));
    };
    if target == actor.user_id {
        return Err(AppError::bad_request(
            "Нельзя удалить собственную учётную запись",
        ));
    }
    let Some(user) = crate::auth::find_user(&ctx.pool, target).await? else {
        return Err(AppError::not_found("Пользователь не найден"));
    };
    if user.role == "admin" && admin_count(&ctx.pool).await? <= 1 {
        return Err(AppError::bad_request(
            "Нельзя удалить последнего администратора",
        ));
    }
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    // Сначала проводки: их внешние ключи указывают на счета, которые удалит каскад
    sqlx::query("DELETE FROM Posting WHERE entryId IN (SELECT id FROM Entry WHERE userId = ?)")
        .bind(target)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    sqlx::query("DELETE FROM User WHERE id = ?")
        .bind(target)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "success": true }))
}

/// Удаляет все данные пользователя; остаются стандартные категории. Затем журнал пересобирается.
pub async fn clear_all_user_data(ctx: &Ctx, user_id: &str) -> Result<(), AppError> {
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    for table in [
        "Budget",
        "Goal",
        "RecurringTransaction",
        "\"Transaction\"",
        "Account",
        "OutboxItem",
        "ReceiptDraft",
    ] {
        sqlx::query(&format!("DELETE FROM {table} WHERE userId = ?"))
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
    }
    let defaults: Vec<String> = DEFAULT_CATEGORIES
        .iter()
        .map(|(key, ..)| user_category_id(user_id, key))
        .collect();
    let categories: Vec<(String,)> = sqlx::query_as("SELECT id FROM Category WHERE userId = ?")
        .bind(user_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(db)?;
    for (id,) in categories {
        if !defaults.contains(&id) {
            sqlx::query("DELETE FROM Category WHERE id = ?")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(db)?;
        }
    }
    sqlx::query("DELETE FROM Posting WHERE entryId IN (SELECT id FROM Entry WHERE userId = ?)")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    sqlx::query("DELETE FROM Entry WHERE userId = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    sqlx::query("DELETE FROM LedgerAccount WHERE userId = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    refresh_account_balances(&mut tx, &[], Some(user_id))
        .await
        .map_err(ledger)?;
    tx.commit().await.map_err(db)?;
    Ok(())
}

/// Импорт: свои строки обновляются, новые создаются, чужие идентификаторы пропускаются.
pub async fn import_data(ctx: &Ctx, actor: &Principal, v: &Value) -> Result<Value, AppError> {
    let mut skipped = 0usize;
    let user_id = &actor.user_id;
    let mut tx = ctx.pool.begin().await.map_err(db)?;

    for cat in v
        .get("categories")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let Some(id) = text(cat, "id") else { continue };
        let own = owned_category(&mut *tx, user_id, id).await?;
        let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM Category WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db)?;
        if own {
            sqlx::query("UPDATE Category SET name = ?, type = ?, icon = ?, color = ? WHERE id = ?")
                .bind(text(cat, "name").unwrap_or(""))
                .bind(text(cat, "type").unwrap_or(""))
                .bind(text(cat, "icon").unwrap_or(""))
                .bind(text(cat, "color").unwrap_or(""))
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(db)?;
        } else if exists.is_none() {
            let kind = text(cat, "type").unwrap_or("");
            sqlx::query("INSERT INTO Category (id, name, type, icon, color, userId) VALUES (?, ?, ?, ?, ?, ?)")
                .bind(id).bind(text(cat, "name").unwrap_or("")).bind(kind).bind(text(cat, "icon").unwrap_or("")).bind(text(cat, "color").unwrap_or("")).bind(user_id)
                .execute(&mut *tx).await.map_err(db)?;
            ensure_category_ledger_account(&mut tx, id, kind, user_id)
                .await
                .map_err(ledger)?;
        } else {
            skipped += 1;
        }
    }

    for acc in v
        .get("accounts")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let Some(id) = text(acc, "id") else { continue };
        let own = owned_account(&mut *tx, user_id, id).await?;
        let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM Account WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db)?;
        if own {
            sqlx::query("UPDATE Account SET name = ?, type = ?, balance = ?, currency = ?, color = ?, updatedAt = ? WHERE id = ?")
                .bind(text(acc, "name").unwrap_or("")).bind(text(acc, "type").unwrap_or("")).bind(number(acc, "balance").unwrap_or(0.0))
                .bind(text(acc, "currency").unwrap_or("RUB")).bind(text(acc, "color").unwrap_or("")).bind(now_ms()).bind(id)
                .execute(&mut *tx).await.map_err(db)?;
        } else if exists.is_none() {
            let now = now_ms();
            let created = date_ms(acc, "createdAt")?.unwrap_or(now);
            let currency = text(acc, "currency").unwrap_or("RUB").to_owned();
            sqlx::query("INSERT INTO Account (id, name, type, balance, currency, color, excludeFromBalance, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)")
                .bind(id).bind(text(acc, "name").unwrap_or("")).bind(text(acc, "type").unwrap_or("")).bind(number(acc, "balance").unwrap_or(0.0))
                .bind(&currency).bind(text(acc, "color").unwrap_or("")).bind(created).bind(now).bind(user_id)
                .execute(&mut *tx).await.map_err(db)?;
            ensure_account_ledger_account(&mut tx, id, &currency, user_id)
                .await
                .map_err(ledger)?;
        } else {
            skipped += 1;
        }
    }

    for txn in v
        .get("transactions")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let Some(id) = text(txn, "id") else { continue };
        let to = text(txn, "toAccountId").filter(|t| !t.is_empty());
        let refs_owned = owned_account(&mut *tx, user_id, text(txn, "accountId").unwrap_or(""))
            .await?
            && match to {
                Some(t) => owned_account(&mut *tx, user_id, t).await?,
                None => true,
            }
            && owned_category(&mut *tx, user_id, text(txn, "categoryId").unwrap_or("")).await?;
        let own = refs_owned && txn_row(&mut *tx, user_id, id).await?.is_some();
        let exists: Option<(String,)> =
            sqlx::query_as("SELECT id FROM \"Transaction\" WHERE id = ?")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(db)?;
        if own {
            sqlx::query("UPDATE \"Transaction\" SET type = ?, amount = ?, description = ?, categoryId = ?, accountId = ?, toAccountId = ?, date = ?, updatedAt = ? WHERE id = ?")
                .bind(text(txn, "type").unwrap_or("")).bind(number(txn, "amount").unwrap_or(0.0)).bind(text(txn, "description").unwrap_or(""))
                .bind(text(txn, "categoryId").unwrap_or("")).bind(text(txn, "accountId").unwrap_or("")).bind(to).bind(date_ms(txn, "date")?).bind(now_ms()).bind(id)
                .execute(&mut *tx).await.map_err(db)?;
        } else if refs_owned && exists.is_none() {
            let now = now_ms();
            sqlx::query("INSERT INTO \"Transaction\" (id, type, amount, description, categoryId, accountId, toAccountId, date, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(id).bind(text(txn, "type").unwrap_or("")).bind(number(txn, "amount").unwrap_or(0.0)).bind(text(txn, "description").unwrap_or(""))
                .bind(text(txn, "categoryId").unwrap_or("")).bind(text(txn, "accountId").unwrap_or("")).bind(to).bind(date_ms(txn, "date")?.unwrap_or(now))
                .bind(date_ms(txn, "createdAt")?.unwrap_or(now)).bind(now).bind(user_id)
                .execute(&mut *tx).await.map_err(db)?;
        } else {
            skipped += 1;
        }
    }

    for bgt in v
        .get("budgets")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let Some(id) = text(bgt, "id") else { continue };
        let refs_owned =
            owned_category(&mut *tx, user_id, text(bgt, "categoryId").unwrap_or("")).await?;
        let own = refs_owned && budget_by_id(&mut *tx, user_id, id).await?.is_some();
        let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM Budget WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db)?;
        if own {
            sqlx::query("UPDATE Budget SET categoryId = ?, amount = ?, month = ? WHERE id = ?")
                .bind(text(bgt, "categoryId").unwrap_or(""))
                .bind(number(bgt, "amount").unwrap_or(0.0))
                .bind(text(bgt, "month").unwrap_or(""))
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(db)?;
        } else if refs_owned && exists.is_none() {
            sqlx::query(
                "INSERT INTO Budget (id, categoryId, amount, month, userId) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(id)
            .bind(text(bgt, "categoryId").unwrap_or(""))
            .bind(number(bgt, "amount").unwrap_or(0.0))
            .bind(text(bgt, "month").unwrap_or(""))
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        } else {
            skipped += 1;
        }
    }

    for goal in v
        .get("goals")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let Some(id) = text(goal, "id") else { continue };
        let own = goal_by_id(&mut *tx, user_id, id).await?.is_some();
        let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM Goal WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db)?;
        if own {
            sqlx::query("UPDATE Goal SET name = ?, targetAmount = ?, currentAmount = ?, deadline = ?, color = ?, updatedAt = ? WHERE id = ?")
                .bind(text(goal, "name").unwrap_or("")).bind(number(goal, "targetAmount").unwrap_or(0.0)).bind(number(goal, "currentAmount").unwrap_or(0.0))
                .bind(date_ms(goal, "deadline")?).bind(text(goal, "color").unwrap_or("")).bind(now_ms()).bind(id)
                .execute(&mut *tx).await.map_err(db)?;
        } else if exists.is_none() {
            let now = now_ms();
            sqlx::query("INSERT INTO Goal (id, name, targetAmount, currentAmount, deadline, color, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(id).bind(text(goal, "name").unwrap_or("")).bind(number(goal, "targetAmount").unwrap_or(0.0)).bind(number(goal, "currentAmount").unwrap_or(0.0))
                .bind(date_ms(goal, "deadline")?).bind(text(goal, "color").unwrap_or("#3b82f6")).bind(now).bind(now).bind(user_id)
                .execute(&mut *tx).await.map_err(db)?;
        } else {
            skipped += 1;
        }
    }

    for rt in v
        .get("recurringTransactions")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let Some(id) = text(rt, "id") else { continue };
        let refs_owned = owned_account(&mut *tx, user_id, text(rt, "accountId").unwrap_or(""))
            .await?
            && owned_category(&mut *tx, user_id, text(rt, "categoryId").unwrap_or("")).await?;
        let own = refs_owned && recurring_by_id(&mut *tx, user_id, id).await?.is_some();
        let exists: Option<(String,)> =
            sqlx::query_as("SELECT id FROM RecurringTransaction WHERE id = ?")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(db)?;
        let start = date_ms(rt, "startDate")?.unwrap_or_else(now_ms);
        let end = date_ms(rt, "endDate")?;
        let last = match rt.get("lastGenerated") {
            Some(Value::String(s)) if !s.trim().is_empty() => Some(finflow_core::stored_date_ms(s)),
            _ => None,
        };
        let active = flag(rt, "isActive").unwrap_or(true);
        if own {
            sqlx::query("UPDATE RecurringTransaction SET type = ?, amount = ?, description = ?, categoryId = ?, accountId = ?, frequency = ?, dayOfWeek = ?, dayOfMonth = ?, startDate = ?, endDate = ?, lastGenerated = ?, isActive = ?, updatedAt = ? WHERE id = ?")
                .bind(text(rt, "type").unwrap_or("")).bind(number(rt, "amount").unwrap_or(0.0)).bind(text(rt, "description").unwrap_or(""))
                .bind(text(rt, "categoryId").unwrap_or("")).bind(text(rt, "accountId").unwrap_or("")).bind(text(rt, "frequency").unwrap_or(""))
                .bind(integer(rt, "dayOfWeek")).bind(integer(rt, "dayOfMonth")).bind(start).bind(end).bind(last).bind(active).bind(now_ms()).bind(id)
                .execute(&mut *tx).await.map_err(db)?;
        } else if refs_owned && exists.is_none() {
            let now = now_ms();
            sqlx::query("INSERT INTO RecurringTransaction (id, type, amount, description, categoryId, accountId, frequency, dayOfWeek, dayOfMonth, startDate, endDate, lastGenerated, isActive, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .bind(id).bind(text(rt, "type").unwrap_or("")).bind(number(rt, "amount").unwrap_or(0.0)).bind(text(rt, "description").unwrap_or(""))
                .bind(text(rt, "categoryId").unwrap_or("")).bind(text(rt, "accountId").unwrap_or("")).bind(text(rt, "frequency").unwrap_or(""))
                .bind(integer(rt, "dayOfWeek")).bind(integer(rt, "dayOfMonth")).bind(start).bind(end).bind(last).bind(active).bind(now).bind(now).bind(user_id)
                .execute(&mut *tx).await.map_err(db)?;
        } else {
            skipped += 1;
        }
    }

    // Набор данных пользователя заменён: журнал строится заново из новых строк
    rebuild_ledger(&mut tx, user_id).await.map_err(ledger)?;
    tx.commit().await.map_err(db)?;
    Ok(json!({ "success": true, "skipped": skipped }))
}
