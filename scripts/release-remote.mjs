import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkVersion } from './prepare-release.mjs';
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { verifyReleaseAssets } from './verify-release-assets.mjs';

const exec = promisify(execFile);

async function releasesForTag(prefix, tag, readApi) {
  const matches = [];
  for (let page = 1; page <= 100; page++) {
    const releases = await readApi(`${prefix}/releases?per_page=100&page=${page}`);
    if (!Array.isArray(releases)) throw new Error('Could not inspect existing releases');
    matches.push(...releases.filter((release) => release.tag_name === tag));
    if (releases.length < 100) return matches;
  }
  throw new Error('Existing release inspection limit exceeded');
}

/** Fresh read of GitHub refs; local checkout refs are insufficient after long-running gates. */
export async function verifyRemoteRelease(
  repository,
  tag,
  commit,
  readApi,
  { requireMissingRelease = false } = {},
) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository ?? ''))
    throw new Error('A valid explicit GitHub owner/repository is required');
  if (typeof tag !== 'string' || !tag.startsWith('v')) throw new Error('Invalid release tag');
  checkVersion(tag.slice(1));
  if (!/^[a-f0-9]{40}$/.test(commit ?? '')) throw new Error('Invalid expected source commit');
  const prefix = `repos/${repository}`;
  let object = (await readApi(`${prefix}/git/ref/tags/${encodeURIComponent(tag)}`)).object;
  const seen = new Set();
  for (let depth = 0; object?.type === 'tag'; depth++) {
    if (depth >= 8 || !/^[a-f0-9]{40}$/.test(object.sha ?? '') || seen.has(object.sha))
      throw new Error('Remote tag could not be safely resolved');
    seen.add(object.sha);
    object = (await readApi(`${prefix}/git/tags/${object.sha}`)).object;
  }
  if (object?.type !== 'commit' || object.sha !== commit)
    throw new Error('Remote release tag moved or does not match the verified archive commit');
  const comparison = await readApi(`${prefix}/compare/${commit}...main`);
  if (!['identical', 'ahead'].includes(comparison.status))
    throw new Error('Verified release commit is no longer on remote main');
  if (requireMissingRelease) {
    // A failed query is not evidence of absence. REST lists drafts for this write-capable actor.
    if ((await releasesForTag(prefix, tag, readApi)).length)
      throw new Error('A release already exists for this tag; no assets were overwritten');
  }
  return { ok: true, repository, tag, commit, remoteMain: comparison.status };
}

/** Confirm the server stored all four exact files, in an unpublished draft. */
export async function verifyUploadedDraftAssets(
  repository,
  tag,
  commit,
  directory,
  readApi,
  archiveSha256,
) {
  const candidate = await verifyReleaseAssets(directory, {
    version: tag.slice(1),
    commit,
    archiveSha256,
    requireClean: true,
  });
  const prefix = `repos/${repository}`;
  const releases = await releasesForTag(prefix, tag, readApi);
  if (releases.length !== 1 || releases[0].draft !== true || !Number.isSafeInteger(releases[0].id))
    throw new Error('Exactly one unpublished draft must exist for this candidate');
  const assets = await readApi(`${prefix}/releases/${releases[0].id}/assets?per_page=100&page=1`);
  const names = [candidate.archive, 'SHA256SUMS', 'release-manifest.json', 'RELEASE_NOTES.md'];
  if (
    !Array.isArray(assets) ||
    assets.length !== names.length ||
    new Set(assets.map((asset) => asset.name)).size !== names.length
  )
    throw new Error('Uploaded draft asset set is incomplete or duplicated');
  for (const name of names) {
    const asset = assets.find((entry) => entry.name === name);
    const bytes = await readFile(path.join(directory, name));
    const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    if (
      !asset ||
      asset.state !== 'uploaded' ||
      asset.size !== bytes.length ||
      asset.digest !== digest
    )
      throw new Error(`Uploaded asset digest or size mismatch: ${name}`);
  }
  return {
    ok: true,
    draft: true,
    releaseId: releases[0].id,
    sha256: candidate.sha256,
    files: names.length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      'require-missing-release': { type: 'boolean' },
      'verify-draft-assets': { type: 'string' },
    },
  });
  const readApi = async (endpoint) => {
    const { stdout } = await exec('gh', ['api', endpoint], {
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  };
  const result = await verifyRemoteRelease(
    process.env.GH_REPO,
    process.env.RELEASE_TAG,
    process.env.RELEASE_COMMIT,
    readApi,
    { requireMissingRelease: values['require-missing-release'] ?? false },
  );
  console.log(JSON.stringify(result, null, 2));
  if (values['verify-draft-assets'])
    console.log(
      JSON.stringify(
        await verifyUploadedDraftAssets(
          process.env.GH_REPO,
          process.env.RELEASE_TAG,
          process.env.RELEASE_COMMIT,
          path.resolve(values['verify-draft-assets']),
          readApi,
          process.env.AHATRACE_EXPECTED_ARCHIVE_SHA,
        ),
        null,
        2,
      ),
    );
}
