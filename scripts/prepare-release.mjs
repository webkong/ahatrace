import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const maximumArchiveBytes = 64 * 1024 * 1024;
const maximumUnpackedBytes = 128 * 1024 * 1024;

// Keep this explicit: an added Skill file or linked document needs review before release.
export function releaseCopyFiles(version) {
  return [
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
    `docs/releases/v${version}.md`,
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
}

export function releasePackageFiles(version) {
  return [...releaseCopyFiles(version), 'bin/ahatrace.mjs', 'package.json', 'runtime/node/cli.mjs'];
}

export async function ensureRegularFile(base, name) {
  const segments = name.split('/');
  for (let i = 1; i <= segments.length; i++) {
    const entry = await lstat(path.join(base, ...segments.slice(0, i)));
    if (entry.isSymbolicLink() || (i === segments.length ? !entry.isFile() : !entry.isDirectory()))
      fail(`发行输入必须是非软链接的普通文件：${name}`);
  }
}

// npm.cmd is a batch file and cannot be passed safely to execFile on Windows.
// Resolve npm's JS entry point and invoke it with Node, without shell quoting.
export async function npmCommand(env = process.env) {
  const cli = env.npm_execpath;
  if (cli && path.basename(cli).toLowerCase() === 'npm-cli.js') {
    await access(cli);
    return { file: process.execPath, prefix: [cli] };
  }
  if (process.platform !== 'win32') return { file: 'npm', prefix: [] };
  const candidates = [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')];
  try {
    const where = await exec('where.exe', ['npm.cmd'], { env, windowsHide: true });
    for (const entry of where.stdout.split(/\r?\n/).filter(Boolean)) {
      candidates.push(path.join(path.dirname(entry), 'node_modules/npm/bin/npm-cli.js'));
      candidates.push(path.join(path.dirname(entry), '../lib/node_modules/npm/bin/npm-cli.js'));
    }
  } catch {
    // The diagnostic below also covers an absent npm on PATH.
  }
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return { file: process.execPath, prefix: [candidate] };
    } catch {
      // Continue looking for the actual JS entry point.
    }
  }
  throw new Error('无法定位 npm-cli.js；请安装与当前 Node 对应的 npm。');
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function fail(message) {
  throw new Error(message);
}

export function checkVersion(version) {
  if (
    typeof version !== 'string' ||
    !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
      version,
    )
  )
    fail('package.json 需要有效版本号。');
}

export function versionNotes(changelog, version) {
  const headings = [...changelog.matchAll(/^##[ \t]+\[([^\]\r\n]+)\][^\r\n]*\r?$/gm)];
  const matching = headings.filter((heading) => heading[1] === version);
  if (matching.length !== 1) fail(`CHANGELOG.md 必须恰有一个 [${version}] 版本段。`);
  const heading = matching[0];
  // Any subsequent level-two heading, including [Unreleased] or plain Unreleased,
  // ends this section. Do not include other versions in the release notes.
  const contentStart = heading.index + heading[0].length;
  const remaining = changelog.slice(contentStart);
  const next = remaining.search(/^##[ \t]+/m);
  const body = remaining.slice(0, next < 0 ? undefined : next).trim();
  if (!body) fail(`CHANGELOG.md 的 [${version}] 版本段为空。`);
  return `${heading[0].trim()}\n\n${body}\n`;
}

async function directoryFiles(base, prefix = '') {
  if (!prefix) {
    const rootEntry = await lstat(base);
    if (rootEntry.isSymbolicLink() || !rootEntry.isDirectory())
      fail(`发行目录必须是非软链接的普通目录：${base}`);
  }
  const result = [];
  for (const entry of await readdir(path.join(base, prefix), { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    const item = await lstat(path.join(base, name));
    if (item.isSymbolicLink()) fail(`发行目录不允许软链接：${name}`);
    if (item.isDirectory()) result.push(...(await directoryFiles(base, name)));
    else if (item.isFile()) result.push(name);
    else fail(`发行目录仅允许普通文件：${name}`);
  }
  return result;
}

function inspectText(name, content) {
  if (!/\.(?:md|mjs|js|ts|json|ya?ml|html)$/i.test(name)) return;
  const value = content.toString('utf8');
  const localPaths = [path.resolve(root), homedir()].flatMap((item) => [
    item,
    item.replaceAll('\\', '/'),
    item.replaceAll('\\', '\\\\'),
  ]);
  if (
    localPaths.some((item) => item.length > 3 && value.includes(item)) ||
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(value) ||
    /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b/.test(
      value,
    ) ||
    /(?:\/Users\/[^/\s"'`<>]+|\/home\/[^/\s"'`<>]+|[A-Za-z]:(?:\/Users\/|\\{1,2}Users\\{1,2})[^/\\\s"'`<>]+)/.test(
      value,
    )
  )
    fail(`发行文件包含疑似凭据或本机路径：${name}`);
}

function checkMarkdownLinks(name, content, files) {
  let fence = null;
  for (const line of content.toString('utf8').split(/\r?\n/)) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    for (const match of line.matchAll(/\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+[^)]*)?\)/g)) {
      const link = match[1] ?? match[2];
      if (link.startsWith('#') || /^(?:https?:|mailto:)/i.test(link)) continue;
      if (/^[a-z][a-z\d+.-]*:/i.test(link) || link.startsWith('/'))
        fail(`发行文档包含不受支持的链接：${name} -> ${link}`);
      let target;
      try {
        target = decodeURIComponent(link.split(/[?#]/, 1)[0]);
      } catch {
        fail(`发行文档的链接编码无效：${name} -> ${link}`);
      }
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(name), target));
      if (!files.has(resolved)) fail(`发行文档存在缺失的相对链接：${name} -> ${link}`);
    }
  }
}

export async function checkPackage(packageRoot, version, sourceRoot) {
  const expected = releasePackageFiles(version).sort();
  const actual = (await directoryFiles(packageRoot)).sort();
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    const wanted = new Set(expected),
      found = new Set(actual);
    fail(
      `发行目录与白名单不符；缺少：${expected.filter((f) => !found.has(f)).join(', ') || '无'}；多出：${actual.filter((f) => !wanted.has(f)).join(', ') || '无'}`,
    );
  }
  // All of the Skill must be represented in the reviewed whitelist, not merely
  // whichever files npm happens to include.
  const sourceSkill = (await directoryFiles(path.join(sourceRoot, 'skills/ahatrace')))
    .map((file) => `skills/ahatrace/${file}`)
    .sort();
  const allowedSkill = expected.filter((file) => file.startsWith('skills/ahatrace/'));
  if (JSON.stringify(sourceSkill) !== JSON.stringify(allowedSkill))
    fail('完整 Skill 与发行白名单不一致；请先审查并更新白名单。');

  const files = new Map();
  const allowed = new Set(expected);
  const copied = new Set(releaseCopyFiles(version));
  for (const name of expected) {
    const content = await readFile(path.join(packageRoot, name));
    inspectText(name, content);
    if (name.endsWith('.md')) checkMarkdownLinks(name, content, allowed);
    if (copied.has(name)) {
      const source = await readFile(path.join(sourceRoot, name));
      if (!content.equals(source)) fail(`发行目录中的文件已过期，请重新构建：${name}`);
    }
    files.set(`package/${name}`, sha256(content));
  }
  return files;
}

export async function checkPreviousPackage(output, version) {
  let entry;
  try {
    entry = await lstat(output);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if (!entry.isDirectory() || entry.isSymbolicLink())
    fail('dist-release/package 必须是受控的普通目录。');
  const files = new Set(releasePackageFiles(version));
  const directories = new Set();
  for (const name of files) {
    let dir = path.posix.dirname(name);
    while (dir !== '.') {
      directories.add(dir);
      dir = path.posix.dirname(dir);
    }
  }
  async function visit(prefix = '') {
    for (const child of await readdir(path.join(output, prefix), { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${child.name}` : child.name;
      if (child.isDirectory() && directories.has(name)) await visit(name);
      else if (
        !child.isFile() ||
        (!files.has(name) && !/^docs\/releases\/v[0-9A-Za-z.-]+\.md$/.test(name))
      )
        fail(`旧发行目录包含非生成文件，未覆盖：${name}`);
    }
  }
  await visit();
  return true;
}

function octal(header, from, length) {
  const raw = header
    .subarray(from, from + length)
    .toString('ascii')
    .replace(/\0.*$/, '')
    .trim();
  if (!/^[0-7]*$/.test(raw)) fail('归档包含不支持的 tar 数值。');
  return raw ? Number.parseInt(raw, 8) : 0;
}

function tarString(header, from, length) {
  return header
    .subarray(from, from + length)
    .toString('utf8')
    .replace(/\0.*$/, '');
}

export function checkArchive(compressed, expected) {
  if (compressed.length > maximumArchiveBytes) fail('发行归档超过大小限制。');
  let tar;
  try {
    tar = gunzipSync(compressed, { maxOutputLength: maximumUnpackedBytes });
  } catch {
    fail('发行归档不是有效的、限额内的 gzip 数据。');
  }
  let offset = 0;
  const seen = new Set();
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      if (!tar.subarray(offset).every((byte) => byte === 0)) fail('tar 结束块之后存在数据。');
      break;
    }
    const checksum = octal(header, 148, 8);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
    if (checksum !== sum) fail('tar 文件头校验失败。');
    const prefix = tarString(header, 345, 155);
    const name = `${prefix ? `${prefix}/` : ''}${tarString(header, 0, 100)}`;
    const type = header[156];
    if (type !== 0 && type !== 48) fail(`归档不允许链接或非普通文件：${name}`);
    if (!expected.has(name) || seen.has(name)) fail(`归档包含未允许或重复的文件：${name}`);
    const size = octal(header, 124, 12);
    const start = offset + 512;
    if (start + size > tar.length) fail(`归档文件不完整：${name}`);
    if (sha256(tar.subarray(start, start + size)) !== expected.get(name))
      fail(`归档与已审核的发行目录不一致：${name}`);
    seen.add(name);
    offset = start + Math.ceil(size / 512) * 512;
  }
  if (offset + 512 > tar.length || seen.size !== expected.size)
    fail('归档缺少结束块或白名单中的文件。');
}

async function gitState() {
  const options = { cwd: root, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  const [commit, status] = await Promise.all([
    exec('git', ['rev-parse', '--verify', 'HEAD'], options),
    exec('git', ['status', '--porcelain=v1', '--untracked-files=all'], options),
  ]);
  const hash = commit.stdout.trim();
  if (!/^[0-9a-f]{40}$/i.test(hash)) fail('无法确定 Git commit。');
  return { commit: hash, dirty: status.stdout.length > 0, status: status.stdout };
}

async function checkPreviousOutput(output) {
  let existing;
  try {
    existing = await lstat(output);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if (!existing.isDirectory() || existing.isSymbolicLink())
    fail('dist-release/github 必须是受控的普通目录。');
  for (const entry of await readdir(output, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !/^(?:ahatrace-[0-9A-Za-z.+-]+\.tgz|SHA256SUMS|release-manifest\.json|RELEASE_NOTES\.md)$/.test(
        entry.name,
      )
    )
      fail(`旧发行目录包含非生成文件，未覆盖：${entry.name}`);
  }
  return true;
}

async function main() {
  if (process.argv.length !== 2) fail('prepare-release 不接收参数。');
  await ensureRegularFile(root, 'package.json');
  const sourceManifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const { version } = sourceManifest;
  checkVersion(version);
  if (sourceManifest.name !== 'ahatrace' || typeof sourceManifest.engines?.node !== 'string')
    fail('package.json 缺少有效的包名或 Node 运行要求。');
  for (const name of releaseCopyFiles(version)) await ensureRegularFile(root, name);
  versionNotes(await readFile(path.join(root, 'CHANGELOG.md'), 'utf8'), version);
  const notes = await readFile(path.join(root, `docs/releases/v${version}.md`), 'utf8');
  if (!notes.trim()) fail(`docs/releases/v${version}.md 不能为空。`);
  inspectText('RELEASE_NOTES.md', Buffer.from(notes));
  const parent = path.join(root, 'dist-release');
  const parentInfo = await lstat(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink())
    fail('dist-release 必须是普通目录。');
  const packageRoot = path.join(root, 'dist-release/package');
  const packageInfo = await lstat(packageRoot);
  if (!packageInfo.isDirectory() || packageInfo.isSymbolicLink())
    fail('dist-release/package 必须是普通目录。');
  await ensureRegularFile(packageRoot, 'package.json');
  const packageManifest = JSON.parse(
    await readFile(path.join(packageRoot, 'package.json'), 'utf8'),
  );
  if (
    packageManifest.name !== sourceManifest.name ||
    packageManifest.version !== version ||
    packageManifest.engines?.node !== sourceManifest.engines.node ||
    packageManifest.dependencies ||
    packageManifest.devDependencies
  )
    fail('已构建包的版本、运行要求或依赖不符，请重新构建。');
  const files = await checkPackage(packageRoot, version, root);
  const git = await gitState();
  const output = path.join(parent, 'github');
  const hadPrevious = await checkPreviousOutput(output);
  const staging = await mkdtemp(path.join(parent, '.github-stage-'));
  const previous = `${staging}-previous`;
  let movedPrevious = false;
  let published = false;
  try {
    const npm = await npmCommand();
    const result = await exec(
      npm.file,
      [
        ...npm.prefix,
        'pack',
        packageRoot,
        '--offline',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        staging,
      ],
      { cwd: root, timeout: 120000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
    );
    const packed = JSON.parse(result.stdout);
    const archiveName = `ahatrace-${version}.tgz`;
    if (!Array.isArray(packed) || packed.length !== 1 || packed[0].filename !== archiveName)
      fail('npm pack 返回了意外的归档名称。');
    const archive = await readFile(path.join(staging, archiveName));
    checkArchive(archive, files);
    const manifest = {
      version,
      tag: `v${version}`,
      git: { commit: git.commit, dirty: git.dirty },
      archive: { file: archiveName, sha256: sha256(archive), bytes: archive.length },
      requirements: { node: sourceManifest.engines.node },
    };
    const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
    const notesBytes = Buffer.from(notes);
    await writeFile(path.join(staging, 'release-manifest.json'), manifestBytes);
    await writeFile(path.join(staging, 'RELEASE_NOTES.md'), notesBytes);
    await writeFile(
      path.join(staging, 'SHA256SUMS'),
      [
        `${sha256(archive)}  ${archiveName}`,
        `${sha256(manifestBytes)}  release-manifest.json`,
        `${sha256(notesBytes)}  RELEASE_NOTES.md`,
      ].join('\n') + '\n',
    );
    const finalGit = await gitState();
    if (finalGit.commit !== git.commit || finalGit.status !== git.status)
      fail('准备期间 Git 状态发生变化，请重新构建并准备发行资产。');
    // Recheck immediately before the atomic directory swap.
    if ((await checkPreviousOutput(output)) !== hadPrevious)
      fail('准备期间发行目录发生变化，未覆盖。');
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
    console.log(`已准备本地 GitHub 发行资产：${output}`);
  } finally {
    if (!published) await rm(staging, { recursive: true, force: true });
    // Never delete the previous result when restoration failed.
  }
}

let invokedDirectly = false;
try {
  invokedDirectly = Boolean(
    process.argv[1] &&
    realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)),
  );
} catch {
  // Importing this module does not require the caller's argv to name a file.
}
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`发行准备失败：${error.message}`);
    process.exitCode = 1;
  });
}
