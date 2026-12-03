//! Данные пользователя в том виде, в каком их получает интерфейс (перенос сериализаторов `route.ts`),
//! стандартные категории и подготовка журнала при первом обращении.

use serde_json::{json, Value};
use sqlx::sqlite::{SqliteConnection, SqliteRow};
use sqlx::Executor;
use sqlx::Row;

use crate::ctx::DateValue;
use crate::AppError;

pub fn db(error: sqlx::Error) -> AppError {
    AppError::internal(format!("Ошибка подключения к базе данных: {error}"))
}

/// Идентификатор перенесённого владельца: его категории сохранили прежние идентификаторы.
pub const LEGACY_OWNER_ID: &str = "user-admin";

/// (ключ, название, тип, значок, цвет) — 15 стандартных категорий из `constants.ts`.
pub const DEFAULT_CATEGORIES: &[(&str, &str, &str, &str, &str)] = &[
    ("cat-food", "Продукты", "expense", "ShoppingCart", "#10b981"),
    ("cat-transport", "Транспорт", "expense", "Car", "#3b82f6"),
    ("cat-housing", "Жильё и ЖКХ", "expense", "Home", "#f59e0b"),
    (
        "cat-entertainment",
        "Развлечения",
        "expense",
        "Gamepad2",
        "#8b5cf6",
    ),
    ("cat-health", "Здоровье", "expense", "Heart", "#ef4444"),
    ("cat-clothing", "Одежда", "expense", "Shirt", "#ec4899"),
    (
        "cat-education",
        "Образование",
        "expense",
        "GraduationCap",
        "#06b6d4",
    ),
    (
        "cat-cafe",
        "Кафе и рестораны",
        "expense",
        "Coffee",
        "#f97316",
    ),
    (
        "cat-subscriptions",
        "Подписки",
        "expense",
        "CreditCard",
        "#6366f1",
    ),
    (
        "cat-other-exp",
        "Прочие расходы",
        "expense",
        "MoreHorizontal",
        "#64748b",
    ),
    ("cat-salary", "Зарплата", "income", "Briefcase", "#10b981"),
    ("cat-freelance", "Фриланс", "income", "Laptop", "#3b82f6"),
    (
        "cat-investments",
        "Инвестиции",
        "income",
        "TrendingUp",
        "#f59e0b",
    ),
    ("cat-gifts", "Подарки", "income", "Gift", "#8b5cf6"),
    (
        "cat-other-inc",
        "Прочие доходы",
        "income",
        "MoreHorizontal",
        "#64748b",
    ),
];

/// Идентификатор стандартной категории пользователя: у каждого своя копия, у владельца — прежняя.
pub fn user_category_id(user_id: &str, default_id: &str) -> String {
    if user_id == LEGACY_OWNER_ID {
        return default_id.to_owned();
    }
    format!("cat-{user_id}-{}", default_id.trim_start_matches("cat-"))
}

/// Создаёт недостающие стандартные категории пользователя и их счета в плане счетов.
pub async fn seed_default_categories(
    tx: &mut SqliteConnection,
    user_id: &str,
) -> Result<(), AppError> {
    // Общие счета плана счетов нужны любой записи в журнал
    finflow_core::ensure_system_ledger_accounts(tx)
        .await
        .map_err(ledger)?;
    for (key, name, kind, icon, color) in DEFAULT_CATEGORIES {
        let id = user_category_id(user_id, key);
        let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM Category WHERE id = ?")
            .bind(&id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db)?;
        if exists.is_some() {
            continue;
        }
        sqlx::query(
            "INSERT INTO Category (id, name, type, icon, color, userId) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(*name)
        .bind(*kind)
        .bind(*icon)
        .bind(*color)
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
        finflow_core::ensure_category_ledger_account(tx, &id, kind, user_id)
            .await
            .map_err(ledger)?;
    }
    Ok(())
}

pub(crate) fn ledger(error: finflow_core::LedgerError) -> AppError {
    match error {
        finflow_core::LedgerError::Rule(rule) => AppError::bad_request(rule.to_string()),
        other => AppError::bad_request(other.to_string()),
    }
}

/// Строит журнал пользователя, если у него есть счета и категории, но ещё нет плана счетов.
/// Возвращает, построен ли журнал.
pub async fn ensure_ledger(pool: &sqlx::SqlitePool, user_id: &str) -> Result<bool, AppError> {
    let mut tx = pool.begin().await.map_err(db)?;
    let built = ensure_ledger_tx(&mut tx, user_id).await?;
    tx.commit().await.map_err(db)?;
    Ok(built)
}

/// То же внутри готовой транзакции (восстановление копии).
pub async fn ensure_ledger_tx(tx: &mut SqliteConnection, user_id: &str) -> Result<bool, AppError> {
    let (accounts,): (i64,) = sqlx::query_as("SELECT count(*) FROM Account WHERE userId = ?")
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(db)?;
    let (categories,): (i64,) = sqlx::query_as("SELECT count(*) FROM Category WHERE userId = ?")
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(db)?;
    let (ledger_accounts,): (i64,) = sqlx::query_as(
        "SELECT count(*) FROM LedgerAccount WHERE userId = ? AND ownerType != 'system'",
    )
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(db)?;
    if accounts + categories == 0 || ledger_accounts >= accounts + categories {
        return Ok(false);
    }
    finflow_core::ensure_system_ledger_accounts(tx)
        .await
        .map_err(ledger)?;
    finflow_core::rebuild_ledger(tx, user_id)
        .await
        .map_err(ledger)?;
    Ok(true)
}

/// Готовит журнал всем пользователям сразу после миграций, чтобы база была согласована
/// до первой загрузки данных и до первой резервной копии. Возвращает число построенных журналов.
pub async fn prepare_ledgers(pool: &sqlx::SqlitePool) -> Result<usize, AppError> {
    let users: Vec<(String,)> = sqlx::query_as("SELECT id FROM User ORDER BY id")
        .fetch_all(pool)
        .await
        .map_err(db)?;
    let mut built = 0;
    for (id,) in users {
        if ensure_ledger(pool, &id).await? {
            built += 1;
        }
    }
    Ok(built)
}

fn iso(row: &SqliteRow, column: &str) -> Value {
    let text: String = row.get(column);
    json!(DateValue::from_stored(&text).to_iso())
}

fn iso_opt(row: &SqliteRow, column: &str) -> Value {
    let text: Option<String> = row.get(column);
    match text.filter(|t| !t.trim().is_empty()) {
        Some(text) => json!(DateValue::from_stored(&text).to_iso()),
        None => Value::Null,
    }
}

const ACCOUNT_COLUMNS: &str = "a.id, a.name, a.type, a.balance, a.currency, a.color, a.excludeFromBalance, a.creditLimit, a.interestRate, a.gracePeriodDays, a.paymentDueDay, a.minimumPayment, CAST(a.createdAt AS TEXT) AS createdAtText, CAST(a.updatedAt AS TEXT) AS updatedAtText";

/// Счета пользователя без `userId` — так их видит интерфейс.
pub async fn load_accounts<'a, E>(exec: E, user_id: &str) -> Result<Vec<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let rows: Vec<SqliteRow> = sqlx::query(&format!(
        "SELECT {ACCOUNT_COLUMNS} FROM Account a WHERE a.userId = ? ORDER BY a.createdAt ASC"
    ))
    .bind(user_id)
    .fetch_all(exec)
    .await
    .map_err(db)?;
    Ok(rows.iter().map(account_json).collect())
}

pub fn account_json(row: &SqliteRow) -> Value {
    json!({
        "id": row.get::<String, _>("id"),
        "name": row.get::<String, _>("name"),
        "type": row.get::<String, _>("type"),
        "balance": row.get::<f64, _>("balance"),
        "currency": row.get::<String, _>("currency"),
        "color": row.get::<String, _>("color"),
        "excludeFromBalance": row.get::<bool, _>("excludeFromBalance"),
        "creditLimit": row.get::<Option<f64>, _>("creditLimit"),
        "interestRate": row.get::<Option<f64>, _>("interestRate"),
        "gracePeriodDays": row.get::<Option<i64>, _>("gracePeriodDays"),
        "paymentDueDay": row.get::<Option<i64>, _>("paymentDueDay"),
        "minimumPayment": row.get::<Option<f64>, _>("minimumPayment"),
        "createdAt": iso(row, "createdAtText"),
        "updatedAt": iso(row, "updatedAtText"),
    })
}

pub async fn account_by_id<'a, E>(
    exec: E,
    user_id: &str,
    id: &str,
) -> Result<Option<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<SqliteRow> = sqlx::query(&format!(
        "SELECT {ACCOUNT_COLUMNS} FROM Account a WHERE a.id = ? AND a.userId = ?"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(exec)
    .await
    .map_err(db)?;
    Ok(row.as_ref().map(account_json))
}

const CATEGORY_COLUMNS: &str = "id, name, type, icon, color";

fn category_json(row: &SqliteRow, prefix: &str) -> Value {
    let col = |name: &str| {
        if prefix.is_empty() {
            name.to_owned()
        } else {
            format!("{prefix}{name}")
        }
    };
    json!({
        "id": row.get::<String, _>(col("id").as_str()),
        "name": row.get::<String, _>(col("name").as_str()),
        "type": row.get::<String, _>(col("type").as_str()),
        "icon": row.get::<String, _>(col("icon").as_str()),
        "color": row.get::<String, _>(col("color").as_str()),
    })
}

/// Категории пользователя.
pub async fn load_categories<'a, E>(exec: E, user_id: &str) -> Result<Vec<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let rows: Vec<SqliteRow> = sqlx::query(&format!(
        "SELECT {CATEGORY_COLUMNS} FROM Category WHERE userId = ? ORDER BY name ASC"
    ))
    .bind(user_id)
    .fetch_all(exec)
    .await
    .map_err(db)?;
    Ok(rows.iter().map(|r| category_json(r, "")).collect())
}

pub async fn category_by_id<'a, E>(
    exec: E,
    user_id: &str,
    id: &str,
) -> Result<Option<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<SqliteRow> = sqlx::query(&format!(
        "SELECT {CATEGORY_COLUMNS} FROM Category WHERE id = ? AND userId = ?"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(exec)
    .await
    .map_err(db)?;
    Ok(row.as_ref().map(|r| category_json(r, "")))
}

const TXN_COLUMNS: &str = "t.id, t.type, t.amount, t.description, t.categoryId, t.accountId, t.toAccountId, CAST(t.date AS TEXT) AS dateText, CAST(t.createdAt AS TEXT) AS createdAtText, CAST(t.updatedAt AS TEXT) AS updatedAtText, c.id AS cid, c.name AS cname, c.type AS ctype, c.icon AS cicon, c.color AS ccolor, a.id AS aid, a.name AS aname, a.type AS atype, ta.id AS taid, ta.name AS taname, ta.type AS tatype";
const TXN_FROM: &str = "FROM \"Transaction\" t LEFT JOIN Category c ON c.id = t.categoryId LEFT JOIN Account a ON a.id = t.accountId LEFT JOIN Account ta ON ta.id = t.toAccountId";

fn transaction_json(row: &SqliteRow) -> Value {
    json!({
        "id": row.get::<String, _>("id"),
        "type": row.get::<String, _>("type"),
        "amount": row.get::<f64, _>("amount"),
        "description": row.get::<String, _>("description"),
        "categoryId": row.get::<String, _>("categoryId"),
        "accountId": row.get::<String, _>("accountId"),
        "toAccountId": row.get::<Option<String>, _>("toAccountId"),
        "date": iso(row, "dateText"),
        "createdAt": iso(row, "createdAtText"),
        "updatedAt": iso(row, "updatedAtText"),
        "category": row.get::<Option<String>, _>("cid").map(|_| category_json(row, "c")),
        "account": row.get::<Option<String>, _>("aid").map(|_| json!({"id": row.get::<String, _>("aid"), "name": row.get::<String, _>("aname"), "type": row.get::<String, _>("atype")})),
        "toAccount": row.get::<Option<String>, _>("taid").map(|_| json!({"id": row.get::<String, _>("taid"), "name": row.get::<String, _>("taname"), "type": row.get::<String, _>("tatype")})),
    })
}

/// Операции пользователя, новые первыми.
pub async fn load_transactions<'a, E>(exec: E, user_id: &str) -> Result<Vec<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let rows: Vec<SqliteRow> = sqlx::query(&format!(
        "SELECT {TXN_COLUMNS} {TXN_FROM} WHERE t.userId = ? ORDER BY t.date DESC"
    ))
    .bind(user_id)
    .fetch_all(exec)
    .await
    .map_err(db)?;
    Ok(rows.iter().map(transaction_json).collect())
}

pub async fn transaction_by_id<'a, E>(
    exec: E,
    user_id: &str,
    id: &str,
) -> Result<Option<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<SqliteRow> = sqlx::query(&format!(
        "SELECT {TXN_COLUMNS} {TXN_FROM} WHERE t.id = ? AND t.userId = ?"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(exec)
    .await
    .map_err(db)?;
    Ok(row.as_ref().map(transaction_json))
}

fn budget_json(row: &SqliteRow) -> Value {
    json!({
        "id": row.get::<String, _>("id"),
        "categoryId": row.get::<String, _>("categoryId"),
        "amount": row.get::<f64, _>("amount"),
        "month": row.get::<String, _>("month"),
        "category": row.get::<Option<String>, _>("cid").map(|_| category_json(row, "c")),
    })
}

pub async fn load_budgets<'a, E>(exec: E, user_id: &str) -> Result<Vec<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let rows: Vec<SqliteRow> = sqlx::query(
        "SELECT b.id, b.categoryId, b.amount, b.month, c.id AS cid, c.name AS cname, c.type AS ctype, c.icon AS cicon, c.color AS ccolor FROM Budget b LEFT JOIN Category c ON c.id = b.categoryId WHERE b.userId = ?",
    )
    .bind(user_id)
    .fetch_all(exec)
    .await
    .map_err(db)?;
    Ok(rows.iter().map(budget_json).collect())
}

pub async fn budget_by_id<'a, E>(
    exec: E,
    user_id: &str,
    id: &str,
) -> Result<Option<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<SqliteRow> = sqlx::query("SELECT b.id, b.categoryId, b.amount, b.month, c.id AS cid, c.name AS cname, c.type AS ctype, c.icon AS cicon, c.color AS ccolor FROM Budget b LEFT JOIN Category c ON c.id = b.categoryId WHERE b.id = ? AND b.userId = ?")
        .bind(id).bind(user_id).fetch_optional(exec).await.map_err(db)?;
    Ok(row.as_ref().map(budget_json))
}

const GOAL_COLUMNS: &str = "id, name, targetAmount, currentAmount, CAST(deadline AS TEXT) AS deadlineText, color, CAST(createdAt AS TEXT) AS createdAtText, CAST(updatedAt AS TEXT) AS updatedAtText";

fn goal_json(row: &SqliteRow) -> Value {
    json!({
        "id": row.get::<String, _>("id"),
        "name": row.get::<String, _>("name"),
        "targetAmount": row.get::<f64, _>("targetAmount"),
        "currentAmount": row.get::<f64, _>("currentAmount"),
        "deadline": iso_opt(row, "deadlineText"),
        "color": row.get::<String, _>("color"),
        "createdAt": iso(row, "createdAtText"),
        "updatedAt": iso(row, "updatedAtText"),
    })
}

pub async fn load_goals<'a, E>(exec: E, user_id: &str) -> Result<Vec<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let rows: Vec<SqliteRow> = sqlx::query(&format!(
        "SELECT {GOAL_COLUMNS} FROM Goal WHERE userId = ? ORDER BY createdAt ASC"
    ))
    .bind(user_id)
    .fetch_all(exec)
    .await
    .map_err(db)?;
    Ok(rows.iter().map(goal_json).collect())
}

pub async fn goal_by_id<'a, E>(exec: E, user_id: &str, id: &str) -> Result<Option<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<SqliteRow> = sqlx::query(&format!(
        "SELECT {GOAL_COLUMNS} FROM Goal WHERE id = ? AND userId = ?"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(exec)
    .await
    .map_err(db)?;
    Ok(row.as_ref().map(goal_json))
}

const RT_COLUMNS: &str = "r.id, r.type, r.amount, r.description, r.categoryId, r.accountId, r.frequency, r.dayOfWeek, r.dayOfMonth, CAST(r.startDate AS TEXT) AS startDateText, CAST(r.endDate AS TEXT) AS endDateText, CAST(r.lastGenerated AS TEXT) AS lastGeneratedText, r.isActive, CAST(r.createdAt AS TEXT) AS createdAtText, CAST(r.updatedAt AS TEXT) AS updatedAtText, c.id AS cid, c.name AS cname, c.type AS ctype, c.icon AS cicon, c.color AS ccolor, a.id AS aid, a.name AS aname";

fn recurring_json(row: &SqliteRow) -> Value {
    json!({
        "id": row.get::<String, _>("id"),
        "type": row.get::<String, _>("type"),
        "amount": row.get::<f64, _>("amount"),
        "description": row.get::<String, _>("description"),
        "categoryId": row.get::<String, _>("categoryId"),
        "accountId": row.get::<String, _>("accountId"),
        "frequency": row.get::<String, _>("frequency"),
        "dayOfWeek": row.get::<Option<i64>, _>("dayOfWeek"),
        "dayOfMonth": row.get::<Option<i64>, _>("dayOfMonth"),
        "startDate": iso(row, "startDateText"),
        "endDate": iso_opt(row, "endDateText"),
        "lastGenerated": iso_opt(row, "lastGeneratedText"),
        "isActive": row.get::<bool, _>("isActive"),
        "createdAt": iso(row, "createdAtText"),
        "updatedAt": iso(row, "updatedAtText"),
        "category": row.get::<Option<String>, _>("cid").map(|_| category_json(row, "c")),
        "account": row.get::<Option<String>, _>("aid").map(|_| json!({"id": row.get::<String, _>("aid"), "name": row.get::<String, _>("aname")})),
    })
}

const RT_FROM: &str = "FROM RecurringTransaction r LEFT JOIN Category c ON c.id = r.categoryId LEFT JOIN Account a ON a.id = r.accountId";

pub async fn load_recurring<'a, E>(exec: E, user_id: &str) -> Result<Vec<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let rows: Vec<SqliteRow> = sqlx::query(&format!(
        "SELECT {RT_COLUMNS} {RT_FROM} WHERE r.userId = ? ORDER BY r.createdAt ASC"
    ))
    .bind(user_id)
    .fetch_all(exec)
    .await
    .map_err(db)?;
    Ok(rows.iter().map(recurring_json).collect())
}

pub async fn recurring_by_id<'a, E>(
    exec: E,
    user_id: &str,
    id: &str,
) -> Result<Option<Value>, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<SqliteRow> = sqlx::query(&format!(
        "SELECT {RT_COLUMNS} {RT_FROM} WHERE r.id = ? AND r.userId = ?"
    ))
    .bind(id)
    .bind(user_id)
    .fetch_optional(exec)
    .await
    .map_err(db)?;
    Ok(row.as_ref().map(recurring_json))
}

/// Все данные пользователя — форма `GET /api/data` без `auth`.
pub async fn data_payload<'a, E>(exec: E, user_id: &str) -> Result<Value, AppError>
where
    E: Copy + Executor<'a, Database = sqlx::Sqlite>,
{
    Ok(json!({
        "accounts": load_accounts(exec, user_id).await?,
        "transactions": load_transactions(exec, user_id).await?,
        "categories": load_categories(exec, user_id).await?,
        "budgets": load_budgets(exec, user_id).await?,
        "goals": load_goals(exec, user_id).await?,
        "recurring": load_recurring(exec, user_id).await?,
    }))
}

/// Полный ответ `GET /api/data`: стандартные категории, журнал, данные и профиль вошедшего.
/// Общая часть HTTP-сервера и десктопа, чтобы оба транспорта отвечали одинаково.
pub async fn full_data(
    pool: &sqlx::SqlitePool,
    user: &crate::auth::UserRow,
) -> Result<Value, AppError> {
    let mut tx = pool.begin().await.map_err(db)?;
    seed_default_categories(&mut tx, &user.id).await?;
    tx.commit().await.map_err(db)?;
    ensure_ledger(pool, &user.id).await?;
    let mut payload = data_payload(pool, &user.id).await?;
    payload["auth"] = user.auth_payload();
    Ok(payload)
}

/// Счёт принадлежит пользователю.
pub async fn owned_account<'a, E>(exec: E, user_id: &str, id: &str) -> Result<bool, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<(String,)> =
        sqlx::query_as("SELECT id FROM Account WHERE id = ? AND userId = ?")
            .bind(id)
            .bind(user_id)
            .fetch_optional(exec)
            .await
            .map_err(db)?;
    Ok(row.is_some())
}

/// Категория принадлежит пользователю.
pub async fn owned_category<'a, E>(exec: E, user_id: &str, id: &str) -> Result<bool, AppError>
where
    E: Executor<'a, Database = sqlx::Sqlite>,
{
    let row: Option<(String,)> =
        sqlx::query_as("SELECT id FROM Category WHERE id = ? AND userId = ?")
            .bind(id)
            .bind(user_id)
            .fetch_optional(exec)
            .await
            .map_err(db)?;
    Ok(row.is_some())
}
