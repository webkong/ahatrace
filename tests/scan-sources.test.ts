import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scanRepository } from '../src/node/scanner';
import { verifySources } from '../src/node/evidence';
import { validateProject } from '../src/core/project';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function folder() {
  const root = await mkdtemp(path.join(tmpdir(), 'ahatrace-scope-'));
  dirs.push(root);
  return root;
}
async function put(root: string, file: string, text: string) {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), text);
}

describe('统一根目录内的选定来源扫描', () => {
  it('跨模块组合文件和目录，保留真实相对导入与候选调用，不遍历无关目录', async () => {
    const root = await folder();
    await put(
      root,
      'web/main.ts',
      "import { work } from '../server/api'; export function main() { return work(); }",
    );
    await put(root, 'server/api.ts', 'export function work() { return 1; }');
    await put(root, 'other/unrelated.ts', 'throw new Error("must not execute");');
    const project = await scanRepository(root, { sources: ['web/main.ts', 'server'], maxFiles: 2 });
    expect(project.sources.map((s) => s.path)).toEqual(['web/main.ts', 'server/api.ts']);
    expect(project.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'file:web/main.ts',
          target: 'file:server/api.ts',
          kind: 'imports',
        }),
        expect.objectContaining({
          source: 'symbol:web/main.ts:main',
          target: 'symbol:server/api.ts:work',
          kind: 'calls',
          evidence: 'inferred',
        }),
      ]),
    );
    expect((await verifySources(project, root)).every((c) => c.status === 'current')).toBe(true);
    const onlyEntry = await scanRepository(root, { sources: ['web/main.ts'] });
    expect(onlyEntry.sources).toHaveLength(1);
    expect(onlyEntry.edges.some((e) => e.kind === 'imports')).toBe(false);
  });

  it('重复文件去重，整文件优先于片段与目录的重复选择', async () => {
    const root = await folder();
    await put(root, 'src/a.ts', 'export function a() {}\n// line 2\n');
    const project = await scanRepository(root, {
      sources: ['src/a.ts:2-2', './src/a.ts', 'src'],
      maxFiles: 1,
    });
    expect(project.sources).toHaveLength(1);
    expect(project.sources[0]).toMatchObject({ path: 'src/a.ts', hashScope: 'file', startLine: 1 });
    expect(project.nodes.filter((n) => n.id === 'file:src/a.ts')).toHaveLength(1);
    expect(project.nodes.some((n) => n.id === 'symbol:src/a.ts:a')).toBe(true);
  });

  it('合并相交或相邻范围，同文件多个片段共用文件节点且不提取虚假的符号/调用', async () => {
    const root = await folder();
    await put(
      root,
      'module.ts',
      'export function a() { b(); }\n2\n3\n4\n5\nexport function b() {}\n7\n',
    );
    const project = await scanRepository(root, {
      sources: ['module.ts:3-4', 'module.ts:1-2', 'module.ts:2-3', 'module.ts:6-6'],
      maxFiles: 1,
    });
    expect(project.sources.map((s) => [s.startLine, s.endLine])).toEqual([
      [1, 4],
      [6, 6],
    ]);
    expect(project.nodes).toHaveLength(1);
    expect(project.nodes[0].sourceIds).toEqual(project.sources.map((s) => s.id));
    expect(project.nodes[0].sourceRefs).toEqual(
      project.sources.map((s) => ({ sourceId: s.id, line: s.startLine, endLine: s.endLine })),
    );
    expect(project.edges).toHaveLength(0);
    expect(project.warnings.join('\n')).toContain('2 份来源快照');
    expect(project.warnings.join('\n')).toContain('不对不完整语法');
    const stripped = validateProject({
      ...project,
      sources: project.sources.map((s) => ({ ...s, content: '' })),
    });
    expect((await verifySources(stripped, root)).map((c) => c.status)).toEqual([
      'current',
      'current',
    ]);
  });

  it('大文件片段保留真实行号、CRLF 和尾换行；去正文后仍可核验并只检测所选范围变化', async () => {
    const root = await folder();
    const lines = Array.from({ length: 1600 }, (_, i) => `line-${i + 1} ${'中'.repeat(20)}`);
    const original = lines.join('\r\n');
    await put(root, 'large.ts', original);
    const project = await scanRepository(root, {
      sources: ['large.ts:600-601', 'large.ts:1600-1600'],
    });
    const expected = lines.slice(599, 601).join('\r\n') + '\r\n';
    expect(project.sources[0]).toMatchObject({
      startLine: 600,
      endLine: 601,
      hashScope: 'excerpt',
      content: expected,
      hash: createHash('sha256').update(expected).digest('hex'),
    });
    expect(project.sources[1].content).toBe(lines.at(-1));
    project.sources.forEach((s) => {
      s.content = '';
    });
    expect((await verifySources(project, root)).every((c) => c.status === 'current')).toBe(true);
    lines[1] = 'outside the selected ranges';
    await put(root, 'large.ts', lines.join('\r\n'));
    expect((await verifySources(project, root)).every((c) => c.status === 'current')).toBe(true);
    lines[599] = 'changed inside range';
    await put(root, 'large.ts', lines.join('\r\n'));
    const checks = await verifySources(project, root);
    expect(checks.map((c) => c.status)).toEqual(['stale', 'current']);
    expect(checks[0].affected).toContain('node:file:large.ts');
  });

  it('默认忽略隐藏项、配置和依赖；显式选择文本仍可读取，目录遍历不扩展支持的类型', async () => {
    const root = await folder();
    await put(root, 'entry.ts', '// entry');
    await put(root, '.env', 'KEY=local');
    await put(root, 'deploy/server.conf', 'listen 8080;');
    await put(root, 'node_modules/pkg/index.ts', 'export function external() {}');
    expect((await scanRepository(root)).sources.map((s) => s.path)).toEqual(['entry.ts']);
    const project = await scanRepository(root, {
      sources: ['.env', 'deploy/server.conf', 'node_modules/pkg/index.ts'],
    });
    expect(project.sources).toHaveLength(3);
    expect(project.sources[0].language).toBe('text');
    expect(project.sources[1].content).toBe('listen 8080;');
    await expect(scanRepository(root, { sources: ['deploy'] })).rejects.toThrow('所选目录没有支持');
  });

  it.each([
    '',
    '/etc/passwd',
    '../file.ts',
    'a/../../file.ts',
    'C:\\file.ts',
    'file.ts:1',
    'file.ts:0-1',
    'file.ts:3-2',
    'file.ts:1-9007199254740992',
    'file.ts:1-x',
  ])('拒绝无效或越界选择 %j', async (source) => {
    const root = await folder();
    await put(root, 'file.ts', '// text\n');
    await expect(scanRepository(root, { sources: ['file.ts', source] })).rejects.toThrow(
      '--source',
    );
  });

  it('显式来源不存在、经过文件/目录软链接或给目录行范围均失败', async () => {
    const root = await folder();
    const outside = await folder();
    await put(outside, 'file.ts', '// outside');
    await put(root, 'src/file.ts', '// inside');
    await symlink(path.join(outside, 'file.ts'), path.join(root, 'link.ts'));
    await symlink(
      outside,
      path.join(root, 'outside'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    await symlink(
      path.join(root, 'src'),
      path.join(root, 'inside'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    for (const source of ['link.ts', 'outside/file.ts', 'inside/file.ts'])
      await expect(scanRepository(root, { sources: [source] })).rejects.toThrow('软链接');
    await expect(scanRepository(root, { sources: ['missing.ts'] })).rejects.toThrow('无法选择');
    await expect(scanRepository(root, { sources: ['src:1-1'] })).rejects.toThrow(
      '目录不能指定行范围',
    );
    await expect(scanRepository(root, { sources: [] })).rejects.toThrow('至少选择');
  });

  it('拒绝虚构尾部空行、空文件片段，显式大文件与二进制不能被静默跳过', async () => {
    const root = await folder();
    await put(root, 'a.ts', '// only line\n');
    await put(root, 'empty.ts', '');
    await put(root, 'large.ts', 'x'.repeat(80001));
    await put(root, 'binary.ts', '\0binary');
    for (const source of ['a.ts:2-2', 'empty.ts:1-1'])
      await expect(scanRepository(root, { sources: [source] })).rejects.toThrow('超出实际');
    await expect(scanRepository(root, { sources: ['a.ts', 'large.ts'] })).rejects.toThrow('80000');
    await expect(scanRepository(root, { sources: ['a.ts', 'binary.ts:1-1'] })).rejects.toThrow(
      '二进制',
    );
  });

  it('片段预算按合并后的实际字节计费，原文件与单来源的硬上限仍有效', async () => {
    const root = await folder();
    await put(root, 'text.md', '中文\nnext\n');
    const options = { sources: ['text.md:1-1', 'text.md:1-1'] };
    expect((await scanRepository(root, { ...options, maxBytes: 7 })).sources).toHaveLength(1);
    await expect(scanRepository(root, { ...options, maxBytes: 6 })).rejects.toThrow('--max-bytes');
    await put(root, 'large.ts', 'x'.repeat(80001));
    await expect(scanRepository(root, { sources: ['large.ts:1-1'], maxBytes: 0 })).rejects.toThrow(
      '来源上限 80000',
    );
    await put(root, 'huge.ts', '\n'.repeat(8 * 1024 * 1024 + 1));
    await expect(scanRepository(root, { sources: ['huge.ts:1-1'], maxBytes: 0 })).rejects.toThrow(
      '读取上限 8 MiB',
    );
  });

  it('合并后每文件至多 30 个来源，取消候选预算仍受总来源契约限制', async () => {
    const root = await folder();
    await put(root, 'parts.md', 'line\n'.repeat(63));
    const parts = Array.from({ length: 31 }, (_, i) => `parts.md:${i * 2 + 1}-${i * 2 + 1}`);
    await expect(scanRepository(root, { sources: parts })).rejects.toThrow('30 个片段');
    expect((await scanRepository(root, { sources: parts.slice(0, 30) })).sources).toHaveLength(30);
    const selections: string[] = [];
    for (let i = 0; i < 17; i++) {
      await put(root, `${i}.md`, 'line\n'.repeat(60));
      for (let j = 0; j < 30; j++) selections.push(`${i}.md:${j * 2 + 1}-${j * 2 + 1}`);
    }
    await expect(
      scanRepository(root, { sources: selections, maxFiles: 0, maxBytes: 0 }),
    ).rejects.toThrow('契约上限 500');
  });

  it('诊断数量过多时压缩明细，但保留实际文件与快照的覆盖统计', async () => {
    const root = await folder();
    await Promise.all(Array.from({ length: 500 }, (_, i) => put(root, `${i}.py`, '# static text')));
    const project = await scanRepository(root, { maxFiles: 0 });
    expect(project.sources).toHaveLength(500);
    expect(project.warnings.length).toBeLessThanOrEqual(500);
    expect(project.warnings.some((w) => w.includes('条扫描诊断未逐条列出'))).toBe(true);
    expect(
      project.warnings.some((w) =>
        w.includes('500 个候选文件，读取 500 个，跳过 0 个，500 份来源快照'),
      ),
    ).toBe(true);
  });
});
