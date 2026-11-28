import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { releasePreflight } = await import(
  pathToFileURL(path.resolve('scripts/release-preflight.mjs')).href
);
const { verifyReleaseAssets } = await import(
  pathToFileURL(path.resolve('scripts/verify-release-assets.mjs')).href
);
const { verifyRemoteRelease, verifyUploadedDraftAssets } = await import(
  pathToFileURL(path.resolve('scripts/release-remote.mjs')).href
);
const exec = promisify(execFile);
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});
async function folder() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace-release-gate-'));
  roots.push(root);
  return root;
}
async function repository() {
  const root = await folder();
  const git = async (...args: string[]) =>
    (
      await exec('git', args, {
        cwd: root,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Release fixture',
          GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
          GIT_COMMITTER_NAME: 'Release fixture',
          GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
        },
      })
    ).stdout.trim();
  await git('init', '-b', 'main');
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ version: '1.0.0' }));
  await writeFile(
    path.join(root, 'package-lock.json'),
    JSON.stringify({ version: '1.0.0', packages: { '': { version: '1.0.0' } } }),
  );
  await writeFile(
    path.join(root, 'CHANGELOG.md'),
    '# Changelog\n\n## [1.0.0] - Unreleased\n\nInitial release.\n',
  );
  await mkdir(path.join(root, 'docs/releases'), { recursive: true });
  await writeFile(path.join(root, 'docs/releases/v1.0.0.md'), '# Release fixture\n');
  await git('add', '.');
  await git('commit', '-m', 'Release fixture');
  await git('tag', '-a', 'v1.0.0', '-m', 'Release fixture');
  const commit = await git('rev-parse', 'HEAD');
  await git('update-ref', 'refs/remotes/origin/main', commit);
  return { root, git, commit };
}

describe('Release source identity gate', () => {
  it('accepts an existing annotated tag on clean main and never creates or changes refs', async () => {
    const { root, git, commit } = await repository();
    const before = await git('show-ref');
    expect(await releasePreflight(root, { tag: 'v1.0.0', expectedSha: commit })).toEqual({
      version: '1.0.0',
      tag: 'v1.0.0',
      commit,
      archive: 'ahatrace-1.0.0.tgz',
      prerelease: false,
    });
    expect(await git('show-ref')).toBe(before);
  });
  it('rejects mismatched versions, missing/changed commits and uncommitted source', async () => {
    const { root, commit } = await repository();
    await expect(releasePreflight(root, { tag: 'v1.0.1', expectedSha: commit })).rejects.toThrow(
      'version',
    );
    await expect(releasePreflight(root, { tag: 'v1.0.0' })).rejects.toThrow('expected commit');
    await expect(
      releasePreflight(root, { tag: 'v1.0.0', expectedSha: '0'.repeat(40) }),
    ).rejects.toThrow('expected commit');
    await expect(
      releasePreflight(root, { tag: 'v1.0.0\nmain', expectedSha: commit }),
    ).rejects.toThrow();
    await writeFile(path.join(root, 'unreviewed.txt'), 'New source');
    await expect(releasePreflight(root, { tag: 'v1.0.0', expectedSha: commit })).rejects.toThrow(
      'uncommitted',
    );
  });
  it('rejects a tag from a branch outside main and inconsistent lock versions', async () => {
    const { root, git } = await repository();
    await git('switch', '-c', 'unreviewed');
    await writeFile(path.join(root, 'outside.txt'), 'Unreviewed branch');
    await git('add', '.');
    await git('commit', '-m', 'Outside main');
    await git('tag', '-f', 'v1.0.0');
    const commit = await git('rev-parse', 'HEAD');
    await expect(releasePreflight(root, { tag: 'v1.0.0', expectedSha: commit })).rejects.toThrow(
      'main branch',
    );
    await writeFile(path.join(root, 'package-lock.json'), JSON.stringify({ version: '0.9.0' }));
    await expect(releasePreflight(root, { tag: 'v1.0.0', expectedSha: commit })).rejects.toThrow(
      'package-lock',
    );
  });
});

async function assets(dirty = false) {
  const root = await folder();
  const data = Buffer.from('Archive byte fixture; parser is covered separately');
  const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
  const manifest = {
    version: '1.0.0',
    tag: 'v1.0.0',
    git: { commit: 'a'.repeat(40), dirty },
    archive: { file: 'ahatrace-1.0.0.tgz', sha256: sha(data), bytes: data.length },
  };
  await writeFile(path.join(root, manifest.archive.file), data);
  await writeFile(path.join(root, 'release-manifest.json'), JSON.stringify(manifest));
  await writeFile(path.join(root, 'RELEASE_NOTES.md'), '# Release fixture');
  const rehash = async () => {
    const entries = await Promise.all(
      [manifest.archive.file, 'release-manifest.json', 'RELEASE_NOTES.md'].map(
        async (file) => `${sha(await readFile(path.join(root, file)))}  ${file}`,
      ),
    );
    await writeFile(path.join(root, 'SHA256SUMS'), entries.join('\n') + '\n');
  };
  await rehash();
  return { root, manifest, rehash };
}
describe('Downloaded release candidate gate', () => {
  it('verifies all assets against the requested source and rejects archive byte drift', async () => {
    const { root } = await assets();
    expect(
      (
        await verifyReleaseAssets(root, {
          version: '1.0.0',
          commit: 'a'.repeat(40),
          requireClean: true,
        })
      ).ok,
    ).toBe(true);
    await expect(verifyReleaseAssets(root, { commit: 'b'.repeat(40) })).rejects.toThrow('commit');
    await expect(verifyReleaseAssets(root, { archiveSha256: '0'.repeat(64) })).rejects.toThrow(
      'original candidate',
    );
    await writeFile(path.join(root, 'ahatrace-1.0.0.tgz'), 'different bytes');
    await expect(verifyReleaseAssets(root)).rejects.toThrow('checksum');
  });
  it('allows local dirty candidates, blocks them at the publication gate and rejects rehashed bad bindings', async () => {
    const { root, manifest, rehash } = await assets(true);
    expect((await verifyReleaseAssets(root)).dirty).toBe(true);
    await expect(verifyReleaseAssets(root, { requireClean: true })).rejects.toThrow('clean');
    manifest.archive.bytes += 1;
    await writeFile(path.join(root, 'release-manifest.json'), JSON.stringify(manifest));
    await rehash();
    await expect(verifyReleaseAssets(root)).rejects.toThrow('Archive bytes');
  });
  it('rejects missing coverage, path traversal and unexpected uploaded files', async () => {
    const { root } = await assets();
    const checksums = await readFile(path.join(root, 'SHA256SUMS'), 'utf8');
    await writeFile(path.join(root, 'SHA256SUMS'), checksums.split('\n')[0] + '\n');
    await expect(verifyReleaseAssets(root)).rejects.toThrow('exactly once');
    await writeFile(
      path.join(root, 'SHA256SUMS'),
      checksums.replace('RELEASE_NOTES.md', '../RELEASE_NOTES.md'),
    );
    await expect(verifyReleaseAssets(root)).rejects.toThrow('Malformed');
    await writeFile(path.join(root, 'SHA256SUMS'), checksums);
    await writeFile(path.join(root, 'private.log'), 'Must not upload');
    await expect(verifyReleaseAssets(root)).rejects.toThrow('unexpected');
  });
});

describe('Remote release ref freshness', () => {
  it('requires all server-side draft asset digests to match the accepted local bytes', async () => {
    const { root, manifest } = await assets();
    const names = [
      manifest.archive.file,
      'SHA256SUMS',
      'release-manifest.json',
      'RELEASE_NOTES.md',
    ];
    const uploaded = await Promise.all(
      names.map(async (name) => {
        const bytes = await readFile(path.join(root, name));
        return {
          name,
          state: 'uploaded',
          size: bytes.length,
          digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
        };
      }),
    );
    let draft = true;
    const reader = async (endpoint: string) =>
      endpoint.includes('/assets?') ? uploaded : [{ id: 42, tag_name: 'v1.0.0', draft }];
    expect(
      (
        await verifyUploadedDraftAssets(
          'owner/ahatrace',
          'v1.0.0',
          manifest.git.commit,
          root,
          reader,
          manifest.archive.sha256,
        )
      ).files,
    ).toBe(4);
    uploaded[0].digest = `sha256:${'0'.repeat(64)}`;
    await expect(
      verifyUploadedDraftAssets(
        'owner/ahatrace',
        'v1.0.0',
        manifest.git.commit,
        root,
        reader,
        manifest.archive.sha256,
      ),
    ).rejects.toThrow('digest');
    draft = false;
    await expect(
      verifyUploadedDraftAssets(
        'owner/ahatrace',
        'v1.0.0',
        manifest.git.commit,
        root,
        reader,
        manifest.archive.sha256,
      ),
    ).rejects.toThrow('unpublished');
  });
  it('requires a successful paginated release lookup and rejects an existing draft', async () => {
    const commit = 'a'.repeat(40);
    const prefix = 'repos/owner/ahatrace';
    const reader = async (endpoint: string) => {
      if (endpoint.includes('/git/ref/')) return { object: { type: 'commit', sha: commit } };
      if (endpoint.includes('/compare/')) return { status: 'identical' };
      if (endpoint === `${prefix}/releases?per_page=100&page=1`)
        return Array.from({ length: 100 }, (_, i) => ({ tag_name: `v0.0.${i}`, draft: false }));
      return [{ tag_name: 'v1.0.0', draft: true }];
    };
    await expect(
      verifyRemoteRelease('owner/ahatrace', 'v1.0.0', commit, reader, {
        requireMissingRelease: true,
      }),
    ).rejects.toThrow('already exists');
    const broken = async (endpoint: string) => {
      if (endpoint.includes('/releases?')) throw new Error('Release query failed');
      return reader(endpoint);
    };
    await expect(
      verifyRemoteRelease('owner/ahatrace', 'v1.0.0', commit, broken, {
        requireMissingRelease: true,
      }),
    ).rejects.toThrow('query failed');
  });
  it('resolves annotated tags and accepts a main branch that has advanced', async () => {
    const requested: string[] = [];
    const commit = 'a'.repeat(40);
    const tagObject = 'b'.repeat(40);
    const responses: Record<string, unknown> = {
      'repos/owner/ahatrace/git/ref/tags/v1.0.0': { object: { type: 'tag', sha: tagObject } },
      [`repos/owner/ahatrace/git/tags/${tagObject}`]: { object: { type: 'commit', sha: commit } },
      [`repos/owner/ahatrace/compare/${commit}...main`]: { status: 'ahead' },
    };
    const result = await verifyRemoteRelease(
      'owner/ahatrace',
      'v1.0.0',
      commit,
      async (endpoint: string) => {
        requested.push(endpoint);
        if (!(endpoint in responses)) throw new Error('Unexpected endpoint');
        return responses[endpoint];
      },
    );
    expect(result.ok).toBe(true);
    expect(requested).toHaveLength(3);
  });
  it('rejects moved tags, unreachable main and API failures without remote writes', async () => {
    const commit = 'a'.repeat(40);
    await expect(
      verifyRemoteRelease('owner/ahatrace', 'v1.0.0', commit, async () => ({
        object: { type: 'commit', sha: 'b'.repeat(40) },
      })),
    ).rejects.toThrow('moved');
    await expect(
      verifyRemoteRelease('owner/ahatrace', 'v1.0.0', commit, async (endpoint: string) =>
        endpoint.includes('/compare/')
          ? { status: 'diverged' }
          : { object: { type: 'commit', sha: commit } },
      ),
    ).rejects.toThrow('remote main');
    await expect(
      verifyRemoteRelease('owner/ahatrace', 'v1.0.0', commit, async () => {
        throw new Error('API offline');
      }),
    ).rejects.toThrow('API offline');
  });
});
