import { build } from 'esbuild';
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, 'dist-release/package');
await rm(output, { recursive: true, force: true });
await mkdir(path.join(output, 'bin'), { recursive: true });
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
await build({
  entryPoints: [path.join(root, 'src/node/cli.ts')],
  outfile: path.join(output, 'runtime/node/cli.mjs'),
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  external: ['@playwright/test'],
  banner: {
    js: "import {createRequire as __createRequire} from 'node:module'; import {fileURLToPath as __fileURLToPath} from 'node:url'; import {dirname as __dirnameOf} from 'node:path'; const require = __createRequire(import.meta.url); const __filename = __fileURLToPath(import.meta.url); const __dirname = __dirnameOf(__filename);",
  },
});
for (const item of [
  'skills/ahatrace',
  'scripts/install-skill.mjs',
  'dist-portable/index.html',
  'README.md',
  'README.zh-CN.md',
  'LICENSE',
  'docs/USAGE.md',
  'docs/ARCHITECTURE.md',
  'docs/VERIFICATION.md',
  'docs/ahatrace.schema.json',
]) {
  await mkdir(path.dirname(path.join(output, item)), { recursive: true });
  await cp(path.join(root, item), path.join(output, item), { recursive: true });
}
await writeFile(
  path.join(output, 'bin/ahatrace.mjs'),
  `#!/usr/bin/env node
if (process.argv[2] === 'install-skill') {
  process.argv.splice(2,1);
  await import('../scripts/install-skill.mjs');
} else await import('../skills/ahatrace/scripts/ahatrace.mjs');
`,
  { mode: 0o755 },
);
await writeFile(
  path.join(output, 'package.json'),
  JSON.stringify(
    {
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      type: 'module',
      license: manifest.license,
      engines: manifest.engines,
      bin: { ahatrace: 'bin/ahatrace.mjs' },
      files: [
        'bin',
        'runtime',
        'skills',
        'scripts',
        'dist-portable',
        'docs',
        'README.md',
        'README.zh-CN.md',
        'LICENSE',
      ],
      scripts: { 'skill:install': 'node scripts/install-skill.mjs' },
      peerDependencies: { '@playwright/test': '^1.58.2' },
      peerDependenciesMeta: { '@playwright/test': { optional: true } },
    },
    null,
    2,
  ) + '\n',
);
console.log(
  `轻量发行目录：${output}；使用 npm pack ./dist-release/package --ignore-scripts --pack-destination ./dist-release 生成安装包。`,
);
