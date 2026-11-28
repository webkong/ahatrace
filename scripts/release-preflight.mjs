import { readFile, appendFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkVersion, versionNotes } from './prepare-release.mjs';

const exec = promisify(execFile);

/** Read-only gate for an existing release tag. Never creates refs or uploads code. */
export async function releasePreflight(root, { tag, expectedSha, mainRef = 'origin/main' }) {
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
  if (typeof tag !== 'string' || !tag.startsWith('v'))
    throw new Error('Release tag must use v<major>.<minor>.<patch>');
  checkVersion(tag.slice(1));
  if (tag !== `v${manifest.version}`) throw new Error('Tag does not match package.json version');
  if (manifest.version !== lock.version || manifest.version !== lock.packages?.['']?.version)
    throw new Error('package-lock.json version does not match package.json');
  if (!/^[a-f0-9]{40}$/.test(expectedSha ?? ''))
    throw new Error('An explicit full 40-character expected commit SHA is required');
  const git = async (...args) =>
    (await exec('git', args, { cwd: root, timeout: 15000, maxBuffer: 1024 * 1024 })).stdout.trim();
  const commit = await git('rev-parse', 'HEAD');
  if (commit !== expectedSha) throw new Error('Checkout does not match the expected commit');
  if ((await git('rev-parse', '--verify', `refs/tags/${tag}^{commit}`)) !== commit)
    throw new Error('Tag does not point to the checked-out commit');
  await git('rev-parse', '--verify', mainRef);
  try {
    await git('merge-base', '--is-ancestor', commit, mainRef);
  } catch {
    throw new Error('Release commit is not on the verified main branch');
  }
  if (await git('status', '--porcelain=v1', '--untracked-files=all'))
    throw new Error('Release checkout has uncommitted or untracked source changes');
  const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
  versionNotes(changelog, manifest.version);
  const notes = await readFile(path.join(root, 'docs/releases', `${tag}.md`), 'utf8');
  if (!notes.trim()) throw new Error('Version release notes must not be empty');
  return {
    version: manifest.version,
    tag,
    commit,
    archive: `ahatrace-${manifest.version}.tgz`,
    prerelease: manifest.version.split('+', 1)[0].includes('-'),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await releasePreflight(fileURLToPath(new URL('..', import.meta.url)), {
    tag: process.env.AHATRACE_RELEASE_TAG,
    expectedSha: process.env.AHATRACE_EXPECTED_SHA,
  });
  if (process.env.GITHUB_OUTPUT)
    await appendFile(
      process.env.GITHUB_OUTPUT,
      Object.entries(result)
        .map(([key, value]) => `${key}=${value}`)
        .join('\n') + '\n',
    );
  console.log(JSON.stringify(result, null, 2));
}
