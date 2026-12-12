/**
 * Иконки приложения FinFlow: из мастер-файлов в `web/public/` — весь набор.
 *
 *   bun scripts/icons.ts
 *
 * Источники:
 *   web/public/icon.svg     — крупная мастер-версия (плитка + кошелёк штрихом), от 32 px;
 *   web/public/favicon.svg  — мелкая мастер-версия (кошелёк заливкой) для 16 и 24 px.
 *
 * Что делает:
 *   1. `tauri icon` из крупной версии — PNG для Tauri и icon.ico (16, 24, 32, 48, 64, 256);
 *   2. убирает лишнее для проекта (Windows Store, Android, iOS, macOS — этих платформ нет);
 *   3. заменяет в icon.ico размеры 16 и 24 px на мелкую мастер-версию: штриховая там сливается;
 *   4. копирует 32x32.png в web/public/favicon-32x32.png — запасной значок сайта для браузеров без SVG.
 *
 * Пункт 3 нужен безголовый Microsoft Edge (рендерит SVG в PNG с прозрачными углами). Если Edge
 * не найден, icon.ico остаётся целиком от `tauri icon` — об этом печатается предупреждение.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = join(import.meta.dir, '..');
const TAURI_CLI_VERSION = process.env.TAURI_CLI_VERSION ?? '2.12.6';
const MASTER = join(ROOT, 'web', 'public', 'icon.svg');
const MASTER_SMALL = join(ROOT, 'web', 'public', 'favicon.svg');
const ICONS = join(ROOT, 'src-tauri', 'icons');
const SMALL_SIZES = [16, 24];
const EDGE_CANDIDATES = [
  process.env.EDGE_PATH ?? '',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

function run(command: string, args: string[]): void {
  // Без оболочки: пути с пробелами передаются как есть
  const result = spawnSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    throw new Error(`Команда завершилась с кодом ${result.status}: ${command} ${args.join(' ')}`);
  }
}

/** PNG мелкой мастер-версии нужного размера (прозрачные углы) — рендерит безголовый Edge. */
function renderSmall(edge: string, dir: string, size: number): Uint8Array {
  const html = join(dir, `small-${size}.html`);
  const png = join(dir, `small-${size}.png`);
  writeFileSync(
    html,
    `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}` +
      `img{display:block;width:${size}px;height:${size}px}</style></head><body>` +
      `<img src="file:///${MASTER_SMALL.replace(/\\/g, '/')}"></body></html>`,
  );
  run(edge, [
    '--headless=new',
    // Отдельный профиль: не мешает открытому браузеру и не зависит от него
    `--user-data-dir=${join(dir, 'edge-profile')}`,
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--default-background-color=00000000',
    `--window-size=${size},${size}`,
    `--screenshot=${png}`,
    `file:///${html.replace(/\\/g, '/')}`,
  ]);
  // Edge завершается раньше, чем допишет файл: ждём, пока размер перестанет расти
  let previous = -1;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    Bun.sleepSync(100);
    const current = existsSync(png) ? statSync(png).size : -1;
    if (current > 0 && current === previous) break;
    previous = current;
  }
  if (!(previous > 0)) throw new Error(`Edge не создал снимок ${png}`);
  const bytes = new Uint8Array(readFileSync(png));
  rmSync(html, { force: true });
  rmSync(png, { force: true });
  return bytes;
}

/** Заменяет в ICO вложенные PNG заданных размеров, пересобирая смещения. */
function patchIco(path: string, replacements: Map<number, Uint8Array>): void {
  const ico = readFileSync(path);
  const count = ico.readUInt16LE(4);
  const images: { width: number; bytes: Buffer }[] = [];
  for (let i = 0; i < count; i += 1) {
    const entry = 6 + i * 16;
    const width = ico[entry] || 256;
    const size = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const replacement = replacements.get(width);
    images.push({ width, bytes: replacement ? Buffer.from(replacement) : ico.subarray(offset, offset + size) });
  }
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ width, bytes }, i) => {
    const entry = 6 + i * 16;
    header[entry] = width === 256 ? 0 : width;
    header[entry + 1] = width === 256 ? 0 : width;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(bytes.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += bytes.length;
  });
  writeFileSync(path, Buffer.concat([header, ...images.map((image) => image.bytes)]));
}

for (const file of [MASTER, MASTER_SMALL]) {
  if (!existsSync(file)) throw new Error(`Нет мастер-файла: ${file}`);
}

console.log(`=== tauri icon (CLI ${TAURI_CLI_VERSION}) -> src-tauri/icons ===`);
run('bunx', [`@tauri-apps/cli@${TAURI_CLI_VERSION}`, 'icon', MASTER, '-o', ICONS]);

// Платформы проекта — Windows, Linux и веб; остальные наборы не нужны
for (const extra of ['android', 'ios']) {
  rmSync(join(ICONS, extra), { recursive: true, force: true });
}
for (const name of ['Square107x107Logo.png', 'Square142x142Logo.png', 'Square150x150Logo.png', 'Square284x284Logo.png', 'Square30x30Logo.png', 'Square310x310Logo.png', 'Square44x44Logo.png', 'Square71x71Logo.png', 'Square89x89Logo.png', 'StoreLogo.png', 'icon.icns']) {
  rmSync(join(ICONS, name), { force: true });
}

const edge = EDGE_CANDIDATES.find((candidate) => candidate !== '' && existsSync(candidate));
if (edge) {
  const dir = join(tmpdir(), `finflow-icons-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  try {
    patchIco(
      join(ICONS, 'icon.ico'),
      new Map(SMALL_SIZES.map((size) => [size, renderSmall(edge, dir, size)])),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`icon.ico: размеры ${SMALL_SIZES.join(', ')} px — из favicon.svg (Edge)`);
} else {
  console.warn('ВНИМАНИЕ: Microsoft Edge не найден — icon.ico целиком из icon.svg (16 и 24 px замылены)');
}

writeFileSync(join(ROOT, 'web', 'public', 'favicon-32x32.png'), readFileSync(join(ICONS, '32x32.png')));
console.log('OK icons finished: src-tauri/icons, web/public/favicon-32x32.png');
