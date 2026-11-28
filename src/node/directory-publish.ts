import { lstat, mkdir, open, readFile, readdir, rename, rm, rmdir, unlink } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { BigIntStats } from 'node:fs';

interface DirectoryPublishOptions {
  platform?: NodeJS.Platform;
  existsMessage?: string;
}

interface OwnedPath {
  path: string;
  identity?: { dev: bigint; ino: bigint };
}

const identityOf = (stat: BigIntStats) => ({ dev: stat.dev, ino: stat.ino });

/** Gather the whole tree before creating the destination. Links and special files are not bundles. */
async function collectFiles(staging: string) {
  const directories: string[] = [];
  const files: string[] = [];
  const root = await lstat(staging);
  if (!root.isDirectory() || root.isSymbolicLink())
    throw new Error('暂存路径必须是普通目录，不能使用软链接');

  async function visit(relative: string) {
    const entries = (await readdir(path.join(staging, relative))).sort();
    for (const name of entries) {
      const entry = path.join(relative, name);
      const info = await lstat(path.join(staging, entry));
      if (info.isDirectory() && !info.isSymbolicLink()) {
        directories.push(entry);
        await visit(entry);
      } else if (info.isFile() && !info.isSymbolicLink()) {
        files.push(entry);
      } else {
        throw new Error(`暂存目录不能包含软链接或非常规文件：${entry}`);
      }
    }
  }
  await visit('');
  if (!files.includes('verification.json'))
    throw new Error('暂存目录缺少 verification.json 完成标记');
  return { directories, files: files.filter((file) => file !== 'verification.json') };
}

async function reserve(target: string, existsMessage?: string) {
  try {
    await mkdir(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' && existsMessage)
      throw new Error(existsMessage);
    throw error;
  }
}

/** Avoid removing a different entry if a writer replaced one of ours before rollback. */
async function stillOwned(entry: OwnedPath) {
  if (!entry.identity) return false;
  const current = await lstat(entry.path, { bigint: true });
  return current.dev === entry.identity.dev && current.ino === entry.identity.ino;
}

async function rollBack(files: OwnedPath[], directories: OwnedPath[]) {
  for (const file of files.reverse()) {
    try {
      if (await stillOwned(file)) await unlink(file.path);
    } catch {
      // Keep the original publication error; the entry may have been changed externally.
    }
  }
  for (const directory of directories.reverse()) {
    try {
      if (await stillOwned(directory)) await rmdir(directory.path);
    } catch {
      // rmdir only removes empty directories, preserving external additions.
    }
  }
}

async function closeHandle(handle: FileHandle) {
  try {
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

/** Publish a new bundle without replacing an existing destination. */
export async function publishNewDirectory(
  staging: string,
  target: string,
  options: DirectoryPublishOptions = {},
) {
  const contents = await collectFiles(staging);
  await reserve(target, options.existsMessage);
  const directories: OwnedPath[] = [{ path: target }];
  const files: OwnedPath[] = [];
  try {
    directories[0].identity = identityOf(await lstat(target, { bigint: true }));
    if ((options.platform ?? process.platform) !== 'win32') {
      await rename(staging, target);
      return;
    }
    for (const relative of contents.directories) {
      const directory: OwnedPath = { path: path.join(target, relative) };
      await mkdir(directory.path);
      directories.push(directory);
      directory.identity = identityOf(await lstat(directory.path, { bigint: true }));
    }
    // The receipt is the completion marker and is created only after every other file.
    for (const relative of [...contents.files, 'verification.json']) {
      const file: OwnedPath = { path: path.join(target, relative) };
      const handle = await open(file.path, 'wx');
      files.push(file);
      try {
        file.identity = identityOf(await handle.stat({ bigint: true }));
        await handle.writeFile(await readFile(path.join(staging, relative)));
      } catch (error) {
        await closeHandle(handle).catch(() => {});
        throw error;
      }
      await closeHandle(handle);
    }
    await rm(staging, { recursive: true, force: true });
  } catch (error) {
    await rollBack(files, directories);
    throw error;
  }
}
