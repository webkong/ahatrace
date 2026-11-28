import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
// This runtime script is intentionally shared with the CLI, without a TypeScript build.
// @ts-expect-error No declaration is generated for the standalone .mjs script.
import { checkArchive, versionNotes } from '../scripts/prepare-release.mjs';

const exec = promisify(execFile);
const temporaryRoots: string[] = [];
const releaseScript = path.resolve('scripts/prepare-release.mjs');
const version = '1.0.0';
const copiedFiles = [
  'AGENTS.md',
  'CHANGELOG.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'README.md',
  'README.zh-CN.md',
  'SECURITY.md',
  'dist-portable/index.html',
  'docs/ARCHITECTURE.md',
  'docs/RELEASING.md',
  'docs/USAGE.md',
  'docs/VERIFICATION.md',
  'docs/ahatrace.schema.json',
  'docs/releases/v1.0.0.md',
  'docs/screenshots/diagram-guide.png',
  'docs/screenshots/project-map.png',
  'examples/cache-diagrams.json',
  'examples/cache-project.ahatrace.json',
  'examples/cache-service/api.ts',
  'examples/cache-service/cache.ts',
  'examples/cache-service/database.ts',
  'examples/cache-service/main.ts',
  'examples/cache-service/retry.ts',
  'examples/cache-service/ttl.ts',
  'examples/cache-task-state.json',
  'examples/function-entry/main.ts',
  'examples/function-entry/service.ts',
  'examples/function-entry/storage/index.ts',
  'examples/function-entry/storage/store.ts',
  'examples/imports/graphify.json',
  'examples/imports/understand-anything.json',
  'examples/learning-project.ahatrace.json',
  'examples/payment-retry.ahatrace.json',
  'examples/payment-retry.md',
  '.github/workflows/ci.yml',
  '.github/workflows/release.yml',
  'scripts/install-skill.mjs',
  'skills/ahatrace/SKILL.md',
  'skills/ahatrace/agents/openai.yaml',
  'skills/ahatrace/references/advanced-workflows.md',
  'skills/ahatrace/references/analysis-protocol.md',
  'skills/ahatrace/references/authoring.md',
  'skills/ahatrace/references/visual-authoring.md',
  'skills/ahatrace/scripts/ahatrace.mjs',
  'skills/ahatrace/scripts/doctor.mjs',
];

async function put(root: string, name: string, value: string | Buffer) {
  const destination = path.join(root, name);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, value);
}
async function git(root: string, ...args: string[]) {
  return (await exec('git', args, { cwd: root, timeout: 30000, windowsHide: true })).stdout.trim();
}
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace 发行测试 '));
  temporaryRoots.push(root);
  const manifest = { name: 'ahatrace', version, engines: { node: '>=22.12.0' } };
  await put(root, '.gitignore', 'dist-release/\n');
  await put(root, 'package.json', JSON.stringify(manifest));
  await put(root, 'scripts/prepare-release.mjs', await readFile(releaseScript));
  for (const file of copiedFiles) {
    let contents = `fixture ${file}\n`;
    if (file === 'CHANGELOG.md') contents = '# Changelog\n\n## [1.0.0] - Unreleased\n\n- Change.\n';
    if (file === 'README.md') contents = '# Readme\n\n[Guide](docs/USAGE.md)\n';
    if (file === 'docs/releases/v1.0.0.md') contents = '# AhaTrace 1.0.0\n\nRelease details.\n';
    await put(root, file, contents);
    await put(root, `dist-release/package/${file}`, contents);
  }
  await put(root, 'dist-release/package/bin/ahatrace.mjs', 'console.log("fixture");\n');
  await put(root, 'dist-release/package/runtime/node/cli.mjs', 'console.log("fixture runtime");\n');
  await put(
    root,
    'dist-release/package/package.json',
    JSON.stringify({
      ...manifest,
      files: [...copiedFiles, 'bin/ahatrace.mjs', 'runtime/node/cli.mjs'],
      bin: { ahatrace: 'bin/ahatrace.mjs' },
    }),
  );
  await git(root, 'init', '-q');
  await git(root, 'config', 'core.autocrlf', 'false');
  await git(root, 'add', '-A');
  await git(
    root,
    '-c',
    'user.name=Release Test',
    '-c',
    'user.email=release-test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture',
  );
  return root;
}
async function prepare(root: string) {
  return exec(process.execPath, [path.join(root, 'scripts/prepare-release.mjs')], {
    cwd: root,
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
}
async function failedPrepare(root: string) {
  try {
    await prepare(root);
    throw new Error('prepare unexpectedly succeeded');
  } catch (error) {
    const failure = error as { code?: number; stderr?: string };
    expect(failure.code).toBe(1);
    return failure.stderr ?? '';
  }
}
function digest(value: Buffer) {
  return createHash('sha256').update(value).digest('hex');
}
function tarNames(archive: Buffer) {
  const unpacked = gunzipSync(archive);
  const names: string[] = [];
  let offset = 0;
  while (offset + 512 <= unpacked.length && unpacked[offset] !== 0) {
    const header = unpacked.subarray(offset, offset + 512);
    names.push(header.subarray(0, 100).toString('utf8').replace(/\0.*$/, ''));
    const size = Number.parseInt(
      header.subarray(124, 136).toString('ascii').replace(/\0.*$/, ''),
      8,
    );
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}
function linkArchive() {
  const header = Buffer.alloc(512);
  header.write('package/README.md', 0, 'ascii');
  header.write('0000777\0', 100, 'ascii');
  header.write('0000000\0', 108, 'ascii');
  header.write('0000000\0', 116, 'ascii');
  header.write('00000000000\0', 124, 'ascii');
  header.write('00000000000\0', 136, 'ascii');
  header.fill(32, 148, 156);
  header.write('2', 156, 'ascii');
  header.write('../../outside', 157, 'ascii');
  const checksum = [...header].reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return gzipSync(Buffer.concat([header, Buffer.alloc(1024)]));
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe('GitHub 发行资产', () => {
  it('打包已审核文件，校验清单和所有摘要，替换旧资产并如实记录 Git 状态', async () => {
    const root = await fixture();
    await prepare(root);
    const output = path.join(root, 'dist-release/github');
    const archiveName = 'ahatrace-1.0.0.tgz';
    const archive = await readFile(path.join(output, archiveName));
    const manifest = JSON.parse(await readFile(path.join(output, 'release-manifest.json'), 'utf8'));
    expect(manifest).toEqual({
      version,
      tag: 'v1.0.0',
      git: { commit: await git(root, 'rev-parse', 'HEAD'), dirty: false },
      archive: { file: archiveName, sha256: digest(archive), bytes: archive.length },
      requirements: { node: '>=22.12.0' },
    });
    expect(await readFile(path.join(output, 'RELEASE_NOTES.md'), 'utf8')).toBe(
      await readFile(path.join(root, 'docs/releases/v1.0.0.md'), 'utf8'),
    );
    const sums = (await readFile(path.join(output, 'SHA256SUMS'), 'utf8')).trim().split('\n');
    expect(sums).toHaveLength(3);
    for (const name of [archiveName, 'release-manifest.json', 'RELEASE_NOTES.md'])
      expect(sums).toContain(`${digest(await readFile(path.join(output, name)))}  ${name}`);
    const archivedFiles = tarNames(archive);
    expect(archivedFiles.sort()).toEqual(
      [...copiedFiles, 'bin/ahatrace.mjs', 'package.json', 'runtime/node/cli.mjs']
        .map((name) => `package/${name}`)
        .sort(),
    );
    await put(root, 'dist-release/github/ahatrace-0.9.0.tgz', 'obsolete');
    await put(root, 'untracked-source.txt', 'dirty, but not forbidden');
    await prepare(root);
    expect((await readdir(output)).sort()).toEqual(
      [archiveName, 'release-manifest.json', 'RELEASE_NOTES.md', 'SHA256SUMS'].sort(),
    );
    expect(
      JSON.parse(await readFile(path.join(output, 'release-manifest.json'), 'utf8')).git.dirty,
    ).toBe(true);
  }, 120000);

  it('拒绝非白名单文件、过期输入、损坏链接和缺失版本段，失败时保留已有资产', async () => {
    const root = await fixture();
    await prepare(root);
    const output = path.join(root, 'dist-release/github');
    const before = await readFile(path.join(output, 'SHA256SUMS'));
    await put(root, 'dist-release/package/private.env', 'secret');
    expect(await failedPrepare(root)).toContain('白名单');
    await rm(path.join(root, 'dist-release/package/private.env'));
    await put(root, 'README.md', 'changed since build');
    expect(await failedPrepare(root)).toContain('过期');
    await put(root, 'README.md', '[missing](docs/missing.md)\n');
    await put(root, 'dist-release/package/README.md', '[missing](docs/missing.md)\n');
    expect(await failedPrepare(root)).toContain('缺失的相对链接');
    for (const machinePath of [
      String.raw`C:\Users\example\private`,
      String.raw`C:\\Users\\example\\private`,
      await realpath(root),
    ]) {
      await put(root, 'README.md', machinePath);
      await put(root, 'dist-release/package/README.md', machinePath);
      expect(await failedPrepare(root)).toContain('本机路径');
    }
    const secret = `ghp_${'a'.repeat(32)}`;
    await put(root, 'README.md', secret);
    await put(root, 'dist-release/package/README.md', secret);
    expect(await failedPrepare(root)).toContain('凭据');
    await put(root, 'CHANGELOG.md', '# Changelog\n\n## Unreleased\n\nNothing.\n');
    expect(await failedPrepare(root)).toContain('[1.0.0]');
    expect(await readFile(path.join(output, 'SHA256SUMS'))).toEqual(before);
  }, 120000);

  it.runIf(process.platform !== 'win32')(
    '拒绝软链接，即使 npm 会忽略它',
    async () => {
      const root = await fixture();
      await symlink(path.join(root, 'README.md'), path.join(root, 'dist-release/package/link'));
      expect(await failedPrepare(root)).toContain('软链接');
    },
    30000,
  );

  it('未知文件或构建失败时，保留旧发行包并清理暂存目录', async () => {
    const root = await fixture();
    await put(
      root,
      'scripts/build-release.mjs',
      await readFile(path.resolve('scripts/build-release.mjs')),
    );
    await put(
      root,
      'node_modules/esbuild/package.json',
      JSON.stringify({
        type: 'module',
        exports: './index.mjs',
      }),
    );
    await put(
      root,
      'node_modules/esbuild/index.mjs',
      'export function build() { throw new Error("fixture build failed"); }\n',
    );
    const oldReadme = await readFile(path.join(root, 'dist-release/package/README.md'));
    const build = () =>
      exec(process.execPath, [path.join(root, 'scripts/build-release.mjs')], { cwd: root });
    await put(root, 'dist-release/package/user-file.txt', 'preserved');
    await expect(build()).rejects.toThrow(/非生成文件/);
    expect(await readFile(path.join(root, 'dist-release/package/user-file.txt'), 'utf8')).toBe(
      'preserved',
    );
    await rm(path.join(root, 'dist-release/package/user-file.txt'));
    await expect(build()).rejects.toThrow(/fixture build failed/);
    expect(await readFile(path.join(root, 'dist-release/package/README.md'))).toEqual(oldReadme);
    expect(await readdir(path.join(root, 'dist-release'))).toEqual(['package']);
  }, 30000);

  it.runIf(process.platform !== 'win32')(
    '构建目录为软链接时，在删除旧目录之前拒绝越界',
    async () => {
      const root = await fixture();
      await put(
        root,
        'scripts/build-release.mjs',
        await readFile(path.resolve('scripts/build-release.mjs')),
      );
      await put(
        root,
        'node_modules/esbuild/package.json',
        JSON.stringify({
          type: 'module',
          exports: './index.mjs',
        }),
      );
      await put(
        root,
        'node_modules/esbuild/index.mjs',
        'export function build() { throw new Error("must not build"); }\n',
      );
      await rm(path.join(root, 'dist-release'), { recursive: true });
      const outside = path.join(root, 'other-files');
      await put(outside, 'package/sentinel.txt', 'preserved');
      await symlink(outside, path.join(root, 'dist-release'), 'dir');
      await expect(
        exec(process.execPath, [path.join(root, 'scripts/build-release.mjs')], { cwd: root }),
      ).rejects.toThrow(/非软链接的普通目录/);
      expect(await readFile(path.join(outside, 'package/sentinel.txt'), 'utf8')).toBe('preserved');
    },
    30000,
  );

  it('检查归档本身并拒绝 tar 链接；版本段必须唯一且非空', () => {
    expect(() =>
      checkArchive(linkArchive(), new Map([['package/README.md', digest(Buffer.alloc(0))]])),
    ).toThrow(/链接或非普通文件/);
    expect(versionNotes('## [1.0.0]\n\n- ok\n\n## [0.9.0]\n\n- old\n', version)).toBe(
      '## [1.0.0]\n\n- ok\n',
    );
    expect(() => versionNotes('## [1.0.0]\n\n## [1.0.0]\n\n- duplicated\n', version)).toThrow();
    expect(() =>
      versionNotes('## [1.0.0]\n\n## Unreleased\n\n- no release notes\n', version),
    ).toThrow();
  });
});
