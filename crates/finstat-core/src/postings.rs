//! Правила проводок. Без базы: чистые функции, как `ledger-postings.ts` в legacy.
//!
//! Деньги — целое число копеек. Знак проводки — изменение на её счёте плана счетов.
//! Проводки любой операции в сумме дают ноль.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

/// Ошибка правила журнала. Текст — на русском, показывается пользователю.
#[derive(Debug, thiserror::Error, Clone, PartialEq, Eq)]
#[error("{0}")]
pub struct LedgerRuleError(pub String);

/// Вид операции.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OperationType {
    Expense,
    Income,
    Transfer,
}

impl OperationType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Expense => "expense",
            Self::Income => "income",
            Self::Transfer => "transfer",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "expense" => Some(Self::Expense),
            "income" => Some(Self::Income),
            "transfer" => Some(Self::Transfer),
            _ => None,
        }
    }
}

/// Операция, для которой строатся проводки.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Operation {
    pub kind: OperationType,
    pub amount_minor: i64,
    pub account_id: String,
    pub to_account_id: Option<String>,
}

/// Проводка: счёт плана счетов и сумма в копейках со знаком.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Posting {
    pub ledger_account_id: String,
    pub amount_minor: i64,
}

fn rule_error(message: impl Into<String>) -> LedgerRuleError {
    LedgerRuleError(message.into())
}

/// Проводки одной операции.
///
/// `category_ledger_account` — счёт плана счетов категории; для перевода не нужен.
/// Каждая операция даёт ровно две проводки.
pub fn build_postings(
    operation: &Operation,
    category_ledger_account: Option<&str>,
) -> Result<Vec<Posting>, LedgerRuleError> {
    let amount = operation.amount_minor;
    if amount <= 0 {
        return Err(rule_error("Сумма операции должна быть больше нуля"));
    }
    if operation.account_id.is_empty() {
        return Err(rule_error("Не указан счёт операции"));
    }

    let account = operation.account_id.clone();
    match operation.kind {
        OperationType::Expense => {
            let category = category_ledger_account
                .filter(|s| !s.is_empty())
                .ok_or_else(|| rule_error("Не указана категория расхода"))?;
            Ok(vec![
                Posting {
                    ledger_account_id: account,
                    amount_minor: -amount,
                },
                Posting {
                    ledger_account_id: category.to_owned(),
                    amount_minor: amount,
                },
            ])
        }
        OperationType::Income => {
            let category = category_ledger_account
                .filter(|s| !s.is_empty())
                .ok_or_else(|| rule_error("Не указана категория дохода"))?
                .to_owned();
            Ok(vec![
                Posting {
                    ledger_account_id: account,
                    amount_minor: amount,
                },
                Posting {
                    ledger_account_id: category,
                    amount_minor: -amount,
                },
            ])
        }
        OperationType::Transfer => {
            let to = operation
                .to_account_id
                .clone()
                .filter(|s| !s.is_empty())
                .ok_or_else(|| rule_error("Перевод требует счёта получателя"))?;
            Ok(vec![
                Posting {
                    ledger_account_id: account,
                    amount_minor: -amount,
                },
                Posting {
                    ledger_account_id: to,
                    amount_minor: amount,
                },
            ])
        }
    }
}

/// Проводки, которые в точности отменяют данные.
pub fn negate_postings(postings: &[Posting]) -> Vec<Posting> {
    postings
        .iter()
        .map(|p| Posting {
            ledger_account_id: p.ledger_account_id.clone(),
            amount_minor: -p.amount_minor,
        })
        .collect()
}

/// Сумма проводок; ноль для любой корректной записи. Переполнение насыщается.
pub fn postings_balance(postings: &[Posting]) -> i64 {
    postings
        .iter()
        .fold(0i64, |sum, p| sum.saturating_add(p.amount_minor))
}

/// Изменение на одном счёте плана счетов.
pub fn effect_on(postings: &[Posting], ledger_account_id: &str) -> i64 {
    postings
        .iter()
        .filter(|p| p.ledger_account_id == ledger_account_id)
        .fold(0i64, |sum, p| sum.saturating_add(p.amount_minor))
}

/// Счета плана счетов, которых касаются проводки; порядок устойчивый.
pub fn touched_accounts(postings: &[Posting]) -> Vec<String> {
    postings
        .iter()
        .map(|p| p.ledger_account_id.clone())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn op(kind: OperationType, amount: i64, account: &str, to: Option<&str>) -> Operation {
        Operation {
            kind,
            amount_minor: amount,
            account_id: account.to_owned(),
            to_account_id: to.map(str::to_owned),
        }
    }

    fn posting(account: &str, amount: i64) -> Posting {
        Posting {
            ledger_account_id: account.to_owned(),
            amount_minor: amount,
        }
    }

    #[test]
    fn expense_is_minus_account_plus_category() {
        let p =
            build_postings(&op(OperationType::Expense, 1500, "acc", None), Some("cat")).unwrap();
        assert_eq!(p, vec![posting("acc", -1500), posting("cat", 1500)]);
    }

    #[test]
    fn income_is_plus_account_minus_category() {
        let p = build_postings(&op(OperationType::Income, 1500, "acc", None), Some("cat")).unwrap();
        assert_eq!(p, vec![posting("acc", 1500), posting("cat", -1500)]);
    }

    #[test]
    fn transfer_is_minus_source_plus_target_and_ignores_category() {
        let p = build_postings(
            &op(OperationType::Transfer, 1500, "acc", Some("acc2")),
            Some("cat"),
        )
        .unwrap();
        assert_eq!(p, vec![posting("acc", -1500), posting("acc2", 1500)]);
    }

    #[test]
    fn every_result_balances_and_has_two_postings() {
        for p in [
            build_postings(&op(OperationType::Expense, 1, "a", None), Some("c")).unwrap(),
            build_postings(&op(OperationType::Income, 99_999, "a", None), Some("c")).unwrap(),
            build_postings(&op(OperationType::Transfer, 1, "a", Some("b")), None).unwrap(),
        ] {
            assert_eq!(p.len(), 2);
            assert_eq!(postings_balance(&p), 0);
        }
    }

    #[test]
    fn rejects_non_positive_amount() {
        for amount in [0i64, -5] {
            assert_eq!(
                build_postings(&op(OperationType::Expense, amount, "a", None), Some("c")),
                Err(LedgerRuleError(
                    "Сумма операции должна быть больше нуля".into()
                ))
            );
        }
    }

    #[test]
    fn rejects_missing_account() {
        assert_eq!(
            build_postings(&op(OperationType::Expense, 10, "", None), Some("c")),
            Err(LedgerRuleError("Не указан счёт операции".into()))
        );
    }

    #[test]
    fn rejects_missing_category_for_expense_and_income() {
        assert_eq!(
            build_postings(&op(OperationType::Expense, 10, "a", None), None),
            Err(LedgerRuleError("Не указана категория расхода".into()))
        );
        assert_eq!(
            build_postings(&op(OperationType::Income, 10, "a", None), Some("")),
            Err(LedgerRuleError("Не указана категория дохода".into()))
        );
    }

    #[test]
    fn rejects_transfer_without_target() {
        assert_eq!(
            build_postings(&op(OperationType::Transfer, 10, "a", None), None),
            Err(LedgerRuleError("Перевод требует счёта получателя".into()))
        );
    }

    #[test]
    fn negate_flips_signs_without_mutating_input() {
        let p =
            build_postings(&op(OperationType::Expense, 1500, "acc", None), Some("cat")).unwrap();
        let neg = negate_postings(&p);
        assert_eq!(neg, vec![posting("acc", 1500), posting("cat", -1500)]);
        assert_eq!(p, vec![posting("acc", -1500), posting("cat", 1500)]);
        assert_eq!(postings_balance(&neg), 0);
    }

    #[test]
    fn operation_plus_reversal_nets_zero_per_account() {
        let p = build_postings(&op(OperationType::Transfer, 500, "a", Some("b")), None).unwrap();
        let both = [p.clone(), negate_postings(&p)].concat();
        assert_eq!(effect_on(&both, "a"), 0);
        assert_eq!(effect_on(&both, "b"), 0);
    }

    #[test]
    fn effect_and_touched_accounts() {
        let p = build_postings(&op(OperationType::Income, 250, "acc", None), Some("cat")).unwrap();
        assert_eq!(effect_on(&p, "acc"), 250);
        assert_eq!(effect_on(&p, "cat"), -250);
        assert_eq!(effect_on(&p, "other"), 0);
        assert_eq!(
            touched_accounts(&p),
            vec!["acc".to_owned(), "cat".to_owned()]
        );
    }
}
