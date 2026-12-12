//! Модели строк: чтение и запись данных пользователя. Имена полей при сериализации — camelCase,
//! как в ответах прежнего API; дата-время — строки в формате, в котором они хранятся.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Account {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub balance: f64,
    pub currency: String,
    pub color: String,
    #[serde(rename = "excludeFromBalance")]
    pub exclude_from_balance: bool,
    #[serde(rename = "creditLimit")]
    pub credit_limit: Option<f64>,
    #[serde(rename = "interestRate")]
    pub interest_rate: Option<f64>,
    #[serde(rename = "gracePeriodDays")]
    pub grace_period_days: Option<i64>,
    #[serde(rename = "paymentDueDay")]
    pub payment_due_day: Option<i64>,
    #[serde(rename = "minimumPayment")]
    pub minimum_payment: Option<f64>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "userId")]
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Category {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub icon: String,
    pub color: String,
    #[serde(rename = "userId")]
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Transaction {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub amount: f64,
    pub description: String,
    #[serde(rename = "categoryId")]
    pub category_id: String,
    #[serde(rename = "accountId")]
    pub account_id: String,
    #[serde(rename = "toAccountId")]
    pub to_account_id: Option<String>,
    pub date: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "userId")]
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Budget {
    pub id: String,
    #[serde(rename = "categoryId")]
    pub category_id: String,
    pub amount: f64,
    pub month: String,
    #[serde(rename = "userId")]
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Goal {
    pub id: String,
    pub name: String,
    #[serde(rename = "targetAmount")]
    pub target_amount: f64,
    #[serde(rename = "currentAmount")]
    pub current_amount: f64,
    pub deadline: Option<String>,
    pub color: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "userId")]
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Recurring {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub amount: f64,
    pub description: String,
    #[serde(rename = "categoryId")]
    pub category_id: String,
    #[serde(rename = "accountId")]
    pub account_id: String,
    pub frequency: String,
    #[serde(rename = "dayOfWeek")]
    pub day_of_week: Option<i64>,
    #[serde(rename = "dayOfMonth")]
    pub day_of_month: Option<i64>,
    #[serde(rename = "startDate")]
    pub start_date: String,
    #[serde(rename = "endDate")]
    pub end_date: Option<String>,
    #[serde(rename = "lastGenerated")]
    pub last_generated: Option<String>,
    #[serde(rename = "isActive")]
    pub is_active: bool,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "userId")]
    pub user_id: String,
}
