/**
 * Настройки резервного копирования: значения по умолчанию, валидация частичного
 * обновления (чистые функции) и чтение/запись в таблице `Setting`.
 *
 * Настройки общие для всего сервера: строки с `userId = NULL` и ключами
 * с префиксом `backup:`. Пароль FTP хранится зашифрованным (см. secret-box.ts)
 * и никогда не возвращается клиенту — только признак «задан».
 */
import { db } from '@/lib/db';
import { decryptSecret, encryptSecret } from './secret-box';
import { isValidTimeZone } from './schedule';

export const BACKUP_SETTINGS_PREFIX = 'backup:';

export type FtpSecureMode = 'none' | 'explicit' | 'implicit';

export const FTP_SECURE_MODES: readonly FtpSecureMode[] = ['none', 'explicit', 'implicit'];

/** Часовой пояс расписания по умолчанию: контейнерный TZ, иначе Europe/Moscow. */
export function defaultTimeZone(): string {
  const tz = process.env.TZ;
  if (tz && isValidTimeZone(tz)) {
    return tz;
  }
  return 'Europe/Moscow';
}

export interface BackupFtpSettings {
  host: string;
  port: number;
  user: string;
  /** Возвращается только клиенту; в базе лежит зашифрованный пароль. */
  passwordSet: boolean;
  secure: FtpSecureMode;
  remotePath: string;
}

export interface BackupSettings {
  scheduleEnabled: boolean;
  scheduleTime: string;
  timeZone: string;
  localEnabled: boolean;
  localKeepDays: number;
  ftpEnabled: boolean;
  ftp: BackupFtpSettings;
}

/** Форма настроек, хранящаяся в базе: вместо passwordSet — сам (зашифрованный) пароль. */
export interface StoredBackupSettings extends Omit<BackupSettings, 'ftp'> {
  ftp: Omit<BackupFtpSettings, 'passwordSet'> & { passwordEncrypted: string | null };
}

export function defaultStoredSettings(): StoredBackupSettings {
  return {
    scheduleEnabled: true,
    scheduleTime: '00:00',
    timeZone: defaultTimeZone(),
    localEnabled: true,
    localKeepDays: 7,
    ftpEnabled: false,
    ftp: {
      host: '',
      port: 21,
      user: '',
      passwordEncrypted: null,
      secure: 'none',
      remotePath: '/finflow-backups',
    },
  };
}

/** Настройки для клиента: пароль заменяется признаком «задан» (контракт, раздел 4). */
export function toClientSettings(stored: StoredBackupSettings): BackupSettings {
  const { passwordEncrypted, ...ftp } = stored.ftp;
  return { ...stored, ftp: { ...ftp, passwordSet: passwordEncrypted !== null } };
}

/** То, что нужно планировщику и FTP: то же, что у клиента, плюс доступ к паролю. */
export interface DecryptedBackupSettings extends BackupSettings {
  ftpPassword: string | null;
}

export function toRuntimeSettings(stored: StoredBackupSettings, password: string | null): DecryptedBackupSettings {
  const { passwordEncrypted, ...ftp } = stored.ftp;
  return {
    ...stored,
    ftp: { ...ftp, passwordSet: passwordEncrypted !== null },
    ftpPassword: password,
  };
}

// ─── Валидация частичного обновления (чистая, без базы) ────────────────

export interface SettingsPatchError {
  error: string;
}

export type SettingsPatchResult =
  | { ok: true; warning?: string }
  | SettingsPatchError;

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Применить частичный патч `{ settings }` к сохранённым настройкам.
 * Поле `ftp.password`: строка — задать новый, отсутствие поля — не менять,
 * пустая строка — удалить. Неизвестные поля игнорируются. Шифрование пароля
 * передаётся параметром (в тестах — заглушка), по умолчанию — secret-box.
 */
export function applySettingsPatch(
  stored: StoredBackupSettings,
  patch: unknown,
  encrypt: (password: string) => string = encryptSecret
): { ok: true; next: StoredBackupSettings; warning?: string } | SettingsPatchError {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    return { error: 'Настройки должны быть объектом' };
  }
  const next: StoredBackupSettings = {
    ...stored,
    ftp: { ...stored.ftp },
  };
  const p = patch as Record<string, unknown>;
  let warning: string | undefined;

  if ('scheduleEnabled' in p) {
    if (!isBoolean(p.scheduleEnabled)) return { error: 'Включённость расписания должна быть булевым значением' };
    next.scheduleEnabled = p.scheduleEnabled;
  }
  if ('scheduleTime' in p) {
    if (typeof p.scheduleTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.scheduleTime)) {
      return { error: 'Время расписания должно быть в формате ЧЧ:мм' };
    }
    next.scheduleTime = p.scheduleTime;
  }
  if ('timeZone' in p) {
    if (typeof p.timeZone !== 'string' || !isValidTimeZone(p.timeZone)) {
      return { error: 'Часовой пояс должен быть корректным именем IANA' };
    }
    next.timeZone = p.timeZone;
  }
  if ('localEnabled' in p) {
    if (!isBoolean(p.localEnabled)) return { error: 'Включённость локального хранения должна быть булевым значением' };
    next.localEnabled = p.localEnabled;
  }
  if ('localKeepDays' in p) {
    if (!isIntInRange(p.localKeepDays, 0, 3650)) {
      return { error: 'Срок хранения локальных копий — целое число дней от 0 до 3650' };
    }
    next.localKeepDays = p.localKeepDays;
  }

  // ftp применяем раньше ftpEnabled: предупреждение об открытом FTP учитывает
  // режим шифрования, заданный в этом же патче
  if ('ftp' in p) {
    if (typeof p.ftp !== 'object' || p.ftp === null || Array.isArray(p.ftp)) {
      return { error: 'Настройки FTP должны быть объектом' };
    }
    const ftp = p.ftp as Record<string, unknown>;
    if ('host' in ftp) {
      if (typeof ftp.host !== 'string' || ftp.host.length > 255) {
        return { error: 'Хост FTP должен быть строкой до 255 символов' };
      }
      next.ftp.host = ftp.host;
    }
    if ('port' in ftp) {
      if (!isIntInRange(ftp.port, 1, 65535)) {
        return { error: 'Порт FTP должен быть целым числом от 1 до 65535' };
      }
      next.ftp.port = ftp.port;
    }
    if ('user' in ftp) {
      if (typeof ftp.user !== 'string' || ftp.user.length > 255) {
        return { error: 'Имя пользователя FTP должно быть строкой до 255 символов' };
      }
      next.ftp.user = ftp.user;
    }
    if ('remotePath' in ftp) {
      if (typeof ftp.remotePath !== 'string' || ftp.remotePath.length > 500) {
        return { error: 'Путь на FTP-сервере должен быть строкой до 500 символов' };
      }
      next.ftp.remotePath = ftp.remotePath;
    }
    if ('secure' in ftp) {
      if (typeof ftp.secure !== 'string' || !(FTP_SECURE_MODES as readonly string[]).includes(ftp.secure)) {
        return { error: 'Режим шифрования FTP может быть none, explicit или implicit' };
      }
      next.ftp.secure = ftp.secure as FtpSecureMode;
    }
    if ('password' in ftp) {
      if (typeof ftp.password !== 'string') {
        return { error: 'Пароль FTP должен быть строкой' };
      }
      if (ftp.password === '') {
        next.ftp.passwordEncrypted = null;
      } else if (ftp.password.length > 255) {
        return { error: 'Пароль FTP должен быть не длиннее 255 символов' };
      } else {
        next.ftp.passwordEncrypted = encrypt(ftp.password);
      }
    }
  }

  if ('ftpEnabled' in p) {
    if (!isBoolean(p.ftpEnabled)) return { error: 'Включённость FTP должна быть булевым значением' };
    if (p.ftpEnabled && next.ftp.secure === 'none') {
      warning = 'Обычный FTP передаёт данные, включая пароль, в открытом виде';
    }
    next.ftpEnabled = p.ftpEnabled;
  }

  return { ok: true, next, warning };
}

/** Зашифровать пароль FTP текущим ключом установки (используется при сохранении). */
function encryptPassword(password: string): string {
  return encryptSecret(password);
}

// ─── Чтение и запись в таблице Setting ─────────────────────────────────

const KEYS = {
  scheduleEnabled: 'scheduleEnabled',
  scheduleTime: 'scheduleTime',
  timeZone: 'timeZone',
  localEnabled: 'localEnabled',
  localKeepDays: 'localKeepDays',
  ftpEnabled: 'ftpEnabled',
  ftpHost: 'ftpHost',
  ftpPort: 'ftpPort',
  ftpUser: 'ftpUser',
  ftpPassword: 'ftpPassword',
  ftpSecure: 'ftpSecure',
  ftpRemotePath: 'ftpRemotePath',
} as const;

function backupKey(name: string): string {
  return `${BACKUP_SETTINGS_PREFIX}${name}`;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value === 'true';
}

function parsePort(value: string | undefined, fallback: number): number {
  const n = value === undefined ? Number.NaN : Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : fallback;
}

/** Прочитать настройки из базы; отсутствующие ключи берутся из значений по умолчанию. */
export async function loadStoredSettings(): Promise<StoredBackupSettings> {
  const rows = await db.setting.findMany({
    where: { userId: null, key: { startsWith: BACKUP_SETTINGS_PREFIX } },
  });
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const defaults = defaultStoredSettings();
  const get = (name: string) => byKey.get(backupKey(name));

  return {
    scheduleEnabled: parseBool(get(KEYS.scheduleEnabled), defaults.scheduleEnabled),
    scheduleTime: get(KEYS.scheduleTime) ?? defaults.scheduleTime,
    timeZone: get(KEYS.timeZone) ?? defaults.timeZone,
    localEnabled: parseBool(get(KEYS.localEnabled), defaults.localEnabled),
    localKeepDays: parsePort(get(KEYS.localKeepDays), defaults.localKeepDays),
    ftpEnabled: parseBool(get(KEYS.ftpEnabled), defaults.ftpEnabled),
    ftp: {
      host: get(KEYS.ftpHost) ?? defaults.ftp.host,
      port: parsePort(get(KEYS.ftpPort), defaults.ftp.port),
      user: get(KEYS.ftpUser) ?? defaults.ftp.user,
      passwordEncrypted: get(KEYS.ftpPassword) ?? null,
      secure: getFtpSecure(get(KEYS.ftpSecure), defaults.ftp.secure),
      remotePath: get(KEYS.ftpRemotePath) ?? defaults.ftp.remotePath,
    },
  };
}

function getFtpSecure(value: string | undefined, fallback: FtpSecureMode): FtpSecureMode {
  return value !== undefined && (FTP_SECURE_MODES as readonly string[]).includes(value)
    ? (value as FtpSecureMode)
    : fallback;
}

/** Записать одну строку настроек (userId = NULL); Prisma не делает upsert по NULL-ключу. */
async function putSetting(key: string, value: string): Promise<void> {
  const existing = await db.setting.findFirst({ where: { userId: null, key } });
  if (existing) {
    await db.setting.update({ where: { id: existing.id }, data: { value } });
  } else {
    await db.setting.create({ data: { key, value, userId: null } });
  }
}

async function putBool(name: string, value: boolean): Promise<void> {
  await putSetting(backupKey(name), value ? 'true' : 'false');
}

/** Сохранить настройки в базе (без перезаписи ключей, которых нет в объекте-источнике). */
export async function saveStoredSettings(next: StoredBackupSettings): Promise<void> {
  await putBool(KEYS.scheduleEnabled, next.scheduleEnabled);
  await putSetting(backupKey(KEYS.scheduleTime), next.scheduleTime);
  await putSetting(backupKey(KEYS.timeZone), next.timeZone);
  await putBool(KEYS.localEnabled, next.localEnabled);
  await putSetting(backupKey(KEYS.localKeepDays), String(next.localKeepDays));
  await putBool(KEYS.ftpEnabled, next.ftpEnabled);
  await putSetting(backupKey(KEYS.ftpHost), next.ftp.host);
  await putSetting(backupKey(KEYS.ftpPort), String(next.ftp.port));
  await putSetting(backupKey(KEYS.ftpUser), next.ftp.user);
  if (next.ftp.passwordEncrypted === null) {
    await removeSetting(backupKey(KEYS.ftpPassword));
  } else {
    await putSetting(backupKey(KEYS.ftpPassword), next.ftp.passwordEncrypted);
  }
  await putSetting(backupKey(KEYS.ftpSecure), next.ftp.secure);
  await putSetting(backupKey(KEYS.ftpRemotePath), next.ftp.remotePath);
}

async function removeSetting(key: string): Promise<void> {
  await db.setting.deleteMany({ where: { userId: null, key } });
}

/**
 * Загрузить настройки и расшифровать пароль FTP. Когда пароль в базе не
 * расшифровывается ключом этой установки, он считается незаданным.
 */
export async function loadRuntimeSettings(): Promise<DecryptedBackupSettings> {
  const stored = await loadStoredSettings();
  let password: string | null = null;
  if (stored.ftp.passwordEncrypted) {
    password = decryptSecretOrNull(stored.ftp.passwordEncrypted);
  }
  return toRuntimeSettings(stored, password);
}

function decryptSecretOrNull(payload: string): string | null {
  try {
    return decryptSecret(payload);
  } catch {
    return null;
  }
}
