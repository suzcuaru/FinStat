//! Демо-данные пользователя. Перенос `legacy/src/lib/finance/db-seed.ts` и `generateMockTransactions`
//! из `constants.ts`. Идентификаторы всегда новые, поэтому разные пользователи не делят строки.
//! Создаётся только тому, у кого ещё нет данных.

use chrono::{Datelike as _, TimeZone as _};
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use sqlx::{SqliteConnection, SqlitePool};

use crate::ctx::now_ms;
use crate::store::{db, user_category_id};

/// Демонстрационные счета: (ключ, название, тип, остаток, цвет, дата создания в мс).
const DEMO_ACCOUNTS: [(&str, &str, &str, f64, &str, i64); 4] = [
    (
        "acc-main",
        "Основной счёт",
        "bank",
        245_600.0,
        "#3b82f6",
        1_704_067_200_000,
    ),
    (
        "acc-cash",
        "Наличные",
        "cash",
        15_200.0,
        "#10b981",
        1_704_067_200_000,
    ),
    (
        "acc-savings",
        "Накопления",
        "savings",
        580_000.0,
        "#f59e0b",
        1_710_466_400_000,
    ),
    (
        "acc-invest",
        "Инвестиции",
        "investment",
        320_000.0,
        "#8b5cf6",
        1_717_200_000_000,
    ),
];

/// (ключ категории, описание, минимум, максимум)
const EXPENSE_TEMPLATES: [(&str, &str, f64, f64); 16] = [
    ("cat-food", "Продукты из Перекрёстка", 1500.0, 5500.0),
    ("cat-food", "Пятёрочка — еженед.", 2000.0, 4500.0),
    ("cat-transport", "Яндекс Такси", 300.0, 1200.0),
    ("cat-transport", "Метро — пополнение", 2000.0, 2600.0),
    ("cat-housing", "Квартира — аренда", 45_000.0, 45_000.0),
    ("cat-housing", "ЖКХ", 4500.0, 7200.0),
    ("cat-entertainment", "Кинотеатр", 800.0, 2000.0),
    ("cat-entertainment", "Steam — игры", 500.0, 3000.0),
    ("cat-health", "Аптека", 500.0, 3500.0),
    ("cat-cafe", "Обед в кафе", 600.0, 1800.0),
    ("cat-cafe", "Доставка еды", 800.0, 2500.0),
    ("cat-clothing", "Wildberries", 1500.0, 8000.0),
    ("cat-subscriptions", "Яндекс Плюс", 299.0, 299.0),
    ("cat-subscriptions", "Spotify", 199.0, 199.0),
    ("cat-education", "Курсы программирования", 5000.0, 15_000.0),
    ("cat-other-exp", "Разные мелочи", 200.0, 1500.0),
];

const INCOME_TEMPLATES: [(&str, &str, f64, f64); 3] = [
    ("cat-salary", "Зарплата", 180_000.0, 180_000.0),
    ("cat-freelance", "Фриланс-проект", 15_000.0, 65_000.0),
    ("cat-investments", "Дивиденды", 5000.0, 25_000.0),
];

#[derive(Debug, Clone)]
struct DemoTransaction {
    kind: &'static str,
    amount: f64,
    description: &'static str,
    category: &'static str,
    account: &'static str,
    date_ms: i64,
}

/// Полночь местного времени заданного дня.
fn local_midnight(year: i32, month: u32, day: u32) -> i64 {
    use chrono::TimeZone as _;
    chrono::Local
        .with_ymd_and_hms(year, month, day, 0, 0, 0)
        .single()
        .map(|d| d.timestamp_millis())
        .unwrap_or(0)
}

/// Шесть месяцев операций: зарплата в начале месяца, случайные подработки, дивиденды и 10–18 расходов в месяц.
fn mock_transactions(now: chrono::NaiveDate, rng: &mut StdRng) -> Vec<DemoTransaction> {
    let mut transactions = Vec::new();
    let amount =
        |rng: &mut StdRng, min: f64, max: f64| (min + rng.random::<f64>() * (max - min)).round();
    for offset in (0..=5).rev() {
        let month_start = chrono::Months::new(offset);
        let first = now.checked_sub_months(month_start).unwrap_or(now);
        let (year, month) = (first.year(), first.month());

        transactions.push(DemoTransaction {
            kind: "income",
            amount: INCOME_TEMPLATES[0].2,
            description: INCOME_TEMPLATES[0].1,
            category: INCOME_TEMPLATES[0].0,
            account: "acc-main",
            date_ms: local_midnight(year, month, 5),
        });
        if rng.random::<f64>() > 0.3 {
            transactions.push(DemoTransaction {
                kind: "income",
                amount: amount(rng, INCOME_TEMPLATES[1].2, INCOME_TEMPLATES[1].3),
                description: INCOME_TEMPLATES[1].1,
                category: INCOME_TEMPLATES[1].0,
                account: "acc-main",
                date_ms: local_midnight(year, month, 10 + rng.random_range(0..15)),
            });
        }
        if rng.random::<f64>() > 0.5 {
            transactions.push(DemoTransaction {
                kind: "income",
                amount: amount(rng, INCOME_TEMPLATES[2].2, INCOME_TEMPLATES[2].3),
                description: INCOME_TEMPLATES[2].1,
                category: INCOME_TEMPLATES[2].0,
                account: "acc-invest",
                date_ms: local_midnight(year, month, 20 + rng.random_range(0..8)),
            });
        }
        for _ in 0..10 + rng.random_range(0..9) {
            let template = EXPENSE_TEMPLATES[rng.random_range(0..EXPENSE_TEMPLATES.len())];
            transactions.push(DemoTransaction {
                kind: "expense",
                amount: amount(rng, template.2, template.3),
                description: template.1,
                category: template.0,
                account: if rng.random::<f64>() > 0.3 {
                    "acc-main"
                } else {
                    "acc-cash"
                },
                date_ms: local_midnight(year, month, 1 + rng.random_range(0..27)),
            });
        }
    }
    transactions
}

/// Создаёт демо-данные: счета, операции за шесть месяцев, бюджеты, цели, регулярные платежи.
/// Возвращает `false`, если у пользователя уже есть данные.
pub async fn seed_demo_data(
    tx: &mut SqliteConnection,
    user_id: &str,
) -> Result<bool, crate::AppError> {
    let (accounts,): (i64,) = sqlx::query_as("SELECT count(*) FROM Account WHERE userId = ?")
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(db)?;
    let (transactions,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM \"Transaction\" WHERE userId = ?")
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db)?;
    if accounts > 0 || transactions > 0 {
        return Ok(false);
    }

    let mut account_ids = std::collections::BTreeMap::new();
    for (key, name, kind, balance, color, created_ms) in DEMO_ACCOUNTS {
        let id = finflow_core::new_id("acc");
        sqlx::query(
            "INSERT INTO Account (id, name, type, balance, currency, color, excludeFromBalance, createdAt, updatedAt, userId)
             VALUES (?, ?, ?, ?, 'RUB', ?, 0, ?, ?, ?)",
        )
        .bind(&id)
        .bind(name)
        .bind(kind)
        .bind(balance)
        .bind(color)
        .bind(created_ms)
        .bind(now_ms())
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
        finflow_core::ensure_account_ledger_account(tx, &id, "RUB", user_id)
            .await
            .map_err(crate::store::ledger)?;
        account_ids.insert(key, id);
    }

    let today = chrono::Local::now().date_naive();
    let mut rng = StdRng::seed_from_u64(now_ms() as u64);
    for txn in mock_transactions(today, &mut rng) {
        sqlx::query(
            "INSERT INTO \"Transaction\" (id, type, amount, description, categoryId, accountId, toAccountId, date, createdAt, updatedAt, userId)
             VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)",
        )
        .bind(finflow_core::new_id("txn"))
        .bind(txn.kind)
        .bind(txn.amount)
        .bind(txn.description)
        .bind(user_category_id(user_id, txn.category))
        .bind(account_ids.get(txn.account).map(String::as_str).unwrap_or("acc"))
        .bind(txn.date_ms)
        .bind(txn.date_ms)
        .bind(txn.date_ms)
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    }

    let month = today.format("%Y-%m").to_string();
    for (key, amount) in [
        ("cat-food", 30_000.0),
        ("cat-transport", 10_000.0),
        ("cat-housing", 50_000.0),
        ("cat-entertainment", 15_000.0),
        ("cat-cafe", 15_000.0),
    ] {
        sqlx::query(
            "INSERT INTO Budget (id, categoryId, amount, month, userId) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(finflow_core::new_id("bgt"))
        .bind(user_category_id(user_id, key))
        .bind(amount)
        .bind(&month)
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    }

    for (name, target, current, color) in [
        ("Отпуск", 150_000.0, 45_000.0, "#3b82f6"),
        ("Резервный фонд", 500_000.0, 280_000.0, "#f59e0b"),
    ] {
        sqlx::query("INSERT INTO Goal (id, name, targetAmount, currentAmount, deadline, color, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)")
            .bind(finflow_core::new_id("goal"))
            .bind(name)
            .bind(target)
            .bind(current)
            .bind(color)
            .bind(now_ms())
            .bind(now_ms())
            .bind(user_id)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
    }

    let start = today
        .and_hms_opt(0, 0, 0)
        .map(|nd| {
            chrono::Local
                .from_local_datetime(&nd)
                .single()
                .map(|d| d.timestamp_millis())
                .unwrap_or(0)
        })
        .unwrap_or(0);
    for (kind, amount, description, category, day) in [
        ("expense", 50_000.0, "Аренда квартиры", "cat-housing", 1),
        (
            "expense",
            299.0,
            "Подписка Яндекс Плюс",
            "cat-subscriptions",
            15,
        ),
        ("income", 180_000.0, "Зарплата", "cat-salary", 5),
    ] {
        sqlx::query(
            "INSERT INTO RecurringTransaction (id, type, amount, description, categoryId, accountId, frequency, dayOfMonth, startDate, isActive, createdAt, updatedAt, userId)
             VALUES (?, ?, ?, ?, ?, ?, 'monthly', ?, ?, 1, ?, ?, ?)",
        )
        .bind(finflow_core::new_id("rt"))
        .bind(kind)
        .bind(amount)
        .bind(description)
        .bind(user_category_id(user_id, category))
        .bind(account_ids.get("acc-main").map(String::as_str).unwrap_or("acc"))
        .bind(day)
        .bind(start)
        .bind(now_ms())
        .bind(now_ms())
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    }
    Ok(true)
}

/// Удаляет все данные пользователя и создаёт демо-данные заново; журнал пересобирается.
pub async fn reset_and_seed_demo_data(
    pool: &SqlitePool,
    user_id: &str,
) -> Result<(), crate::AppError> {
    crate::actions::clear_all_user_data(&crate::ctx::Ctx::new(pool.clone()), user_id).await?;
    let mut tx = pool.begin().await.map_err(db)?;
    crate::store::seed_default_categories(&mut tx, user_id).await?;
    seed_demo_data(&mut tx, user_id).await?;
    finflow_core::rebuild_ledger(&mut tx, user_id)
        .await
        .map_err(crate::store::ledger)?;
    tx.commit().await.map_err(db)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mock_transactions_cover_six_months_with_expected_counts() {
        let mut rng = StdRng::seed_from_u64(7);
        let list = mock_transactions(
            chrono::NaiveDate::from_ymd_opt(2026, 12, 1).unwrap(),
            &mut rng,
        );
        let salaries = list.iter().filter(|t| t.description == "Зарплата").count();
        assert_eq!(salaries, 6);
        let expenses = list.iter().filter(|t| t.kind == "expense").count();
        assert!((60..=108).contains(&expenses), "расходов {expenses}");
        assert!(list
            .iter()
            .filter(|t| t.kind == "income" && t.description == "Зарплата")
            .all(|t| t.amount == 180_000.0));
        assert!(list.iter().all(|t| t.amount >= 199.0));
    }
}
