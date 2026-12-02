/**
 * Шифрование секретов в базе (пароль FTP): AES-256-GCM из `node:crypto`.
 *
 * Ключ — 32 байта из `FINFLOW_SECRET` (sha256 от значения, чтобы принимать строку
 * любой длины). Если переменная не задана, при первом обращении создаётся файл
 * `${DATA_DIR}/.finflow-secret` со случайными 32 байтами и правами только владельцу.
 * Формат хранения: `v1:<iv>:<шифротекст>:<тег авторизации>` (hex).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { secretFilePath } from './paths';

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const PAYLOAD_PREFIX = 'v1';

export class SecretBoxError extends Error {}

/** 32-байтный ключ из переменной окружения или файла секрета. */
export function getSecretKey(): Buffer {
  const fromEnv = process.env.FINFLOW_SECRET;
  if (fromEnv && fromEnv !== '') {
    return deriveKey(fromEnv);
  }
  return readOrCreateSecretFile();
}

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

function readOrCreateSecretFile(): Buffer {
  const path = secretFilePath();
  if (existsSync(path)) {
    const raw = readFileSync(path, 'utf8').trim();
    const key = Buffer.from(raw, 'hex');
    if (key.length === KEY_LENGTH) {
      return key;
    }
    // Повреждённый файл перезаписываем новым ключом (ранее зашифрованное им не расшифровать)
  }
  const key = randomBytes(KEY_LENGTH);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, key.toString('hex') + '\n', { mode: 0o600 });
  restrictPermissions(path);
  return key;
}

/** Права только владельцу; на Windows это в значительной мере формальность. */
function restrictPermissions(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch {
    // Игнорируем: файловые права не везде применимы
  }
}

/** Зашифровать строку ключом. */
export function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, keyMaterial(key), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PAYLOAD_PREFIX}:${iv.toString('hex')}:${encrypted.toString('hex')}:${authTag.toString('hex')}`;
}

/** Расшифровать строку ключом; на чужом ключе или повреждённых данных бросает SecretBoxError. */
export function decryptWithKey(payload: string, key: Buffer): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PAYLOAD_PREFIX) {
    throw new SecretBoxError('Неизвестный формат зашифрованного секрета');
  }
  let iv: Buffer;
  let encrypted: Buffer;
  let authTag: Buffer;
  try {
    iv = Buffer.from(parts[1], 'hex');
    encrypted = Buffer.from(parts[2], 'hex');
    authTag = Buffer.from(parts[3], 'hex');
  } catch {
    throw new SecretBoxError('Повреждённые данные секрета');
  }
  if (iv.length !== IV_LENGTH || authTag.length !== 16) {
    throw new SecretBoxError('Повреждённые данные секрета');
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, keyMaterial(key), iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new SecretBoxError('Секрет не расшифровывается этим ключом');
  }
}

/** Шифрование ключом FINFLOW_SECRET или файлом секрета установки. */
export function encryptSecret(plaintext: string): string {
  return encryptWithKey(plaintext, getSecretKey());
}

/** Расшифровка секретом установки; при неудаче бросает SecretBoxError. */
export function decryptSecret(payload: string): string {
  return decryptWithKey(payload, getSecretKey());
}

function keyMaterial(key: Buffer): Buffer {
  if (key.length === KEY_LENGTH) {
    return key;
  }
  return createHash('sha256').update(key).digest();
}
