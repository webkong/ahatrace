import { readFile, readdir, lstat, appendFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkVersion } from './prepare-release.mjs';

/** Bind downloaded assets to the exact candidate accepted before publication. */
export async function verifyReleaseAssets(
  directory,
  { version, commit, archiveSha256, requireClean = false } = {},
) {
  const manifest = JSON.parse(
    await readFile(path.join(directory, 'release-manifest.json'), 'utf8'),
  );
  checkVersion(manifest.version);
  if (version !== undefined && manifest.version !== version)
    throw new Error('Asset version mismatch');
  if (manifest.tag !== `v${manifest.version}`) throw new Error('Asset tag mismatch');
  if (!/^[a-f0-9]{40}$/.test(manifest.git?.commit ?? '')) throw new Error('Invalid source commit');
  if (commit !== undefined && manifest.git.commit !== commit)
    throw new Error('Asset commit mismatch');
  if (typeof manifest.git.dirty !== 'boolean' || (requireClean && manifest.git.dirty))
    throw new Error('Release assets must come from a clean source checkout');
  const archive = `ahatrace-${manifest.version}.tgz`;
  if (manifest.archive?.file !== archive) throw new Error('Unexpected archive filename');
  if (archiveSha256 !== undefined && manifest.archive.sha256 !== archiveSha256)
    throw new Error('Archive does not match the original candidate checksum');
  const expected = [archive, 'release-manifest.json', 'RELEASE_NOTES.md', 'SHA256SUMS'];
  const actual = await readdir(directory);
  if (actual.length !== expected.length || expected.some((name) => !actual.includes(name)))
    throw new Error('Release asset set is incomplete or contains unexpected files');
  for (const name of expected)
    if (!(await lstat(path.join(directory, name))).isFile())
      throw new Error('Release assets must be regular files');
  const checksums = (await readFile(path.join(directory, 'SHA256SUMS'), 'utf8'))
    .trim()
    .split(/\r?\n/);
  const entries = checksums.map((line) => {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9_+.-]+)$/.exec(line);
    if (!match) throw new Error('Malformed SHA256SUMS');
    return { hash: match[1], file: match[2] };
  });
  if (
    entries.length !== 3 ||
    new Set(entries.map((entry) => entry.file)).size !== 3 ||
    expected
      .filter((name) => name !== 'SHA256SUMS')
      .some((name) => !entries.some((e) => e.file === name))
  )
    throw new Error('SHA256SUMS must cover the archive, manifest and notes exactly once');
  for (const entry of entries) {
    const bytes = await readFile(path.join(directory, entry.file));
    if (createHash('sha256').update(bytes).digest('hex') !== entry.hash)
      throw new Error(`Asset checksum mismatch: ${entry.file}`);
    if (
      entry.file === archive &&
      (manifest.archive.sha256 !== entry.hash || manifest.archive.bytes !== bytes.length)
    )
      throw new Error('Archive bytes do not match the manifest');
  }
  return {
    ok: true,
    version: manifest.version,
    commit: manifest.git.commit,
    archive,
    sha256: manifest.archive.sha256,
    dirty: manifest.git.dirty,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      directory: { type: 'string', default: 'dist-release/github' },
      'require-clean': { type: 'boolean' },
    },
  });
  const result = await verifyReleaseAssets(path.resolve(values.directory), {
    version: process.env.AHATRACE_RELEASE_VERSION,
    commit: process.env.AHATRACE_EXPECTED_SHA,
    archiveSha256: process.env.AHATRACE_EXPECTED_ARCHIVE_SHA,
    requireClean: values['require-clean'] ?? false,
  });
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, `sha256=${result.sha256}\n`);
  console.log(JSON.stringify(result, null, 2));
}
