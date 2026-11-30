//! Ядро FinFlow: домен, деньги, журнал проводок, база.

pub mod db;
pub mod ledger;
pub mod money;
pub mod postings;

pub use db::{connect, migrate, open_and_migrate, DbError, MigrationReport};
pub use ledger::{
    ensure_system_ledger_accounts, ledger_integrity, new_id, record_operation,
    refresh_account_balances, reverse_operation, touches_money, write_ledger_entry, EntryInput,
    EntryKind, LedgerError, LedgerIntegrity, OperationRecord,
};
pub use money::{Kopecks, MoneyError};
pub use postings::{
    build_postings, negate_postings, postings_balance, LedgerRuleError, Operation, OperationType,
    Posting,
};
