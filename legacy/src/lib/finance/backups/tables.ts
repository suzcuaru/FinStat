/**
 * Метаданные таблиц для дампа и восстановления: порядок вставки (по зависимостям),
 * поля дат для сериализации. Удаление идёт в обратном порядке — безопасно для внешних
 * ключей. Таблицы `_prisma_migrations` и `Session` в копию не входят (Session — по
 * контракту: сессии не переносятся).
 */
export type TableDelegateName =
  | 'user'
  | 'account'
  | 'category'
  | 'transaction'
  | 'budget'
  | 'goal'
  | 'recurringTransaction'
  | 'setting'
  | 'currencyRate'
  | 'backup'
  | 'aiChatMessage'
  | 'ledgerAccount'
  | 'entry'
  | 'posting';

export interface TableSpec {
  /** Имя таблицы в файле копии. */
  name: string;
  /** Делегат Prisma-клиента. */
  delegate: TableDelegateName;
  /** Поля дат, которые надо превратить в Date при вставке. */
  dateFields: string[];
  /** Необязательные поля дат (null допустим и не конвертируется). */
  nullableDateFields?: string[];
}

/** Порядок = порядок вставки при восстановлении (пользователи раньше своих данных). */
export const TABLES: readonly TableSpec[] = [
  { name: 'User', delegate: 'user', dateFields: ['createdAt', 'updatedAt'] },
  { name: 'Account', delegate: 'account', dateFields: ['createdAt', 'updatedAt'] },
  { name: 'Category', delegate: 'category', dateFields: [] },
  { name: 'Transaction', delegate: 'transaction', dateFields: ['date', 'createdAt', 'updatedAt'] },
  { name: 'Budget', delegate: 'budget', dateFields: [] },
  { name: 'Goal', delegate: 'goal', dateFields: ['createdAt', 'updatedAt'], nullableDateFields: ['deadline'] },
  {
    name: 'RecurringTransaction',
    delegate: 'recurringTransaction',
    dateFields: ['startDate', 'createdAt', 'updatedAt'],
    nullableDateFields: ['endDate', 'lastGenerated'],
  },
  { name: 'Setting', delegate: 'setting', dateFields: ['updatedAt'] },
  { name: 'CurrencyRate', delegate: 'currencyRate', dateFields: ['fetchedAt'] },
  { name: 'Backup', delegate: 'backup', dateFields: ['createdAt'] },
  { name: 'AiChatMessage', delegate: 'aiChatMessage', dateFields: ['createdAt'] },
  { name: 'LedgerAccount', delegate: 'ledgerAccount', dateFields: ['createdAt'] },
  { name: 'Entry', delegate: 'entry', dateFields: ['date', 'createdAt'] },
  { name: 'Posting', delegate: 'posting', dateFields: [] },
];

/** Таблицы в порядке удаления (обратном вставке) — безопасно для внешних ключей. */
export function tablesInDeleteOrder(): TableSpec[] {
  return [...TABLES].reverse();
}

/** Привести строку дампа к виду для вставки: строки ISO — в Date. */
export function rowForInsert(spec: TableSpec, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const field of spec.dateFields) {
    const value = out[field];
    if (typeof value === 'string') {
      out[field] = new Date(value);
    }
  }
  for (const field of spec.nullableDateFields ?? []) {
    const value = out[field];
    if (typeof value === 'string') {
      out[field] = new Date(value);
    } else if (value === undefined) {
      out[field] = null;
    }
  }
  return out;
}

/** Привести строку из Prisma к виду для файла: Date — в строки ISO. */
export function rowForDump(spec: TableSpec, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const field of [...spec.dateFields, ...(spec.nullableDateFields ?? [])]) {
    const value = out[field];
    if (value instanceof Date) {
      out[field] = value.toISOString();
    }
  }
  return out;
}
