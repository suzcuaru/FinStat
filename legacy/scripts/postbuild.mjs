// FinFlow: finish the standalone build after `next build`.
// Next.js' standalone output omits .next/static and public/ on purpose; they have to be
// copied next to server.js. A shell `cp -r` does not work on Windows, hence this script.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const standalone = join(root, '.next', 'standalone');

const required = [
  join(standalone, 'server.js'),
  join(root, '.next', 'static'),
  join(root, 'public'),
];
for (const path of required) {
  if (!existsSync(path)) {
    console.error(`postbuild: missing ${path} - run \`next build\` first`);
    process.exit(1);
  }
}

mkdirSync(join(standalone, '.next'), { recursive: true });
cpSync(join(root, '.next', 'static'), join(standalone, '.next', 'static'), { recursive: true });
cpSync(join(root, 'public'), join(standalone, 'public'), { recursive: true });
console.log('postbuild: .next/static and public/ copied into .next/standalone');
