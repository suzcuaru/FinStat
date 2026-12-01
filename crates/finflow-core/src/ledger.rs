//! Журнал проводок — источник истины для остатков. Перенос `ledger.ts` из legacy.
//!
//! - Записи только добавляются; исправление — сторно и новая запись.
//! - Сумма проводок записи равна нулю, иначе запись отклоняется.
//! - `Account.balance` пишется только пересчётом из журнала (`refresh_account_balances`)
//!   и в той же транзакции, что и запись в журнал.
//! - Все функции принимают владельца: пересчёты одного пользователя не трогают чужие.

use sqlx::SqliteConnection;

use crate::db::now_iso;
use crate::money::Kopecks;
use crate::postings::{
    build_postings, negate_postings, postings_balance, LedgerRuleError, Operation, OperationType,
    Posting,
};

pub const EQUITY_ACCOUNT_ID: &str = "equity-opening";
pub const UNCATEGORIZED_EXPENSE_ID: &str = "uncategorized-expense";
pub const UNCATEGORIZED_INCOME_ID: &str = "uncategorized-income";

/// Общие системные счета плана счетов (без владельца).
const SYSTEM_ACCOUNTS: &[(&str, &str)] = &[
    (EQUITY_ACCOUNT_ID, "equity"),
    (UNCATEGORIZED_EXPENSE_ID, "expense"),
    (UNCATEGORIZED_INCOME_ID, "income"),
];

/// Ошибка журнала. Текст на русском.
#[derive(Debug, thiserror::Error)]
pub enum LedgerError {
    #[error("{0}")]
    Rule(#[from] LedgerRuleError),
    #[error("Проводка не может быть пустой")]
    EmptyEntry,
    #[error("Сумма проводок записи не равна нулю (расхождение {0} коп.)")]
    Unbalanced(i64),
    #[error("База данных: {0}")]
    Db(#[from] sqlx::Error),
}

/// Виды записей журнала.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    Transaction,
    Reversal,
    Opening,
    Adjustment,
}

impl EntryKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Transaction => "transaction",
            Self::Reversal => "reversal",
            Self::Opening => "opening",
            Self::Adjustment => "adjustment",
        }
    }
}

/// Операция для записи в журнал. `amount_minor` — сумма в копейках.
#[derive(Debug, Clone)]
pub struct OperationRecord {
    pub id: Option<String>,
    pub user_id: String,
    pub kind: OperationType,
    pub amount_minor: i64,
    pub account_id: String,
    pub to_account_id: Option<String>,
    pub category_id: String,
    /// Дата операции, мс эпохи.
    pub date: i64,
    pub description: Option<String>,
    pub source: Option<String>,
}

/// Запись журнала перед записью в базу.
#[derive(Debug, Clone)]
pub struct EntryInput {
    pub kind: EntryKind,
    /// Дата записи, мс эпохи.
    pub date: i64,
    pub description: String,
    pub source: String,
    pub transaction_id: Option<String>,
    pub related_entry_id: Option<String>,
    pub user_id: String,
    pub postings: Vec<Posting>,
}

/// Дата из хранилища (число мс или текст `ГГГГ-ММ-ДД[ ЧЧ:ММ:СС]`) в мс эпохи. Текст без зоны читается как UTC.
pub fn stored_date_ms(text: &str) -> i64 {
    let t = text.trim();
    if !t.is_empty() && t.chars().all(|c| c.is_ascii_digit()) {
        return t.parse().unwrap_or(0);
    }
    let b = t.as_bytes();
    if b.len() < 10 || b[4] != 45 || b[7] != 45 {
        return 0;
    }
    let num = |a: usize, z: usize| t.get(a..z).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let (y, m, d) = (num(0, 4), num(5, 7), num(8, 10));
    let (hh, mi, ss) = if b.len() >= 19 {
        (num(11, 13), num(14, 16), num(17, 19))
    } else {
        (0, 0, 0)
    };
    (days_from_civil(y, m, d) * 86_400 + hh * 3600 + mi * 60 + ss) * 1000
}

/// Дней от 1970-01-01 до даты (алгоритм Говарда Хиннанта).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + (153 * mp + 2) / 5 + d - 1;
    era * 146_097 + doe - 719_468
}

/// Идентификатор вида `<префикс>-<32 hex>`.
pub fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4().simple())
}

/// Записывает запись с проводками. Возвращает идентификатор записи.
pub async fn write_ledger_entry(
    tx: &mut SqliteConnection,
    input: &EntryInput,
) -> Result<String, LedgerError> {
    if input.postings.is_empty() {
        return Err(LedgerError::EmptyEntry);
    }
    let balance = postings_balance(&input.postings);
    if balance != 0 {
        return Err(LedgerError::Unbalanced(balance));
    }
    let id = new_id("ent");
    sqlx::query(
        "INSERT INTO Entry (id, kind, date, description, source, transactionId, relatedEntryId, createdAt, userId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(input.kind.as_str())
    .bind(input.date)
    .bind(&input.description)
    .bind(&input.source)
    .bind(input.transaction_id.as_deref())
    .bind(input.related_entry_id.as_deref())
    .bind(now_iso())
    .bind(&input.user_id)
    .execute(&mut *tx)
    .await?;
    for posting in &input.postings {
        sqlx::query(
            "INSERT INTO Posting (id, entryId, ledgerAccountId, amountMinor) VALUES (?, ?, ?, ?)",
        )
        .bind(new_id("pos"))
        .bind(&id)
        .bind(&posting.ledger_account_id)
        .bind(posting.amount_minor)
        .execute(&mut *tx)
        .await?;
    }
    Ok(id)
}

/// Счёт плана счетов категории; для отсутствующей категории — общий счёт «Без категории».
async fn resolve_category_account(
    tx: &mut SqliteConnection,
    operation: &OperationRecord,
) -> Result<Option<String>, LedgerError> {
    if operation.kind == OperationType::Transfer {
        return Ok(None);
    }
    let exists: Option<(String,)> =
        sqlx::query_as("SELECT id FROM Category WHERE id = ? AND userId = ?")
            .bind(&operation.category_id)
            .bind(&operation.user_id)
            .fetch_optional(&mut *tx)
            .await?;
    Ok(Some(match exists {
        Some((id,)) => id,
        None => match operation.kind {
            OperationType::Income => UNCATEGORIZED_INCOME_ID.to_owned(),
            _ => UNCATEGORIZED_EXPENSE_ID.to_owned(),
        },
    }))
}

async fn postings_for(
    tx: &mut SqliteConnection,
    operation: &OperationRecord,
) -> Result<Vec<Posting>, LedgerError> {
    let category = resolve_category_account(tx, operation).await?;
    build_postings(
        &Operation {
            kind: operation.kind,
            amount_minor: operation.amount_minor,
            account_id: operation.account_id.clone(),
            to_account_id: operation.to_account_id.clone(),
        },
        category.as_deref(),
    )
    .map_err(LedgerError::Rule)
}

/// Записывает операцию в журнал; запись носит идентификатор операции.
pub async fn record_operation(
    tx: &mut SqliteConnection,
    operation: &OperationRecord,
) -> Result<String, LedgerError> {
    let postings = postings_for(tx, operation).await?;
    write_ledger_entry(
        tx,
        &EntryInput {
            kind: EntryKind::Transaction,
            date: operation.date,
            description: operation.description.clone().unwrap_or_default(),
            source: operation
                .source
                .clone()
                .unwrap_or_else(|| "manual".to_owned()),
            transaction_id: operation.id.clone(),
            related_entry_id: None,
            user_id: operation.user_id.clone(),
            postings,
        },
    )
    .await
}

/// Записывает запись, в точности отменяющую операцию. Исходная запись сохраняется.
pub async fn reverse_operation(
    tx: &mut SqliteConnection,
    operation: &OperationRecord,
    when: i64,
) -> Result<String, LedgerError> {
    // У изменённой операции несколько записей; отменяется самая свежая.
    let original: Option<(String,)> = match operation.id.as_deref() {
        Some(id) => sqlx::query_as(
            "SELECT id FROM Entry WHERE transactionId = ? AND kind = 'transaction' AND userId = ?
                 ORDER BY createdAt DESC LIMIT 1",
        )
        .bind(id)
        .bind(&operation.user_id)
        .fetch_optional(&mut *tx)
        .await?,
        None => None,
    };
    let postings = negate_postings(&postings_for(tx, operation).await?);
    write_ledger_entry(
        tx,
        &EntryInput {
            kind: EntryKind::Reversal,
            date: when,
            description: operation.description.clone().unwrap_or_default(),
            source: operation
                .source
                .clone()
                .unwrap_or_else(|| "manual".to_owned()),
            transaction_id: None,
            related_entry_id: original.map(|(id,)| id),
            user_id: operation.user_id.clone(),
            postings,
        },
    )
    .await
}

/// Движет ли изменение операции деньги (нужны ли сторно и новая запись).
pub fn touches_money(before: &OperationRecord, after: &OperationRecord) -> bool {
    before.kind != after.kind
        || before.amount_minor != after.amount_minor
        || before.account_id != after.account_id
        || before.to_account_id != after.to_account_id
        || before.category_id != after.category_id
}

/// Остаток счёта плана счетов по журналу, в копейках.
pub async fn ledger_sum(
    tx: &mut SqliteConnection,
    ledger_account_id: &str,
) -> Result<i64, LedgerError> {
    let (sum,): (Option<i64>,) =
        sqlx::query_as("SELECT SUM(amountMinor) FROM Posting WHERE ledgerAccountId = ?")
            .bind(ledger_account_id)
            .fetch_one(&mut *tx)
            .await?;
    Ok(sum.unwrap_or(0))
}

/// Создаёт общие системные счета плана счетов, если их нет.
pub async fn ensure_system_ledger_accounts(tx: &mut SqliteConnection) -> Result<(), LedgerError> {
    for (id, kind) in SYSTEM_ACCOUNTS {
        sqlx::query(
            "INSERT INTO LedgerAccount (id, kind, ownerType, currency, archived, createdAt, userId)
             VALUES (?, ?, 'system', 'RUB', 0, ?, NULL)
             ON CONFLICT(id) DO NOTHING",
        )
        .bind(id)
        .bind(kind)
        .bind(now_iso())
        .execute(&mut *tx)
        .await?;
    }
    Ok(())
}

/// Счёт плана счетов для счёта пользователя.
pub async fn ensure_account_ledger_account(
    tx: &mut SqliteConnection,
    account_id: &str,
    currency: &str,
    user_id: &str,
) -> Result<(), LedgerError> {
    sqlx::query(
        "INSERT INTO LedgerAccount (id, kind, ownerType, currency, archived, createdAt, userId)
         VALUES (?, 'asset', 'account', ?, 0, ?, ?)
         ON CONFLICT(id) DO NOTHING",
    )
    .bind(account_id)
    .bind(currency)
    .bind(now_iso())
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    Ok(())
}

/// Счёт плана счетов для категории.
pub async fn ensure_category_ledger_account(
    tx: &mut SqliteConnection,
    category_id: &str,
    category_type: &str,
    user_id: &str,
) -> Result<(), LedgerError> {
    let kind = if category_type == "income" {
        "income"
    } else {
        "expense"
    };
    sqlx::query(
        "INSERT INTO LedgerAccount (id, kind, ownerType, currency, archived, createdAt, userId)
         VALUES (?, ?, 'category', 'RUB', 0, ?, ?)
         ON CONFLICT(id) DO NOTHING",
    )
    .bind(category_id)
    .bind(kind)
    .bind(now_iso())
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    Ok(())
}

/// Пересчитывает `Account.balance` из журнала для указанных счетов (или всех счетов пользователя).
/// Должно выполняться в той же транзакции, что и запись в журнал.
pub async fn refresh_account_balances(
    tx: &mut SqliteConnection,
    account_ids: &[String],
    user_id: Option<&str>,
) -> Result<(), LedgerError> {
    let accounts: Vec<(String,)> = if !account_ids.is_empty() {
        let mut all = Vec::new();
        for id in account_ids {
            let row: Option<(String,)> = sqlx::query_as("SELECT id FROM Account WHERE id = ?")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?;
            if let Some(row) = row {
                all.push(row);
            }
        }
        all
    } else {
        sqlx::query_as("SELECT id FROM Account WHERE (? IS NULL OR userId = ?)")
            .bind(user_id)
            .bind(user_id)
            .fetch_all(&mut *tx)
            .await?
    };
    for (id,) in accounts {
        let minor = ledger_sum(tx, &id).await?;
        sqlx::query("UPDATE Account SET balance = ? WHERE id = ?")
            .bind(minor as f64 / 100.0)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    Ok(())
}

/// Результат проверки целостности журнала.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct LedgerIntegrity {
    /// Записи, сумма проводок которых не равна нулю.
    pub unbalanced_entries: i64,
    /// Счета, у которых хранимый остаток отличается от журнала.
    pub mismatches: Vec<BalanceMismatch>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BalanceMismatch {
    pub account_id: String,
    pub stored_minor: i64,
    pub ledger_minor: i64,
}

/// Сравнивает хранимые остатки с журналом и считает записи, не сходящиеся в ноль.
pub async fn ledger_integrity(
    tx: &mut SqliteConnection,
    user_id: Option<&str>,
) -> Result<LedgerIntegrity, LedgerError> {
    let (unbalanced,): (i64,) = sqlx::query_as(
        "SELECT count(*) FROM (
            SELECT p.entryId, SUM(p.amountMinor) AS s
            FROM Posting p JOIN Entry e ON e.id = p.entryId
            WHERE (? IS NULL OR e.userId = ?)
            GROUP BY p.entryId HAVING s != 0
        )",
    )
    .bind(user_id)
    .bind(user_id)
    .fetch_one(&mut *tx)
    .await?;

    let accounts: Vec<(String, f64)> =
        sqlx::query_as("SELECT id, balance FROM Account WHERE (? IS NULL OR userId = ?)")
            .bind(user_id)
            .bind(user_id)
            .fetch_all(&mut *tx)
            .await?;

    let mut mismatches = Vec::new();
    for (id, balance) in accounts {
        let ledger_minor = ledger_sum(tx, &id).await?;
        let stored_minor = (balance * 100.0).round() as i64;
        if stored_minor != ledger_minor {
            mismatches.push(BalanceMismatch {
                account_id: id,
                stored_minor,
                ledger_minor,
            });
        }
    }
    Ok(LedgerIntegrity {
        unbalanced_entries: unbalanced,
        mismatches,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::SqlitePool;

    async fn fresh_db(tag: &str) -> SqlitePool {
        let dir =
            std::env::temp_dir().join(format!("finflow-ledger-test-{tag}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = crate::db::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();
        pool
    }

    async fn seed_user_and_accounts(pool: &SqlitePool, user_id: &str) {
        let mut tx = pool.begin().await.unwrap();
        ensure_system_ledger_accounts(&mut tx).await.unwrap();
        sqlx::query("INSERT INTO User (id, name, passwordHash, role, onboardingCompleted, aiEnabled, transactionPeriod, aiProviders, activeAiProvider, createdAt, updatedAt) VALUES (?, 'u', 'x', 'user', 0, 0, 'this-month', '[]', '', '2026-01-01', '2026-01-01')")
            .bind(user_id).execute(&mut *tx).await.unwrap();
        for (id, bal) in [("acc-cash", 100.0), ("acc-bank", 0.0)] {
            sqlx::query("INSERT INTO Account (id, name, type, balance, currency, color, excludeFromBalance, createdAt, updatedAt, userId) VALUES (?, ?, 'cash', ?, 'RUB', '#000000', 0, '2026-01-01', '2026-01-01', ?)")
                .bind(id).bind(id).bind(bal).bind(user_id).execute(&mut *tx).await.unwrap();
            ensure_account_ledger_account(&mut tx, id, "RUB", user_id)
                .await
                .unwrap();
        }
        sqlx::query("INSERT INTO Category (id, name, type, icon, color, userId) VALUES ('cat-food', 'Еда', 'expense', 'i', '#000000', ?)")
            .bind(user_id).execute(&mut *tx).await.unwrap();
        ensure_category_ledger_account(&mut tx, "cat-food", "expense", user_id)
            .await
            .unwrap();
        // Начальный остаток счёта — вводная запись против общего счёта капитала.
        write_ledger_entry(
            &mut tx,
            &EntryInput {
                kind: EntryKind::Opening,
                date: 1_704_067_200_000,
                description: "Начальный остаток".into(),
                source: "manual".into(),
                transaction_id: None,
                related_entry_id: None,
                user_id: user_id.into(),
                postings: vec![
                    Posting {
                        ledger_account_id: "acc-cash".into(),
                        amount_minor: 10_000,
                    },
                    Posting {
                        ledger_account_id: EQUITY_ACCOUNT_ID.into(),
                        amount_minor: -10_000,
                    },
                ],
            },
        )
        .await
        .unwrap();
        tx.commit().await.unwrap();
    }

    /// Строка операции, на которую ссылается запись журнала (внешний ключ Entry.transactionId).
    async fn insert_transaction(pool: &SqlitePool, user_id: &str, id: &str) {
        sqlx::query("INSERT INTO \"Transaction\" (id, type, amount, description, categoryId, accountId, toAccountId, date, createdAt, updatedAt, userId) VALUES (?, ?, 25, '', 'cat-food', 'acc-cash', NULL, '2026-01-15', '2026-01-15', '2026-01-15', ?)")
            .bind(id).bind("expense").bind(user_id).execute(pool).await.unwrap();
    }

    fn op(
        user: &str,
        id: Option<&str>,
        kind: OperationType,
        amount: i64,
        account: &str,
        to: Option<&str>,
        category: &str,
    ) -> OperationRecord {
        OperationRecord {
            id: id.map(str::to_owned),
            user_id: user.into(),
            kind,
            amount_minor: amount,
            account_id: account.into(),
            to_account_id: to.map(str::to_owned),
            category_id: category.into(),
            date: 1_768_435_200_000,
            description: None,
            source: None,
        }
    }

    #[tokio::test]
    async fn expense_updates_balance_from_journal() {
        let pool = fresh_db("expense").await;
        seed_user_and_accounts(&pool, "u1").await;
        insert_transaction(&pool, "u1", "txn-1").await;
        let mut tx = pool.begin().await.unwrap();
        record_operation(
            &mut tx,
            &op(
                "u1",
                Some("txn-1"),
                OperationType::Expense,
                2_500,
                "acc-cash",
                None,
                "cat-food",
            ),
        )
        .await
        .unwrap();
        refresh_account_balances(&mut tx, &["acc-cash".into()], Some("u1"))
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let (balance,): (f64,) =
            sqlx::query_as("SELECT balance FROM Account WHERE id = 'acc-cash'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(balance, 75.0);
        assert_eq!(
            ledger_sum(&mut pool.acquire().await.unwrap(), "cat-food")
                .await
                .unwrap(),
            2_500
        );
    }

    #[tokio::test]
    async fn reversal_restores_balance_and_keeps_original_entry() {
        let pool = fresh_db("reversal").await;
        seed_user_and_accounts(&pool, "u1").await;
        insert_transaction(&pool, "u1", "txn-1").await;
        let operation = op(
            "u1",
            Some("txn-1"),
            OperationType::Income,
            5_000,
            "acc-cash",
            None,
            "cat-food",
        );
        let mut tx = pool.begin().await.unwrap();
        let entry = record_operation(&mut tx, &operation).await.unwrap();
        let reversal = reverse_operation(&mut tx, &operation, 1_768_521_600_000)
            .await
            .unwrap();
        refresh_account_balances(&mut tx, &["acc-cash".into()], Some("u1"))
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let (balance,): (f64,) =
            sqlx::query_as("SELECT balance FROM Account WHERE id = 'acc-cash'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(balance, 100.0);
        let (related, kind): (Option<String>, String) =
            sqlx::query_as("SELECT relatedEntryId, kind FROM Entry WHERE id = ?")
                .bind(&reversal)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(related, Some(entry));
        assert_eq!(kind, "reversal");
        let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM Entry")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 3); // opening + transaction + reversal
    }

    #[tokio::test]
    async fn unbalanced_entry_is_rejected_and_writes_nothing() {
        let pool = fresh_db("unbalanced").await;
        seed_user_and_accounts(&pool, "u1").await;
        insert_transaction(&pool, "u1", "txn-1").await;
        let mut tx = pool.begin().await.unwrap();
        let result = write_ledger_entry(
            &mut tx,
            &EntryInput {
                kind: EntryKind::Adjustment,
                date: 1_704_067_200_000,
                description: String::new(),
                source: "manual".into(),
                transaction_id: None,
                related_entry_id: None,
                user_id: "u1".into(),
                postings: vec![Posting {
                    ledger_account_id: "acc-cash".into(),
                    amount_minor: 100,
                }],
            },
        )
        .await;
        assert!(matches!(result, Err(LedgerError::Unbalanced(100))));
        tx.rollback().await.unwrap();
        let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM Entry")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 1);
    }

    #[tokio::test]
    async fn integrity_reports_mismatch_and_zero_after_refresh() {
        let pool = fresh_db("integrity").await;
        seed_user_and_accounts(&pool, "u1").await;
        insert_transaction(&pool, "u1", "txn-1").await;
        sqlx::query("UPDATE Account SET balance = 999 WHERE id = 'acc-bank'")
            .execute(&pool)
            .await
            .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let broken = ledger_integrity(&mut conn, Some("u1")).await.unwrap();
        assert_eq!(broken.unbalanced_entries, 0);
        assert_eq!(broken.mismatches.len(), 1);
        assert_eq!(broken.mismatches[0].stored_minor, 99_900);
        drop(conn);
        let mut tx = pool.begin().await.unwrap();
        refresh_account_balances(&mut tx, &[], Some("u1"))
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let fixed = ledger_integrity(&mut conn, Some("u1")).await.unwrap();
        assert!(fixed.mismatches.is_empty());
    }

    #[tokio::test]
    async fn rebuild_keeps_balances_and_zero_mismatches() {
        let pool = fresh_db("rebuild").await;
        seed_user_and_accounts(&pool, "u1").await;
        insert_transaction(&pool, "u1", "txn-1").await;
        let mut tx = pool.begin().await.unwrap();
        record_operation(
            &mut tx,
            &op(
                "u1",
                Some("txn-1"),
                OperationType::Expense,
                2_500,
                "acc-cash",
                None,
                "cat-food",
            ),
        )
        .await
        .unwrap();
        refresh_account_balances(&mut tx, &[], Some("u1"))
            .await
            .unwrap();
        tx.commit().await.unwrap();
        let mut tx = pool.begin().await.unwrap();
        let report = rebuild_ledger(&mut tx, "u1").await.unwrap();
        tx.commit().await.unwrap();
        assert_eq!(report.accounts, 2);
        assert_eq!(report.transactions, 1);
        assert_eq!(report.opening_entries, 1);
        let mut conn = pool.acquire().await.unwrap();
        let integrity = ledger_integrity(&mut conn, Some("u1")).await.unwrap();
        assert_eq!(integrity.unbalanced_entries, 0);
        assert!(integrity.mismatches.is_empty());
        let (balance,): (f64,) =
            sqlx::query_as("SELECT balance FROM Account WHERE id = 'acc-cash'")
                .fetch_one(&mut *conn)
                .await
                .unwrap();
        assert_eq!(balance, 75.0);
    }

    #[test]
    fn stored_dates_in_both_formats() {
        assert_eq!(stored_date_ms("1768435200000"), 1_768_435_200_000);
        assert_eq!(stored_date_ms("2026-01-15"), 1_768_435_200_000);
        assert_eq!(stored_date_ms("2024-01-01 00:00:00"), 1_704_067_200_000);
    }

    #[test]
    fn touches_money_flags_money_fields_only() {
        let before = op(
            "u1",
            Some("t"),
            OperationType::Expense,
            100,
            "acc-cash",
            None,
            "cat-food",
        );
        let mut after = before.clone();
        after.description = Some("новое описание".into());
        after.date = 1_769_990_400_000;
        assert!(!touches_money(&before, &after));
        after.amount_minor = 200;
        assert!(touches_money(&before, &after));
    }
}

/// Результат пересборки журнала пользователя.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct RebuildReport {
    pub accounts: usize,
    pub transactions: usize,
    pub opening_entries: usize,
}

/// Пересоздаёт журнал одного пользователя по его текущим счетам, категориям и операциям.
/// Остатки сохраняются: необъяснённая операциями разница становится вводной записью против `equity-opening`.
/// Журнал других пользователей не трогается. Вызывается после массовой замены данных;
/// история сторно при этом теряется.
pub async fn rebuild_ledger(
    tx: &mut SqliteConnection,
    user_id: &str,
) -> Result<RebuildReport, LedgerError> {
    sqlx::query("DELETE FROM Posting WHERE entryId IN (SELECT id FROM Entry WHERE userId = ?)")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM Entry WHERE userId = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM LedgerAccount WHERE userId = ? AND ownerType != 'system'")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    ensure_system_ledger_accounts(tx).await?;

    // Даты читаются по имени из столбца с CAST: в базе они бывают и числом, и текстом
    let accounts: Vec<(String, String, f64, String)> = sqlx::query(
        "SELECT id, currency, balance, CAST(createdAt AS TEXT) AS createdAtText FROM Account WHERE userId = ? ORDER BY createdAt ASC",
    )
    .bind(user_id)
    .fetch_all(&mut *tx)
    .await?
    .iter()
    .map(|row| {
        use sqlx::Row as _;
        (row.get("id"), row.get("currency"), row.get("balance"), row.get("createdAtText"))
    })
    .collect();
    let categories: Vec<(String, String)> =
        sqlx::query_as("SELECT id, type FROM Category WHERE userId = ?")
            .bind(user_id)
            .fetch_all(&mut *tx)
            .await?;
    type TransactionRow = (
        String,
        String,
        f64,
        String,
        String,
        String,
        Option<String>,
        String,
    );
    let transactions: Vec<TransactionRow> = sqlx::query(
        r#"SELECT id, type, amount, description, categoryId, accountId, toAccountId, CAST(date AS TEXT) AS dateText
               FROM "Transaction" WHERE userId = ? ORDER BY date ASC, createdAt ASC"#,
    )
    .bind(user_id)
    .fetch_all(&mut *tx)
    .await?
    .iter()
    .map(|row| {
        use sqlx::Row as _;
        (
            row.get("id"),
            row.get("type"),
            row.get("amount"),
            row.get("description"),
            row.get("categoryId"),
            row.get("accountId"),
            row.get("toAccountId"),
            row.get("dateText"),
        )
    })
    .collect();

    for (id, currency, _, created_at) in &accounts {
        sqlx::query(
            "INSERT INTO LedgerAccount (id, kind, ownerType, currency, archived, createdAt, userId)
             VALUES (?, 'asset', 'account', ?, 0, ?, ?)",
        )
        .bind(id)
        .bind(currency)
        .bind(created_at)
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    }
    for (id, kind) in &categories {
        let ledger_kind = if kind == "income" {
            "income"
        } else {
            "expense"
        };
        sqlx::query(
            "INSERT INTO LedgerAccount (id, kind, ownerType, currency, archived, createdAt, userId)
             VALUES (?, ?, 'category', 'RUB', 0, ?, ?)",
        )
        .bind(id)
        .bind(ledger_kind)
        .bind(now_iso())
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    }

    // Операции, записанные до журнала, могут ссылаться на удалённую категорию.
    let category_ids: std::collections::BTreeSet<String> =
        categories.into_iter().map(|(id, _)| id).collect();
    let mut sums: std::collections::BTreeMap<String, i64> = std::collections::BTreeMap::new();

    for (id, kind, amount, description, category_id, account_id, to_account_id, date) in
        &transactions
    {
        let operation = OperationRecord {
            id: Some(id.clone()),
            user_id: user_id.to_owned(),
            kind: OperationType::parse(kind).unwrap_or(OperationType::Expense),
            amount_minor: Kopecks::from_major(*amount).unwrap_or_default().get(),
            account_id: account_id.clone(),
            to_account_id: to_account_id.clone(),
            category_id: category_id.clone(),
            date: 0,
            description: Some(description.clone()),
            source: Some("legacy".to_owned()),
        };
        let fallback = if operation.kind == OperationType::Income {
            UNCATEGORIZED_INCOME_ID
        } else {
            UNCATEGORIZED_EXPENSE_ID
        };
        let category_account = if operation.kind == OperationType::Transfer {
            None
        } else if category_ids.contains(category_id) {
            Some(category_id.clone())
        } else {
            Some(fallback.to_owned())
        };
        let postings = build_postings(
            &Operation {
                kind: operation.kind,
                amount_minor: operation.amount_minor,
                account_id: operation.account_id.clone(),
                to_account_id: operation.to_account_id.clone(),
            },
            category_account.as_deref(),
        )
        .map_err(LedgerError::Rule)?;
        write_ledger_entry(
            tx,
            &EntryInput {
                kind: EntryKind::Transaction,
                date: stored_date_ms(date),
                description: description.clone(),
                source: "legacy".to_owned(),
                transaction_id: Some(id.clone()),
                related_entry_id: None,
                user_id: user_id.to_owned(),
                postings: postings.clone(),
            },
        )
        .await?;
        for posting in postings {
            *sums.entry(posting.ledger_account_id).or_default() += posting.amount_minor;
        }
    }

    let mut opening_entries = 0usize;
    for (id, _, balance, created_at) in &accounts {
        let opening = Kopecks::from_major(*balance).unwrap_or_default().get()
            - sums.get(id).copied().unwrap_or(0);
        if opening == 0 {
            continue;
        }
        write_ledger_entry(
            tx,
            &EntryInput {
                kind: EntryKind::Opening,
                date: stored_date_ms(created_at),
                description: "Начальный остаток".to_owned(),
                source: "manual".to_owned(),
                transaction_id: None,
                related_entry_id: None,
                user_id: user_id.to_owned(),
                postings: vec![
                    Posting {
                        ledger_account_id: id.clone(),
                        amount_minor: opening,
                    },
                    Posting {
                        ledger_account_id: EQUITY_ACCOUNT_ID.to_owned(),
                        amount_minor: -opening,
                    },
                ],
            },
        )
        .await?;
        opening_entries += 1;
    }

    refresh_account_balances(tx, &[], Some(user_id)).await?;
    sqlx::query(
        "INSERT INTO Setting (id, key, value, updatedAt, userId) VALUES (?, 'ledger-built', ?, ?, NULL)
         ON CONFLICT(userId, key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt",
    )
    .bind(new_id("set")).bind(now_iso()).bind(now_iso()).execute(&mut *tx).await?;

    Ok(RebuildReport {
        accounts: accounts.len(),
        transactions: transactions.len(),
        opening_entries,
    })
}
