//! Ядро FinFlow: домен, деньги, журнал проводок, база.

pub mod db;
pub mod ledger;
pub mod models;
pub mod money;
pub mod postings;

pub use db::{connect, migrate, open_and_migrate, DbError, MigrationReport, BASELINE_MIGRATION};
pub use ledger::{
    ensure_account_ledger_account, ensure_category_ledger_account, ensure_system_ledger_accounts,
    ledger_integrity, ledger_sum, new_id, rebuild_ledger, record_operation,
    refresh_account_balances, reverse_operation, stored_date_ms, touches_money, write_ledger_entry,
    EntryInput, EntryKind, LedgerError, LedgerIntegrity, OperationRecord, EQUITY_ACCOUNT_ID,
    UNCATEGORIZED_EXPENSE_ID, UNCATEGORIZED_INCOME_ID,
};
pub use money::{Kopecks, MoneyError};
pub use postings::{
    build_postings, effect_on, negate_postings, postings_balance, touched_accounts,
    LedgerRuleError, Operation, OperationType, Posting,
};
