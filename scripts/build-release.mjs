import { build } from 'esbuild';
import { readFile, writeFile, mkdir, mkdtemp, cp, rm, lstat, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkPackage,
  checkPreviousPackage,
  checkVersion,
  ensureRegularFile,
  releaseCopyFiles,
  releasePackageFiles,
} from './prepare-release.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const releaseRoot = path.join(root, 'dist-release');
const output = path.join(releaseRoot, 'package');
await ensureRegularFile(root, 'package.json');
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
checkVersion(manifest.version);
const copiedFiles = releaseCopyFiles(manifest.version);
// Only copy reviewed regular files, and never follow a symlink in the source path.
for (const item of copiedFiles) await ensureRegularFile(root, item);
try {
  const parent = await lstat(releaseRoot);
  if (parent.isSymbolicLink() || !parent.isDirectory())
    throw new Error('dist-release 必须是非软链接的普通目录。');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await mkdir(releaseRoot);
}
const hadPrevious = await checkPreviousPackage(output, manifest.version);
const staging = await mkdtemp(path.join(releaseRoot, '.package-stage-'));
const previous = `${staging}-previous`;
let movedPrevious = false;
let published = false;
try {
  await mkdir(path.join(staging, 'bin'), { recursive: true });
  await build({
    entryPoints: [path.join(root, 'src/node/cli.ts')],
    outfile: path.join(staging, 'runtime/node/cli.mjs'),
    platform: 'node',
    format: 'esm',
    target: 'node22',
    bundle: true,
    external: ['@playwright/test'],
    banner: {
      js: "import {createRequire as __createRequire} from 'node:module'; import {fileURLToPath as __fileURLToPath} from 'node:url'; import {dirname as __dirnameOf} from 'node:path'; const require = __createRequire(import.meta.url); const __filename = __fileURLToPath(import.meta.url); const __dirname = __dirnameOf(__filename);",
    },
  });
  for (const item of copiedFiles) {
    await mkdir(path.dirname(path.join(staging, item)), { recursive: true });
    await cp(path.join(root, item), path.join(staging, item));
  }
  await writeFile(
    path.join(staging, 'bin/ahatrace.mjs'),
    `#!/usr/bin/env node
if (process.argv[2] === 'install-skill') {
  process.argv.splice(2,1);
  await import('../scripts/install-skill.mjs');
} else await import('../skills/ahatrace/scripts/ahatrace.mjs');
`,
    { mode: 0o755 },
  );
  await writeFile(
    path.join(staging, 'package.json'),
    JSON.stringify(
      {
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        type: 'module',
        license: manifest.license,
        engines: manifest.engines,
        bin: { ahatrace: 'bin/ahatrace.mjs' },
        files: releasePackageFiles(manifest.version).filter((item) => item !== 'package.json'),
        scripts: { 'skill:install': 'node scripts/install-skill.mjs' },
        peerDependencies: { '@playwright/test': '^1.58.2' },
        peerDependenciesMeta: { '@playwright/test': { optional: true } },
      },
      null,
      2,
    ) + '\n',
  );
  await checkPackage(staging, manifest.version, root);
  if ((await checkPreviousPackage(output, manifest.version)) !== hadPrevious)
    throw new Error('构建期间发行目录发生变化，未覆盖。');
  if (hadPrevious) {
    await rename(output, previous);
    movedPrevious = true;
  }
  try {
    await rename(staging, output);
    published = true;
  } catch (error) {
    if (movedPrevious) {
      await rename(previous, output);
      movedPrevious = false;
    }
    throw error;
  }
  if (movedPrevious) {
    await rm(previous, { recursive: true, force: true });
    movedPrevious = false;
  }
  console.log(
    `轻量发行目录：${output}；运行 node scripts/prepare-release.mjs 准备 GitHub 发行资产。`,
  );
} finally {
  if (!published) await rm(staging, { recursive: true, force: true });
  // Never delete the previous result when restoration failed.
}
