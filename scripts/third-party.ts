#!/usr/bin/env bun
/**
 * Список сторонних компонентов и лицензий: `docs/THIRD-PARTY.md` по фактическим зависимостям.
 *
 *   bun scripts/third-party.ts           записать docs/THIRD-PARTY.md
 *   bun scripts/third-party.ts --check   код 1, если файл отличается от фактических зависимостей
 *
 * Источники:
 * - `cargo metadata --locked` — все пакеты из Cargo.lock, включая зависимости тестов и сборки;
 * - `bun pm ls --all` в `web/` — всё дерево из `bun.lock` (лишние пакеты в `node_modules`, которых нет
 *   в замке, не учитываются); лицензии читаются из `package.json` установленных пакетов.
 *
 * Класс лицензии вычисляется из выражения SPDX: `AND` берёт строже, `OR` — мягче (при выборе лицензии
 * берём самую свободную). Нестандартные формы записи разбирает таблица `MANUAL`; всё, что осталось без
 * класса, помечается «проверить вручную» и попадает в конец документа.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const OUT = join(ROOT, 'docs', 'THIRD-PARTY.md');
const today = () => new Date().toISOString().slice(0, 10);

type Kind = 'permissive' | 'attribution' | 'weak' | 'copyleft' | 'unknown';

interface Item {
  name: string;
  version: string;
  license: string;
  direct: boolean;
  kind: Kind;
}

const SEVERITY: Record<Kind, number> = { permissive: 0, attribution: 1, weak: 2, copyleft: 3, unknown: 4 };
const KIND_LABEL: Record<Kind, string> = {
  permissive: 'разрешающая',
  attribution: 'разрешающая, нужно указать лицензию',
  weak: 'слабое копилево',
  copyleft: 'копилево',
  unknown: 'проверить вручную',
};
const stricter = (a: Kind, b: Kind): Kind => (SEVERITY[b] > SEVERITY[a] ? b : a);
const freer = (a: Kind, b: Kind): Kind => (SEVERITY[b] < SEVERITY[a] ? b : a);

// Класс атома SPDX — базовой лицензии без исключений после WITH
const PERMISSIVE = new Set([
  'MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Zlib', 'BSL-1.0',
  'BlueOak-0.2.0', 'BlueOak-1.0.0', 'Unicode-3.0', 'Unicode-DFS-2016', 'CC0-1.0', 'Unlicense', 'Python-2.0',
]);
const WEAK = new Set(['MPL-2.0', 'EPL-1.0', 'EPL-2.0', 'CDDL-1.0', 'CDDL-1.1']);
const COPYLEFT = new Set([
  'GPL-1.0', 'GPL-1.0-only', 'GPL-2.0', 'GPL-2.0-only', 'GPL-3.0', 'GPL-3.0-only', 'AGPL-3.0', 'AGPL-3.0-only', 'EUPL-1.2',
]);

function atomKind(atom: string): Kind {
  const base = atom.split(/\s+WITH\s+/)[0].trim();
  if (COPYLEFT.has(base)) return 'copyleft';
  if (base.startsWith('LGPL-') || WEAK.has(base)) return 'weak';
  if (PERMISSIVE.has(base)) return 'permissive';
  return 'unknown';
}

/** Класс выражения SPDX: `A AND B` — строже, `A OR B` — мягче; скобки и `WITH` учитываются. */
export function licenseKind(expression: string | undefined | null): Kind {
  if (!expression) return 'unknown';
  const tokens = expression.replace(/([()])/g, ' $1 ').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 'unknown';
  let position = 0;
  const peek = () => tokens[position];
  const parseOr = (): Kind => {
    let kind = parseAnd();
    while (peek()?.toUpperCase() === 'OR') {
      position += 1;
      kind = freer(kind, parseAnd());
    }
    return kind;
  };
  const parseAnd = (): Kind => {
    let kind = parseAtom();
    while (peek()?.toUpperCase() === 'AND') {
      position += 1;
      kind = stricter(kind, parseAtom());
    }
    return kind;
  };
  const parseAtom = (): Kind => {
    const token = peek();
    if (token === undefined) return 'unknown';
    if (token === '(') {
      position += 1;
      const inner = parseOr();
      if (peek() === ')') position += 1;
      return inner;
    }
    position += 1;
    // `WITH <исключение>` относится к атому и прав не сужает
    if (peek()?.toUpperCase() === 'WITH') {
      position += 2;
    }
    return atomKind(token);
  };
  const kind = parseOr();
  return position >= tokens.length ? kind : 'unknown';
}

/** Выражения, которые автоматика не разбирает: форма записи → класс. Основание — файл лицензии пакета. */
const MANUAL: Record<string, Kind> = {
  // Двойная лицензия в записи через слэш
  'MIT/Apache-2.0': 'permissive', // serde_urlencoded, vcpkg, version_check: LICENSE-MIT и LICENSE-APACHE
  'Apache-2.0/MIT': 'permissive', // flume: те же два файла
  // Шрифты в репозитории (раздел «Сторонние файлы»): OFL разрешает встраивание, но требует передавать текст лицензии
  'OFL-1.1': 'attribution',
  // Данные: условие — указать источник
  'CC-BY-4.0': 'attribution', // caniuse-lite (только инструментарий сборки)
  'CDLA-Permissive-2.0': 'attribution', // webpki-roots: хранилище корневых сертификатов Mozilla
};

function classify(license: string): Kind {
  const kind = licenseKind(license);
  const key = license.trim();
  return kind === 'unknown' && key in MANUAL ? MANUAL[key] : kind;
}

function run(command: string[], cwd: string): string {
  const result = Bun.spawnSync(command, { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) {
    throw new Error(`\`${command.join(' ')}\` завершился с кодом ${result.exitCode}: ${result.stderr.toString().trim()}`);
  }
  return result.stdout.toString();
}

function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function licenseOf(manifest: any): string {
  const license = manifest?.license;
  if (typeof license === 'string') return license;
  if (Array.isArray(license)) return license.join(' OR ');
  if (license?.type) return license.type;
  return '';
}

/**
 * Необязательные бинарные пакеты под другие платформы не установлены на этой машине, и их манифест
 * не читается; лицензия у них такая же, как у основного пакета (проверено по манифестам пакетов).
 */
const PLATFORM_LICENSE: [RegExp, string][] = [
  [/^@esbuild\//, 'MIT'],
  [/^@rollup\//, 'MIT'],
  [/^@tailwindcss\/oxide-/, 'MIT'],
  [/^fsevents$/, 'MIT'],
  [/^lightningcss-/, 'MPL-2.0'],
];

function licenseOfNode(node: TreeNode): string {
  const own = licenseOf(node.manifest);
  if (own) return own;
  return PLATFORM_LICENSE.find(([pattern]) => pattern.test(node.name))?.[1] ?? '';
}

function rustItems(): Item[] {
  const metadata = JSON.parse(run(['cargo', 'metadata', '--format-version', '1', '--locked'], ROOT));
  const members = new Set<string>(metadata.workspace_members as string[]);
  const direct = new Set<string>();
  for (const pkg of metadata.packages as any[]) {
    if (members.has(pkg.id)) {
      for (const dep of pkg.dependencies ?? []) direct.add(dep.name);
    }
  }
  return (metadata.packages as any[])
    .filter((pkg) => !members.has(pkg.id))
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? pkg.license_file ?? '',
      direct: direct.has(pkg.name),
      kind: classify(pkg.license ?? ''),
    }));
}

interface TreeNode {
  name: string;
  version: string;
  /** Каталог пакета в `node_modules` (для вложенных — внутри родителя). */
  dir: string;
  manifest: any;
  parent?: TreeNode;
  children: TreeNode[];
  bundled: boolean;
}

/** Дерево пакетов из `bun pm ls --all`: отступы по 4 знака на уровень. */
function parseTree(text: string, root: string): TreeNode[] {
  const top: TreeNode[] = [];
  const stack: TreeNode[] = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^([\s│├└─]*)(\S+)$/);
    if (!match) continue;
    const at = match[2].lastIndexOf('@');
    if (at < 0) continue; // первая строка — путь проекта
    const depth = Math.floor(match[1].length / 4);
    const name = match[2].slice(0, at);
    const parent = depth > 0 ? stack[depth - 1] : undefined;
    // Пакеты без версии (сам проект) пропускаются: у них нет `@`
    const node: TreeNode = {
      name,
      version: match[2].slice(at + 1),
      dir: parent ? join(parent.dir, 'node_modules', name) : join(root, name),
      manifest: null,
      parent,
      children: [],
      bundled: false,
    };
    (parent?.children ?? top).push(node);
    stack[depth] = node;
    stack.length = depth + 1;
  }
  return top;
}

/** Пакет `name`, видимый из узла `from` (как его нашёл бы сборщик): вниз — дети, затем вверх по предкам. */
function resolveNode(from: TreeNode | undefined, name: string, top: TreeNode[]): TreeNode | undefined {
  for (let node = from; node; node = node.parent!) {
    const child = node.children.find((item) => item.name === name);
    if (child) return child;
  }
  return top.find((item) => item.name === name);
}

interface WebItem extends Item {
  /** Прямая зависимость разработки (`devDependencies`). */
  dev: boolean;
  bundled: boolean;
}

function webItems(): WebItem[] {
  const web = join(ROOT, 'web');
  const manifest = readJson(join(web, 'package.json'));
  if (!manifest) return [];
  const tree = parseTree(run(['bun', 'pm', 'ls', '--all'], web), join(web, 'node_modules'));
  const direct = new Map<string, string>();
  for (const name of Object.keys(manifest.dependencies ?? {})) direct.set(name, 'prod');
  for (const name of Object.keys(manifest.devDependencies ?? {})) if (!direct.has(name)) direct.set(name, 'dev');

  // Что попадает в дерево сборки: замыкение `dependencies` и установленных `peerDependencies` от `dependencies` корня
  const runtime = Object.keys(manifest.dependencies ?? {});
  const queue = [...runtime];
  while (queue.length > 0) {
    const name = queue.shift()!;
    const node = resolveNode(undefined, name, tree);
    if (!node || node.bundled) continue;
    node.manifest ??= readJson(join(node.dir, 'package.json'));
    node.bundled = true;
    for (const next of [...Object.keys(node.manifest?.dependencies ?? {}), ...Object.keys(node.manifest?.peerDependencies ?? {})]) {
      queue.push(next);
    }
  }

  const items: WebItem[] = [];
  const visit = (node: TreeNode) => {
    node.manifest ??= readJson(join(node.dir, 'package.json'));
    const license = licenseOfNode(node);
    items.push({
      name: node.name,
      version: node.version,
      license,
      direct: direct.get(node.name) === 'prod' || direct.get(node.name) === 'dev',
      dev: direct.get(node.name) === 'dev',
      bundled: node.bundled,
      kind: classify(license),
    });
    node.children.forEach(visit);
  };
  tree.forEach(visit);
  return items;
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function table(items: Item[], origin: (item: Item) => string): string {
  const rows = [...items]
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
    .map((item) =>
      `| ${cell(item.name)} | ${cell(item.version)} | ${cell(item.license || '—')} | ${origin(item)} | ${KIND_LABEL[item.kind]} |`);
  return ['| Компонент | Версия | Лицензия | Откуда | Класс |', '|---|---|---|---|---|', ...rows].join('\n');
}

function classCounts(items: Item[]): string {
  return (Object.keys(KIND_LABEL) as Kind[])
    .map((kind) => `${KIND_LABEL[kind]} — ${items.filter((item) => item.kind === kind).length}`)
    .join(', ');
}

function flagged(items: Item[], kinds: Kind[]): string {
  const rows = items
    .filter((item) => kinds.includes(item.kind))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => `- ${item.name}${item.version === '—' ? '' : ` ${item.version}`}: ${KIND_LABEL[item.kind]}${item.license ? ` (${item.license})` : ''}`);
  return rows.length > 0 ? rows.join('\n') : '- нет';
}

/** Сторонние файлы, лежащие в репозитории и попадающие в сборки без пакетного менеджера. */
const VENDORED: { files: string; origin: string; license: string; notice: string }[] = [
  {
    files: '`web/src/fonts/geist-latin-wght-normal.woff2`, `web/src/fonts/geist-mono-latin-wght-normal.woff2`',
    origin: 'Geist и Geist Mono (Vercel), взяты из пакетов `@fontsource-variable/geist` и `@fontsource-variable/geist-mono`',
    license: 'OFL-1.1',
    notice: 'тексты — `web/src/fonts/LICENSE-Geist.txt`, `web/src/fonts/LICENSE-Geist-Mono.txt`',
  },
];

function render(rust: Item[], web: WebItem[]): string {
  const inTree = web.filter((item) => item.bundled).length;
  const vendored: Item[] = VENDORED.map((entry) => ({
    name: entry.files,
    version: '—',
    license: entry.license,
    direct: true,
    kind: classify(entry.license),
  }));
  const all = [...rust, ...web, ...vendored];
  return `# Сторонние компоненты и лицензии

Назначение: что из чужого кода попадает в сборки FinFlow и на каких условиях. Версия 1 · ${today()} · статус: черновик.
Файл создаётся сценарием \`scripts/third-party.ts\` по фактическим зависимостям; правки вносят в сценарий,
а не сюда. Проверка перед выпуском: \`bun scripts/third-party.ts --check\`.

## 1. Итог

| Набор | Компонентов | Прямых зависимостей | Классы |
|---|---|---|---|
| Rust — все пакеты \`Cargo.lock\`, включая зависимости тестов и сборки | ${rust.length} | ${rust.filter((i) => i.direct).length} | ${classCounts(rust)} |
| Интерфейс — всё дерево \`bun.lock\`; в дереве сборки ${inTree} | ${web.length} | ${web.filter((i) => i.direct).length} | ${classCounts(web)} |
| Сторонние файлы в репозитории | ${vendored.length} | ${vendored.length} | ${classCounts(vendored)} |

Классы:

- *разрешающая* — MIT, Apache-2.0, BSD, ISC, Zlib, BlueOak и подобные: достаточно не убирать уведомления об авторстве;
- *разрешающая, нужно указать лицензию* — OFL (шрифты), CC-BY (данные), CDLA-Permissive: при распространении нужно передать текст лицензии или указать источник;
- *слабое копилево* — MPL, EPL, CDDL, LGPL: обязательства касаются изменений самого компонента; исходники компонентов FinFlow не меняет;
- *копилево* — GPL, AGPL: распространять вместе с несвободным кодом нельзя;
- *проверить вручную* — выражение не разобрано или поле лицензии пустое.

## 2. Rust: пакеты из \`Cargo.lock\`

«Прямая» — зависимость одного из пакетов workspace (\`finflow-core\`, \`finflow-app\`, \`finflow-ai\`, \`finflow-server\`),
«транзитивная» — зависимость зависимости. Все пакеты — из crates.io. Лицензии — из полей \`license\` манифестов.

${table(rust, (item) => (item.direct ? 'прямая' : 'транзитивная'))}

## 3. Интерфейс: пакеты из \`web/bun.lock\`

«В дереве сборки» — пакет достижим по \`dependencies\` и \`peerDependencies\` от \`dependencies\` корня; «инструментарий» —
нужен только для разработки (\`devDependencies\` и их деревья). Лицензии — из полей \`license\` манифестов установленных
пакетов; для необязательных бинарных пакетов под другие платформы (не установлены на этой машине) берётся
лицензия основного пакета — таблица \`PLATFORM_LICENSE\` в сценарии.

${table(web, (item) => {
  const where = item.bundled ? 'в дереве сборки' : 'инструментарий';
  const how = item.direct ? (item.dev ? 'прямая (devDependencies)' : 'прямая') : 'транзитивная';
  return `${how}, ${where}`;
})}

## 4. Сторонние файлы в репозитории

| Файлы | Происхождение | Лицензия | Уведомление |
|---|---|---|---|
${VENDORED.map((entry) => `| ${entry.files} | ${entry.origin} | ${entry.license} | ${entry.notice} |`).join('\n')}

Шрифты Geist и Geist Mono входят в собранный интерфейс. OFL требует передавать текст лицензии вместе с файлами
шрифтов; тексты лежат рядом с файлами, а в выпуски должны попасть экраном «О программе» или файлом уведомлений
(задача R10, \`docs/14-release.md\`).

## 5. Образы и инструменты сборки

| Компонент | Где используется | Лицензия |
|---|---|---|
| Rust (toolchain; \`rust:1-slim-bookworm\` в \`deploy/Dockerfile\`) | сборка сервера | MIT, Apache-2.0 |
| Bun (\`oven/bun:1\`; на машине разработчика) | сборка интерфейса, сценарии | MIT |
| Debian bookworm (\`debian:bookworm-slim\`, основа runtime-образа) | runtime-образ | пакеты Debian: преимущественно разрешающие, отдельные — слабое копилево |
| Caddy (\`caddy:2\`, профиль \`https\`) | обратный прокси | Apache-2.0 |
| Node.js, WebView2, Android SDK/NDK | инструменты и платформы запуска | свои лицензии; в сборки не включаются |

## 6. Скиллы, агенты и MCP проекта

Происхождение и лицензии — \`.zcode/THIRD-PARTY.md\`. В сборки не попадают.

## 7. Что появится на следующих этапах

- Локальный OCR и LLM (R7, R8): библиотеки и **веса моделей** с отдельными лицензиями. У весов OCRia-nano-1 лицензия
  ограничивает использование в конкурирующих продуктах парсинга документов (\`docs/09-local-ai.md\`); для FinFlow это
  не препятствие, но лицензия попадает сюда при выборе движка (R0-4, R0-5).
- Android (R9): библиотеки Android и плагины Tauri.

## 8. Требует внимания

### Разрешающие лицензии, по которым нужно передать текст лицензии или указать источник

${flagged(all, ['attribution'])}

### Слабое копилево

${flagged(all, ['weak'])}

Колонка «Откуда» в разделах 2 и 3 показывает, что входит в сборки, а что только в инструментарий: на
инструментарий сборки обязательства перед пользователями не распространяются.

### Копилево

${flagged(all, ['copyleft'])}

### Проверить вручную

${flagged(all, ['unknown'])}

## 9. Открытые вопросы

- Лицензия самого FinFlow не выбрана: файла \`LICENSE\` в репозитории нет. До решения владельца код нельзя считать
  доступным для распространения под какой-либо лицензией.
- Уведомление о сторонних компонентах в выпусках (тексты лицензий шрифтов) — включить в чек-лист R10.
`;
}

function main(): void {
  const rust = rustItems();
  const web = webItems();
  const text = render(rust, web);
  if (process.argv.includes('--check')) {
    const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
    if (current.replace(/\r\n/g, '\n') !== text) {
      console.error(`FAIL ${relative(ROOT, OUT)} устарел: bun scripts/third-party.ts`);
      process.exit(1);
    }
    console.log(`OK ${relative(ROOT, OUT)} соответствует зависимостям`);
    return;
  }
  writeFileSync(OUT, text);
  console.log(
    `OK ${relative(ROOT, OUT)}: Rust ${rust.length}, интерфейс ${web.length}; ` +
      `проверить вручную: ${[...rust, ...web].filter((item) => item.kind === 'unknown').length}`
  );
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`FAIL ${(error as Error).message}`);
    process.exit(1);
  }
}
