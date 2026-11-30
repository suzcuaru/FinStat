"""Consistent backup of the FinFlow SQLite database.

Uses the SQLite online backup API, so the copy is valid even if the app is
writing to the database at the same time. A plain file copy is not.

Usage:  python scripts/backup.py
Env:    BACKUP_KEEP_DAYS  days to keep local backups (default 7, 0 = never delete)
Exit codes: 0 ok, 1 database not found, 2 copy failed or failed integrity check
"""
from __future__ import annotations

import os
import shutil
import sqlite3
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "db" / "custom.db"
BACKUP_DIR = ROOT / "backups"
ENV_SOURCE = ROOT / ".env"
DEFAULT_KEEP_DAYS = 7


def keep_days() -> int:
    raw = os.environ.get("BACKUP_KEEP_DAYS", str(DEFAULT_KEEP_DAYS))
    try:
        return max(0, int(raw))
    except ValueError:
        print(f"WARN BACKUP_KEEP_DAYS={raw!r} is not a number, using {DEFAULT_KEEP_DAYS}")
        return DEFAULT_KEEP_DAYS


def backup_database(stamp: str) -> Path:
    target = BACKUP_DIR / f"custom-{stamp}.db"
    source = sqlite3.connect(f"file:{SOURCE.as_posix()}?mode=ro", uri=True)
    try:
        destination = sqlite3.connect(target)
        try:
            source.backup(destination)
            check = destination.execute("PRAGMA integrity_check").fetchone()[0]
            tables = destination.execute(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table'"
            ).fetchone()[0]
        finally:
            destination.close()
    finally:
        source.close()

    if check != "ok":
        target.unlink(missing_ok=True)
        raise RuntimeError(f"integrity_check returned {check!r}")

    print(f"OK database -> {target.relative_to(ROOT).as_posix()} "
          f"({target.stat().st_size} bytes, {tables} tables, integrity ok)")
    return target


def backup_env(stamp: str) -> None:
    if not ENV_SOURCE.exists():
        return
    target = BACKUP_DIR / f".env.{stamp}.bak"
    shutil.copy2(ENV_SOURCE, target)
    print(f"OK .env      -> {target.relative_to(ROOT).as_posix()}")


def prune() -> int:
    days = keep_days()
    if days == 0:
        return 0
    cutoff = time.time() - timedelta(days=days).total_seconds()
    removed = 0
    for path in BACKUP_DIR.glob("custom-*.db"):
        if path.stat().st_mtime < cutoff:
            path.unlink()
            removed += 1
    for path in BACKUP_DIR.glob(".env.*.bak"):
        if path.stat().st_mtime < cutoff:
            path.unlink()
    if removed:
        print(f"OK removed {removed} backup(s) older than {days} day(s)")
    return removed


def main() -> int:
    if not SOURCE.exists():
        print(f"ERROR database not found: {SOURCE.relative_to(ROOT).as_posix()}")
        return 1

    BACKUP_DIR.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    try:
        backup_database(stamp)
        backup_env(stamp)
        prune()
    except (sqlite3.Error, OSError, RuntimeError) as error:
        print(f"ERROR backup failed: {error}")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
