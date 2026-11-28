import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import type { PathLike } from 'node:fs';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { publishNewDirectory } from '../src/node/directory-publish';

// Intercept only exclusive destination opens. All data and cleanup operations still
// use the real filesystem, and individual tests inject failures through real handles.
const hooks = vi.hoisted(() => ({
  beforeOpen: undefined as ((file: PathLike, flags: string | number) => Promise<void>) | undefined,
  afterOpen: undefined as
    ((file: PathLike, flags: string | number, handle: FileHandle) => void) | undefined,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    open: async (file: PathLike, flags: string | number, mode?: import('node:fs').Mode) => {
      await hooks.beforeOpen?.(file, flags);
      const handle = await actual.open(file, flags, mode);
      hooks.afterOpen?.(file, flags, handle);
      return handle;
    },
  };
});

const roots: string[] = [];
const runFile = promisify(execFile);
const files = new Map([
  ['nested/a.txt', Buffer.from('项目指南\n', 'utf8')],
  ['nested/b.bin', Buffer.from([0, 255, 128, 1, 10, 13, 0])],
  ['nested/sub/图解.svg', Buffer.from('<svg>流程</svg>\n', 'utf8')],
  ['verification.json', Buffer.from('{"status":"passed"}\n', 'utf8')],
]);

afterEach(async () => {
  hooks.beforeOpen = undefined;
  hooks.afterOpen = undefined;
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace-directory-publish-'));
  roots.push(root);
  const staging = path.join(root, 'staging');
  const target = path.join(root, 'target');
  await mkdir(path.join(staging, 'nested/sub'), { recursive: true });
  await mkdir(path.join(staging, 'empty'));
  for (const [name, contents] of files) await writeFile(path.join(staging, name), contents);
  return { root, staging, target };
}

function destinationName(file: PathLike, flags: string | number, target: string) {
  if (flags !== 'wx' || typeof file !== 'string') return undefined;
  const relative = path.relative(target, file);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`)) return undefined;
  if (path.isAbsolute(relative)) return undefined;
  return relative.split(path.sep).join('/');
}

async function expectFiles(directory: string) {
  for (const [name, contents] of files) {
    expect(await readFile(path.join(directory, name))).toEqual(contents);
  }
}

describe('独占发布图文目录', () => {
  it('Windows 分支保留真实文件树与字节，收据最后创建且句柄关闭', async () => {
    const { staging, target } = await setup();
    const opened: string[] = [];
    const handles: FileHandle[] = [];
    hooks.beforeOpen = async (file, flags) => {
      const name = destinationName(file, flags, target);
      if (!name) return;
      if (name === 'verification.json') {
        for (const [otherName, contents] of files) {
          if (otherName !== name)
            expect(await readFile(path.join(target, otherName))).toEqual(contents);
        }
        await expect(access(path.join(target, name))).rejects.toMatchObject({ code: 'ENOENT' });
      }
      opened.push(name);
    };
    hooks.afterOpen = (file, flags, handle) => {
      if (destinationName(file, flags, target)) handles.push(handle);
    };

    await publishNewDirectory(staging, target, { platform: 'win32' });

    expect(opened.at(-1)).toBe('verification.json');
    expect([...opened].sort()).toEqual([...files.keys()].sort());
    expect(handles).toHaveLength(files.size);
    expect(handles.every((handle) => handle.fd === -1)).toBe(true);
    await expectFiles(target);
    expect((await readdir(target)).sort()).toEqual(['empty', 'nested', 'verification.json']);
    expect((await readdir(path.join(target, 'nested'))).sort()).toEqual(['a.txt', 'b.bin', 'sub']);
    expect(await readdir(path.join(target, 'empty'))).toEqual([]);
    await expect(access(staging)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('已有空目录、非空目录或文件均拒绝覆盖并保留暂存和目标', async () => {
    const { root, staging } = await setup();
    const empty = path.join(root, 'already-empty');
    const populated = path.join(root, 'already-populated');
    const regularFile = path.join(root, 'already-file');
    await mkdir(empty);
    await mkdir(populated);
    await writeFile(path.join(populated, 'keep.txt'), 'external data');
    await writeFile(regularFile, 'original file');

    for (const target of [empty, populated, regularFile]) {
      await expect(
        publishNewDirectory(staging, target, { platform: 'win32', existsMessage: '目标已存在' }),
      ).rejects.toThrow('目标已存在');
      await expectFiles(staging);
    }
    expect(await readdir(empty)).toEqual([]);
    expect(await readdir(populated)).toEqual(['keep.txt']);
    expect(await readFile(path.join(populated, 'keep.txt'), 'utf8')).toBe('external data');
    expect(await readFile(regularFile, 'utf8')).toBe('original file');
  });

  it('部分写入失败后关闭句柄，只清理本次内容并保留外部新增文件', async () => {
    const { staging, target } = await setup();
    const opened: string[] = [];
    const handles: FileHandle[] = [];
    const outsideRoot = path.join(target, 'external-root.txt');
    let outsideNested = '';
    let partialWriteObserved = false;
    hooks.afterOpen = (file, flags, handle) => {
      const name = destinationName(file, flags, target);
      if (!name) return;
      opened.push(name);
      handles.push(handle);
      if (opened.length !== 2) return;
      const originalWrite = handle.writeFile.bind(handle);
      vi.spyOn(handle, 'writeFile').mockImplementation(async () => {
        const first = opened[0];
        expect(await readFile(path.join(target, first))).toEqual(files.get(first));
        await originalWrite(Buffer.from('partial bytes'));
        partialWriteObserved =
          (await readFile(path.join(target, name), 'utf8')) === 'partial bytes';
        outsideNested = path.join(path.dirname(path.join(target, first)), 'external-nested.txt');
        await writeFile(outsideRoot, 'outside root');
        await writeFile(outsideNested, 'outside nested');
        throw new Error('injected write failure');
      });
    };

    await expect(publishNewDirectory(staging, target, { platform: 'win32' })).rejects.toThrow(
      'injected write failure',
    );

    expect(partialWriteObserved).toBe(true);
    expect(opened).toHaveLength(2);
    expect(opened).not.toContain('verification.json');
    expect(handles.every((handle) => handle.fd === -1)).toBe(true);
    for (const name of files.keys()) {
      await expect(access(path.join(target, name))).rejects.toMatchObject({ code: 'ENOENT' });
    }
    expect(await readFile(outsideRoot, 'utf8')).toBe('outside root');
    expect(await readFile(outsideNested, 'utf8')).toBe('outside nested');
    expect((await readdir(target)).sort()).toEqual(['external-root.txt', 'nested']);
    expect(await readdir(path.join(target, 'nested'))).toEqual(['external-nested.txt']);
    await expectFiles(staging);
  });

  it('收据自身写入失败时移除部分收据并关闭所有句柄', async () => {
    const { staging, target } = await setup();
    const handles: FileHandle[] = [];
    let receiptWriteObserved = false;
    hooks.afterOpen = (file, flags, handle) => {
      const name = destinationName(file, flags, target);
      if (!name) return;
      handles.push(handle);
      if (name !== 'verification.json') return;
      const originalWrite = handle.writeFile.bind(handle);
      vi.spyOn(handle, 'writeFile').mockImplementation(async () => {
        await originalWrite(Buffer.from('partial receipt'));
        receiptWriteObserved = true;
        throw new Error('injected receipt failure');
      });
    };

    await expect(publishNewDirectory(staging, target, { platform: 'win32' })).rejects.toThrow(
      'injected receipt failure',
    );

    expect(receiptWriteObserved).toBe(true);
    expect(handles).toHaveLength(files.size);
    expect(handles.every((handle) => handle.fd === -1)).toBe(true);
    await expect(access(path.join(target, 'verification.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
    await expectFiles(staging);
  });

  it('失败回滚时保留外部替换到已发布路径的文件', async () => {
    const { root, staging, target } = await setup();
    const opened: string[] = [];
    const handles: FileHandle[] = [];
    const movedOriginal = path.join(root, 'moved-original');
    let replaced = '';
    hooks.afterOpen = (file, flags, handle) => {
      const name = destinationName(file, flags, target);
      if (!name) return;
      opened.push(name);
      handles.push(handle);
      if (opened.length !== 2) return;
      const originalWrite = handle.writeFile.bind(handle);
      vi.spyOn(handle, 'writeFile').mockImplementation(async () => {
        await originalWrite(Buffer.from('partial second file'));
        replaced = path.join(target, opened[0]);
        // Keep the original inode alive so the replacement cannot reuse its identity.
        await rename(replaced, movedOriginal);
        await writeFile(replaced, 'external replacement');
        throw new Error('injected replacement failure');
      });
    };

    await expect(publishNewDirectory(staging, target, { platform: 'win32' })).rejects.toThrow(
      'injected replacement failure',
    );

    expect(opened).toHaveLength(2);
    expect(handles.every((handle) => handle.fd === -1)).toBe(true);
    expect(await readFile(replaced, 'utf8')).toBe('external replacement');
    expect(await readFile(movedOriginal)).toEqual(files.get(opened[0]));
    await expect(access(path.join(target, opened[1]))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(access(path.join(target, 'verification.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expectFiles(staging);
  });

  it('缺少完成收据时拒绝发布', async () => {
    const { staging, target } = await setup();
    await rm(path.join(staging, 'verification.json'));
    await expect(publishNewDirectory(staging, target, { platform: 'win32' })).rejects.toThrow(
      'verification.json',
    );
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path.join(staging, 'nested/a.txt'))).toEqual(files.get('nested/a.txt'));
  });

  it('拒绝暂存根目录或内部的符号链接', async (context) => {
    const { root, staging, target } = await setup();
    const link = path.join(root, 'stage-link');
    try {
      await symlink(staging, link, 'dir');
    } catch (error) {
      if (
        process.platform === 'win32' &&
        ['EPERM', 'EACCES', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')
      ) {
        context.skip();
      }
      throw error;
    }
    await expect(publishNewDirectory(link, target, { platform: 'win32' })).rejects.toThrow();
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
    await symlink(
      path.join(staging, 'nested/a.txt'),
      path.join(staging, 'nested/link.txt'),
      'file',
    );
    await expect(publishNewDirectory(staging, target, { platform: 'win32' })).rejects.toThrow();
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
    await expectFiles(staging);
  });

  it.skipIf(process.platform === 'win32')('拒绝暂存中的非普通文件', async () => {
    const { staging, target } = await setup();
    await runFile('mkfifo', [path.join(staging, 'nested/pipe')]);
    await expect(publishNewDirectory(staging, target, { platform: 'win32' })).rejects.toThrow();
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
    await expectFiles(staging);
  });

  it.skipIf(process.platform === 'win32')('POSIX 目录发布仍可用且拒绝已有目标', async () => {
    const { root, staging, target } = await setup();
    const existing = path.join(root, 'existing');
    await mkdir(existing);
    await writeFile(path.join(existing, 'keep.txt'), 'keep');
    await expect(
      publishNewDirectory(staging, existing, {
        platform: process.platform,
        existsMessage: '已存在',
      }),
    ).rejects.toThrow('已存在');
    expect(await readFile(path.join(existing, 'keep.txt'), 'utf8')).toBe('keep');
    await expectFiles(staging);

    await publishNewDirectory(staging, target, { platform: process.platform });
    await expectFiles(target);
    expect(await readdir(path.join(target, 'empty'))).toEqual([]);
    await expect(access(staging)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
