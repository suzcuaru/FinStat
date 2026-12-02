/**
 * Восстановление сервера из копии (контракт, раздел 3).
 *
 * Порядок: пароль администратора проверяет вызывающий код; далее страховочная
 * копия текущего состояния (`kind: 'safety'`), режим обслуживания, проверка файла
 * (формат, контрольная сумма, список миграций) и замена данных в одной транзакции:
 * сначала удаление в порядке, безопасном для внешних ключей, затем вставка в порядке
 * зависимостей. В конце — проверка журнала, снятие режима обслуживания и завершение
 * всех сессий, кроме сессии администратора. При любой ошибке транзакция откатывается,
 * база остаётся прежней, режим обслуживания снимается.
 */
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { hashSessionToken } from '@/lib/finance/auth';
import { refreshAccountBalances } from '@/lib/finance/ledger';
import { BackupFileError, createBackup, appliedMigrations, readBackupFile } from './dump';
import { migrationsMismatchError, type BackupFile } from './format';
import { setMaintenance } from './maintenance';
import { TABLES, tablesInDeleteOrder, rowForInsert, type TableSpec } from './tables';

/** Восстановление всех таблиц — долгая транзакция. */
const RESTORE_TRANSACTION = { maxWait: 10_000, timeout: 120_000 } as const;

export class RestoreError extends Error {}

/** Ошибка проверки копии (формат, контрольная сумма, миграции) — отвечает 400. */
export class RestoreValidationError extends RestoreError {}

export interface RestoreResult {
  createdAt: string;
  users: number;
  accounts: number;
  transactions: number;
}

/** Минимальный интерфейс делегата, достаточный для замены данных. */
interface LooseDelegate {
  deleteMany(args?: Record<string, unknown>): Promise<unknown>;
  findUnique(args: Record<string, unknown>): Promise<unknown>;
  create(args: Record<string, unknown>): Promise<unknown>;
  update(args: Record<string, unknown>): Promise<unknown>;
}

function delegatesOf(client: Prisma.TransactionClient): Record<TableSpec['delegate'], LooseDelegate> {
  const loose = client as unknown as Record<string, LooseDelegate>;
  return {
    user: loose.user,
    account: loose.account,
    category: loose.category,
    transaction: loose.transaction,
    budget: loose.budget,
    goal: loose.goal,
    recurringTransaction: loose.recurringTransaction,
    setting: loose.setting,
    currencyRate: loose.currencyRate,
    backup: loose.backup,
    aiChatMessage: loose.aiChatMessage,
    ledgerAccount: loose.ledgerAccount,
    entry: loose.entry,
    posting: loose.posting,
  };
}

/**
 * Выполнить восстановление из локальной копии.
 *
 * @param backupId   идентификатор копии (файл должен быть локально)
 * @param adminUser  текущий администратор (из сессии)
 * @param adminToken сырой токен сессии администратора (эта сессия остаётся живой)
 */
export async function performRestore(
  backupId: string,
  adminUser: { id: string },
  adminToken: string
): Promise<RestoreResult> {
  // Файл проверяется до включения обслуживания, чтобы 400 не оставил следа
  let file: BackupFile;
  try {
    file = readBackupFile(backupId);
  } catch (error) {
    // Формат или контрольная сумма не сошлись — это ошибка проверки, а не сбой сервера
    if (error instanceof BackupFileError) {
      throw new RestoreValidationError(error.message);
    }
    throw error;
  }
  const currentMigrations = await appliedMigrations();
  if (!sameMigrations(file.migrations, currentMigrations)) {
    throw new RestoreValidationError(migrationsMismatchError());
  }

  const adminSnapshot = await db.user.findUnique({ where: { id: adminUser.id } });
  if (!adminSnapshot) {
    throw new RestoreError('Учётная запись администратора не найдена в базе');
  }

  // Страховочная копия текущего состояния — до каких-либо изменений
  await createBackup('safety');

  setMaintenance(true);
  try {
    const result = await db.$transaction(
      (tx) => replaceData(tx, file, adminUser.id, hashSessionToken(adminToken), adminSnapshot),
      RESTORE_TRANSACTION
    );
    setMaintenance(false);
    return result;
  } catch (error) {
    setMaintenance(false);
    if (error instanceof RestoreError) {
      throw error;
    }
    const detail = error instanceof Error ? error.message : 'неизвестная ошибка';
    throw new RestoreError(`Не удалось восстановить копию: ${detail}`);
  }
}

function sameMigrations(a: string[], b: string[]): boolean {
  const left = [...a].sort();
  const right = [...b].sort();
  return left.length === right.length && left.every((name, index) => name === right[index]);
}

async function replaceData(
  tx: Prisma.TransactionClient,
  file: BackupFile,
  adminUserId: string,
  adminSessionId: string,
  adminSnapshot: { id: string; [key: string]: unknown }
): Promise<RestoreResult> {
  const delegates = delegatesOf(tx);

  // 1. Удаление в порядке, обратном зависимостям (User — отдельно, см. ниже)
  for (const spec of tablesInDeleteOrder()) {
    if (spec.name === 'User') {
      continue;
    }
    await delegates[spec.delegate].deleteMany({});
  }
  // 2. Сессии: все, кроме сессии администратора, выполняющего восстановление
  await tx.session.deleteMany({ where: { id: { not: adminSessionId } } });
  // 3. Пользователи: все, кроме текущего администратора (его строку заменит апдейт)
  await tx.user.deleteMany({ where: { id: { not: adminUserId } } });

  // 4. Вставка в порядке зависимостей
  let adminRowRestored = false;
  for (const spec of TABLES) {
    const rows = file.tables[spec.name] ?? [];
    for (const rawRow of rows) {
      const row = rowForInsert(spec, rawRow as Record<string, unknown>);
      if (spec.name === 'User') {
        const id = typeof row.id === 'string' ? row.id : null;
        if (id === null) {
          throw new RestoreError('В копии есть пользователь без идентификатора');
        }
        const existing = await delegates.user.findUnique({ where: { id } });
        if (existing) {
          if (id === adminUserId) {
            adminRowRestored = true;
          }
          // Текущий администратор остаётся со своим паролем: сессия и вход сохраняются
          const { passwordHash, ...rest } = row;
          void passwordHash;
          await delegates.user.update({ where: { id }, data: rest });
        } else {
          await delegates.user.create({ data: row });
        }
        continue;
      }
      await delegates[spec.delegate].create({ data: row });
    }
  }
  if (!adminRowRestored) {
    // Копия с другой машины без этого администратора: восстанавливаем его строку,
    // чтобы сессия и вход остались действительными
    const { sessions, ...adminData } = adminSnapshot as (typeof adminSnapshot) & {
      sessions?: unknown;
    };
    void sessions;
    await delegates.user.create({ data: adminData });
  }

  // 5. Остатки счетов всегда производная журнала
  await refreshAccountBalances(tx);

  // 6. Целостность журнала: каждая запись должна сходиться в ноль
  const unbalanced = await tx.posting.groupBy({
    by: ['entryId'],
    _sum: { amountMinor: true },
    having: { amountMinor: { _sum: { not: 0 } } },
  });
  if (unbalanced.length > 0) {
    throw new RestoreError('В копии журнал проводок не сходится: восстановление отменено');
  }

  return {
    createdAt: file.createdAt,
    users: (file.tables.User ?? []).length,
    accounts: (file.tables.Account ?? []).length,
    transactions: (file.tables.Transaction ?? []).length,
  };
}
