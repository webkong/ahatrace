import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { compareSourceText, type SourceDifference } from '../src/core/source-diff';
import { verifySources } from '../src/node/evidence';
import { sourceImpact } from '../src/core/source-impact';
import { validateProject, type Source } from '../src/core/project';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
function compared(result: SourceDifference) {
  expect(result.status).toBe('compared');
  if (result.status !== 'compared') throw new Error('expected compared result');
  return result;
}
function patch(before: string, result: ReturnType<typeof compared>, startLine = 1) {
  expect(result.truncated).toBe(false);
  const restored = lines(before);
  for (const hunk of [...result.hunks].reverse())
    restored.splice(
      hunk.before.startLine - startLine,
      hunk.before.lineCount,
      ...lines(hunk.after.text),
    );
  return restored.join('');
}
function material(content = 'head\nold\ntail\n') {
  const source: Source = {
    id: 's',
    path: 'a.ts',
    content,
    hash: hash(content),
    language: 'ts',
    startLine: 1,
    hashScope: 'file',
  };
  return validateProject({
    schemaVersion: 1,
    id: 'diff-test',
    title: '源码差异',
    description: '复核上下文',
    revision: 'test',
    createdAt: '2026-11-11T00:00:00Z',
    sourceKind: 'authored',
    sources: [source],
    nodes: [
      { id: 'a', label: 'a', kind: 'file', layer: 'test', summary: '读取来源', sourceIds: ['s'] },
    ],
    edges: [],
    concepts: [],
    tour: [],
    diagrams: [],
    warnings: [],
  });
}
async function tempTest(work: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-diff-'));
  try {
    await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('有界文本行差异', () => {
  it.each([
    ['', 'first\n'],
    ['last\n', ''],
    ['a\nb\nc\nd\ne\n', 'insert\na\nB\nc\ne\nappend\n'],
    ['same\nx\nsame\ny\nsame\n', 'same\ny\nsame\nx\nsame\n'],
    ['中文😀\r\nlast', '中文😀\nlast\n'],
  ])('增删替换、重复行及换行变化可重建目标：%j', (before, after) => {
    const result = compared(compareSourceText(before, after));
    expect(result.precision).toBe('line');
    expect(patch(before, result)).toBe(after);
    expect(result.beforeLines).toBe(lines(before).length);
    expect(result.afterLines).toBe(lines(after).length);
    expect(result.addedLines - result.removedLines).toBe(
      lines(after).length - lines(before).length,
    );
  });

  it('多处分离修改保留两个独立范围及新旧真实行号，插入使用零行锚点', () => {
    const result = compared(
      compareSourceText('a\nb\nc\nd\n', 'a\nB\nc\nnew\nd\n', { startLine: 101, scope: 'excerpt' }),
    );
    expect(result.scope).toBe('excerpt');
    expect(result.hunks).toHaveLength(2);
    expect(result.hunks[0]).toMatchObject({
      before: { startLine: 102, lineCount: 1, text: 'b\n' },
      after: { startLine: 102, lineCount: 1, text: 'B\n' },
    });
    expect(result.hunks[1]).toMatchObject({
      before: { startLine: 104, lineCount: 0 },
      after: { startLine: 104, lineCount: 1, text: 'new\n' },
    });
    expect(patch('a\nb\nc\nd\n', result, 101)).toBe('a\nB\nc\nnew\nd\n');
  });

  it('对重复行的多组组合保持确定性且能从完整差异重建', () => {
    const inputs = ['', 'a\n', 'b\n', 'a\na\n', 'b\na\nb\n', 'a\nb\na\n', 'a\nb'];
    for (const before of inputs)
      for (const after of inputs) {
        const result = compareSourceText(before, after);
        expect(compareSourceText(before, after)).toEqual(result);
        if (result.status === 'compared') expect(patch(before, result)).toBe(after);
        else expect(before).toBe(after);
      }
  });

  it('对齐预算不足时公开整体替换精度，不声称最小增删行数', () => {
    const before = 'prefix\n' + 'old\n'.repeat(1100) + 'suffix\n';
    const after = 'prefix\n' + 'new\n'.repeat(1100) + 'suffix\n';
    const result = compared(compareSourceText(before, after));
    expect(result.precision).toBe('coarse');
    expect(result.reason).toContain('预算');
    expect(result.hunks[0].before.startLine).toBe(2);
    expect(result.removedLines).toBe(1100);
    expect(result.hunks[0].after.startLine).toBe(2);
  });

  it('行块和正文分别裁剪，计数仍覆盖全部差异，零预算保留位置', () => {
    const before = Array.from({ length: 60 }, (_, i) => `old-${i}\nkeep-${i}\n`).join('');
    const after = before.replaceAll('old-', 'new-');
    const result = compared(compareSourceText(before, after, { textBudget: 9 }));
    expect(result.totalHunks).toBe(60);
    expect(result.hunks).toHaveLength(20);
    expect(result.omittedHunks).toBe(40);
    expect(result.removedLines).toBe(60);
    expect(result.addedLines).toBe(60);
    expect(result.truncated).toBe(true);
    expect(
      result.hunks.reduce((sum, h) => sum + h.before.text.length + h.after.text.length, 0),
    ).toBeLessThanOrEqual(9);
    const zero = compared(compareSourceText('😀 old\n', '😀 new\n', { textBudget: 0 }));
    expect(zero.hunks[0]).toMatchObject({
      before: { lineCount: 1, text: '', truncated: true },
      after: { lineCount: 1, text: '', truncated: true },
    });
    const emoji = compared(compareSourceText('😀 old\n', '😀 new\n', { textBudget: 3 }));
    for (const span of [emoji.hunks[0].before, emoji.hunks[0].after])
      expect(span.text).not.toMatch(/[\uD800-\uDFFF]/u);
  });

  it('输入规模超限明确不可比较，无变化和非法选项分别处理', () => {
    expect(compareSourceText('same\n', 'same\n')).toEqual({ status: 'unchanged' });
    expect(compareSourceText('a', 'b'.repeat(160001))).toMatchObject({ status: 'unavailable' });
    for (const textBudget of [-1, 3001, NaN, 0.5])
      expect(() => compareSourceText('a', 'b', { textBudget })).toThrow('预算');
    expect(() => compareSourceText('a', 'b', { startLine: 0 })).toThrow('起始行');
  });
});

describe('来源核验按需附带差异', () => {
  it('默认核验/impact 无正文；显式比较复用来源状态且不改变材料或复核范围', async () =>
    tempTest(async (dir) => {
      const p = material();
      const before = structuredClone(p);
      await writeFile(path.join(dir, 'a.ts'), 'head\nnew\ntail\n');
      const plain = await verifySources(p, dir);
      expect(plain[0].diff).toBeUndefined();
      const checked = await verifySources(p, dir, { includeDiff: true });
      const diff = compared(checked[0].diff!);
      expect(diff.hunks[0]).toMatchObject({
        before: { startLine: 2, text: 'old\n' },
        after: { startLine: 2, text: 'new\n' },
      });
      const defaultReport = sourceImpact(p, checked);
      expect(defaultReport.sources.every((s) => !('diff' in s))).toBe(true);
      const report = sourceImpact(p, checked, { includeDiff: true });
      expect(report.items).toEqual(defaultReport.items);
      expect(report.summary).toEqual(defaultReport.summary);
      expect(report.sources[0].diff?.status).toBe('compared');
      expect(p).toEqual(before);
      expect(await readFile(path.join(dir, 'a.ts'), 'utf8')).toBe('head\nnew\ntail\n');
    }));

  it('片段只比较原行号窗口，范围外改动不误报，缩短文件保留删除范围', async () =>
    tempTest(async (dir) => {
      const p = material('b\nc\nd\n');
      Object.assign(p.sources[0], { hashScope: 'excerpt', startLine: 2, endLine: 4 });
      const file = path.join(dir, 'a.ts');
      await writeFile(file, 'header\nb\nc\nd\nextra\n');
      expect((await verifySources(p, dir, { includeDiff: true }))[0]).toMatchObject({
        status: 'current',
        diff: { status: 'unchanged' },
      });
      await writeFile(file, 'header\nb\nC\nd\nextra\n');
      let check = (await verifySources(p, dir, { includeDiff: true }))[0];
      expect(compared(check.diff!).hunks[0]).toMatchObject({
        before: { startLine: 3, text: 'c\n' },
        after: { startLine: 3, text: 'C\n' },
      });
      await writeFile(file, 'header\nb\n');
      check = (await verifySources(p, dir, { includeDiff: true }))[0];
      expect(check.status).toBe('stale');
      expect(compared(check.diff!).hunks[0]).toMatchObject({
        before: { startLine: 3, lineCount: 2 },
        after: { startLine: 3, lineCount: 0 },
      });
    }));

  it('片段前插入不会自动重定位；旧片段可省略末尾 LF', async () =>
    tempTest(async (dir) => {
      const p = material('b\nc');
      Object.assign(p.sources[0], { hashScope: 'excerpt', startLine: 2, endLine: 3 });
      await writeFile(path.join(dir, 'a.ts'), 'a\nb\nc\n');
      expect((await verifySources(p, dir, { includeDiff: true }))[0].status).toBe('current');
      await writeFile(path.join(dir, 'a.ts'), 'insert\na\nb\nc\n');
      const check = (await verifySources(p, dir, { includeDiff: true }))[0];
      expect(check.status).toBe('stale');
      expect(compared(check.diff!).scope).toBe('excerpt');
      expect(
        compared(check.diff!)
          .hunks.flatMap((h) => h.after.text)
          .join(''),
      ).toContain('a');
    }));

  it('不一致的片段行数及已消失的比较窗口不伪造新行号', async () =>
    tempTest(async (dir) => {
      const p = material('b\nc\n');
      Object.assign(p.sources[0], { hashScope: 'excerpt', startLine: 2, endLine: 2 });
      await writeFile(path.join(dir, 'a.ts'), 'a\nB\nc\n');
      expect((await verifySources(p, dir, { includeDiff: true }))[0].diff).toMatchObject({
        status: 'unavailable',
        reason: expect.stringContaining('行数'),
      });
      Object.assign(p.sources[0], { startLine: 100, endLine: 101 });
      expect((await verifySources(p, dir, { includeDiff: true }))[0].diff).toMatchObject({
        status: 'unavailable',
        reason: expect.stringContaining('起点'),
      });
    }));

  it('正文移除、hash 缺失和基线篡改分别不可比较；真实空文件基线可以比较', async () =>
    tempTest(async (dir) => {
      const p = material('baseline\n');
      await writeFile(path.join(dir, 'a.ts'), 'new\n');
      p.sources[0].content = '';
      expect((await verifySources(p, dir, { includeDiff: true }))[0].diff).toMatchObject({
        status: 'unavailable',
        reason: expect.stringContaining('移除'),
      });
      p.sources[0].content = 'tampered\n';
      expect((await verifySources(p, dir, { includeDiff: true }))[0].diff).toMatchObject({
        status: 'unavailable',
        reason: expect.stringContaining('不一致'),
      });
      p.sources[0].hash = '';
      expect((await verifySources(p, dir, { includeDiff: true }))[0]).toMatchObject({
        status: 'unverified',
        diff: { status: 'unavailable', reason: expect.stringContaining('SHA256') },
      });
      Object.assign(p.sources[0], { content: '', hash: hash('') });
      const diff = compared((await verifySources(p, dir, { includeDiff: true }))[0].diff!);
      expect(diff.hunks[0]).toMatchObject({
        before: { lineCount: 0 },
        after: { lineCount: 1, text: 'new\n' },
      });
    }));

  it('缺失、外部来源、越界链接及超限文件不返回目标正文', async () =>
    tempTest(async (dir) => {
      const p = material();
      const missing = (await verifySources(p, dir, { includeDiff: true }))[0];
      expect(missing.diff).toMatchObject({ status: 'unavailable' });
      p.sources[0].originalPath = '/external/a.ts';
      expect((await verifySources(p, dir, { includeDiff: true }))[0]).toMatchObject({
        status: 'unverified',
        diff: { status: 'unavailable' },
      });
      delete p.sources[0].originalPath;
      await symlink(path.resolve('examples/cache-service/main.ts'), path.join(dir, 'a.ts'));
      expect((await verifySources(p, dir, { includeDiff: true }))[0].diff).toMatchObject({
        status: 'unavailable',
        reason: expect.stringContaining('边界'),
      });
      await rm(path.join(dir, 'a.ts'));
      await writeFile(path.join(dir, 'a.ts'), 'a'.repeat(8 * 1024 * 1024 + 1));
      expect((await verifySources(p, dir, { includeDiff: true }))[0].diff).toMatchObject({
        status: 'unavailable',
        reason: expect.stringContaining('8 MiB'),
      });
    }));

  it('同次核验全局正文不超过 24000 字符，预算耗尽仍保留所有来源与差异计数', async () =>
    tempTest(async (dir) => {
      const p = material('a'.repeat(1600) + '\n');
      p.sources = Array.from({ length: 10 }, (_, i) => ({
        ...p.sources[0],
        id: `s${i}`,
        path: `${i}.ts`,
      }));
      p.nodes[0].sourceIds = p.sources.map((s) => s.id);
      for (const s of p.sources) await writeFile(path.join(dir, s.path), 'b'.repeat(1600) + '\n');
      const checks = await verifySources(validateProject(p), dir, { includeDiff: true });
      const diffs = checks.map((c) => compared(c.diff!));
      expect(
        diffs.reduce(
          (sum, d) =>
            sum + d.hunks.reduce((n, h) => n + h.before.text.length + h.after.text.length, 0),
          0,
        ),
      ).toBe(24000);
      expect(diffs.at(-1)).toMatchObject({
        totalHunks: 1,
        addedLines: 1,
        removedLines: 1,
        truncated: true,
      });
      expect(diffs.at(-1)!.hunks[0].before.text).toBe('');
      expect(sourceImpact(p, checks, { includeDiff: true }).items[0].triggerSourceIds).toHaveLength(
        10,
      );
    }));
});
