#!/usr/bin/env bun
/**
 * Резервная копия перед правками кода: архив кода проекта и, если задана база, копия базы.
 * Правило владельца: бэкап делается перед любыми изменениями кода и перед сборкой.
 *
 *   bun scripts/backup.ts [--db <путь к базе SQLite>]
 *
 * Переменные окружения:
 *   BACKUP_KEEP_DAYS  сколько дней хранить копии (по умолчанию 7, 0 — не удалять)
 *   FINFLOW_DB_PATH   база SQLite, если не передан --db
 *
 * Результат: backups/code/<метка>.zip и backups/db/<имя>-<метка>.db
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { Database } from 'bun:sqlite';

const ROOT = resolve(import.meta.dir, '..');
const OUT = join(ROOT, 'backups');
const KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS ?? '7');
const ZIP_LIMIT_BYTES = 512 * 1024 * 1024;

// На любом уровне — сборка и зависимости; `backups` исключается только в корне (см. walk):
// в исходниках есть каталоги с тем же именем, и они должны попадать в архив.
const EXCLUDED_DIRS = new Set(['.git', 'node_modules', 'target', 'dist', '.next', 'out']);
const isEnvSecret = (name: string) =>
  (name === '.env' || name.startsWith('.env.')) && !name.endsWith('.example');
const EXCLUDED_FILES = (name: string) =>
  isEnvSecret(name) ||
  name.endsWith('.db') ||
  name.endsWith('.tsbuildinfo') ||
  name.endsWith('.log');

function stamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function walk(dir: string, base = dir): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name) || full === OUT) continue;
      files.push(...walk(full, base));
    } else if (entry.isFile() && !EXCLUDED_FILES(entry.name)) {
      files.push(full);
    }
  }
  return files.sort();
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** Архив ZIP без сжатия: файлы проекта небольшие, зато архив не зависит от внешних программ. */
function zipStore(files: string[], base: string, output: string): number {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const enc = new TextEncoder();
  for (const file of files) {
    const data = readFileSyncBytes(file);
    const name = enc.encode(relative(base, file).split(sep).join('/'));
    const { time, date } = dosDateTime(new Date(statSync(file).mtimeMs));
    const crc = crc32(data);
    const header = new Uint8Array(30 + name.length);
    const v = new DataView(header.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true);
    v.setUint16(8, 0, true);
    v.setUint16(10, time, true);
    v.setUint16(12, date, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, data.length, true);
    v.setUint32(22, data.length, true);
    v.setUint16(26, name.length, true);
    header.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const c = new DataView(entry.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    entry.set(name, 46);
    local.push(header, data);
    central.push(entry);
    offset += header.length + data.length;
  }
  const cdSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true);
  e.setUint32(16, offset, true);
  writeFileSync(output, Buffer.concat([...local, ...central, end].map((part) => Buffer.from(part))));
  return offset + cdSize + end.length;
}

function readFileSyncBytes(file: string): Uint8Array {
  // Ограничение защищает архив от случайно попавших огромных файлов.
  if (Bun.file(file).size > ZIP_LIMIT_BYTES) throw new Error(`Файл слишком велик для архива: ${file}`);
  return new Uint8Array(readFileSync(file));
}

function prune(dir: string): void {
  if (KEEP_DAYS <= 0 || !existsSync(dir)) return;
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isFile() && statSync(full).mtimeMs < cutoff) rmSync(full);
  }
}

function backupDatabase(dbPath: string): string {
  if (!existsSync(dbPath)) throw new Error(`База не найдена: ${dbPath}`);
  const dir = join(OUT, 'db');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `${dbPath.split(/[\\/]/).pop()!.replace(/\.db$/, '')}-${stamp()}.db`);
  const source = new Database(dbPath, { readonly: true });
  source.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  source.close();
  const copy = new Database(target, { readonly: true });
  const integrity = copy.query('PRAGMA integrity_check').get() as { integrity_check: string };
  copy.close();
  if (integrity.integrity_check !== 'ok') throw new Error(`Копия базы не прошла проверку: ${integrity.integrity_check}`);
  return target;
}

function main(): void {
  const args = process.argv.slice(2);
  const dbFlag = args.indexOf('--db');
  const dbPath = dbFlag >= 0 ? resolve(args[dbFlag + 1]) : process.env.FINFLOW_DB_PATH;

  const codeDir = join(OUT, 'code');
  mkdirSync(codeDir, { recursive: true });
  const zipPath = join(codeDir, `code-${stamp()}.zip`);
  const files = walk(ROOT);
  const size = zipStore(files, ROOT, zipPath);
  console.log(`OK code -> ${relative(ROOT, zipPath)} (${files.length} files, ${Math.round(size / 1024)} KB)`);

  if (dbPath) {
    const dbCopy = backupDatabase(resolve(dbPath));
    console.log(`OK database -> ${relative(ROOT, dbCopy)}`);
  }

  prune(codeDir);
  prune(join(OUT, 'db'));
}

try {
  main();
} catch (error) {
  console.error(`FAIL ${(error as Error).message}`);
  process.exit(1);
}
