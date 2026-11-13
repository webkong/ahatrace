import { describe, expect, it } from 'vitest';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject, type Source } from '../src/core/project';
import { projectContext } from '../src/core/context';
import { sourceContext } from '../src/core/source-context';

const source = (content: string, extra: Partial<Source> = {}): Source => ({
  id: 'source:late',
  path: 'late.ts',
  language: 'typescript',
  hash: '',
  startLine: 1,
  content,
  ...extra,
});
const ref = (line: number, endLine?: number) => ({ sourceId: 'source:late', line, endLine });

describe('按证据提取源码上下文', () => {
  it('提取文件后部实现、合并相交相邻范围，间隔不伪装为连续源码', () => {
    const s = source(
      Array.from({ length: 250 }, (_, i) => `// line ${i + 1} ${'x'.repeat(30)}`).join('\n'),
    );
    const result = sourceContext(s, [ref(200, 201), ref(199, 200), ref(202), ref(210)], 24000);
    expect(result.selection).toBe('references');
    expect(result.requestedRanges).toEqual([
      { line: 199, endLine: 202 },
      { line: 210, endLine: 210 },
    ]);
    expect(result.snippets.map((s) => [s.line, s.endLine])).toEqual([
      [199, 202],
      [210, 210],
    ]);
    expect(result.excerpt).toContain('line 200');
    expect(result.excerpt).toContain('\n…\n');
    expect(result.excerpt).not.toContain('line 203');
    expect(result.truncated).toBe(false);
    expect(s.content).toContain('line 203');
  });

  it('片段起点和 CRLF 保留真实坐标，endLine 外的快照文本不泄露', () => {
    const result = sourceContext(
      source('中文\r\n目标😀\r\nPRIVATE', {
        startLine: 120,
        endLine: 121,
        hashScope: 'excerpt',
      }),
      [ref(119, 122)],
      24000,
    );
    expect(result.snippets).toEqual([
      {
        line: 120,
        endLine: 121,
        column: 1,
        endColumn: 5,
        text: '中文\r\n目标😀',
        truncated: false,
      },
    ]);
    expect(result.omittedRanges).toEqual([
      { line: 119, endLine: 119, reason: 'outside-snapshot' },
      { line: 122, endLine: 122, reason: 'outside-snapshot' },
    ]);
    expect(result.excerpt).not.toContain('PRIVATE');
    expect(result.truncated).toBe(true);
  });

  it('无精确范围才回退快照开头；缺正文或完全越界明确报告', () => {
    const head = sourceContext(source('abc\ndef\n', { startLine: 41 }), [], 4);
    expect(head.selection).toBe('file-start');
    expect(head.requestedRanges).toEqual([{ line: 41, endLine: 42 }]);
    expect(head.snippets[0]).toMatchObject({ line: 41, endLine: 42, endColumn: 1 });
    expect(head.omittedRanges).toEqual([{ line: 42, endLine: 42, reason: 'budget' }]);
    expect(head.truncated).toBe(true);
    const missing = sourceContext(source(''), [ref(20, 25)], 3000);
    expect(missing.excerpt).toBe('');
    expect(missing.omittedRanges).toEqual([{ line: 20, endLine: 25, reason: 'missing-content' }]);
    const outside = sourceContext(source('PRIVATE'), [ref(20)], 3000);
    expect(outside.excerpt).toBe('');
    expect(outside.selection).toBe('references');
    expect(outside.omittedRanges[0].reason).toBe('outside-snapshot');
  });

  it('长行 UTF-16 裁剪不拆 emoji 和 CRLF，耗尽预算不返回正文', () => {
    const s = source(`${'中'.repeat(2999)}😀`);
    const result = sourceContext(s, [ref(1)], 24000);
    expect(result.excerpt).toHaveLength(2999);
    expect(result.snippets[0]).toMatchObject({ endColumn: 3000, truncated: true });
    expect(result.omittedRanges[0]).toEqual({ line: 1, endLine: 1, reason: 'budget' });
    expect(sourceContext(source('ab\r\ncd'), [], 3).excerpt).toBe('ab');
    expect(sourceContext(source('😀'), [], 1).snippets).toEqual([]);
    const exhausted = sourceContext(s, [ref(1)], 0);
    expect(exhausted.excerpt).toBe('');
    expect(exhausted.omittedRanges[0].reason).toBe('budget');
  });

  it('分隔符计入同一来源预算，空行范围与后续遗漏可区分', () => {
    const result = sourceContext(source('abc\n\nunused\ndefgh'), [ref(1, 2), ref(4)], 9);
    expect(result.excerpt.length).toBeLessThanOrEqual(9);
    expect(result.snippets[1].text).toBe('de');
    expect(result.snippets[1].truncated).toBe(true);
    expect(result.snippets[0]).toMatchObject({ line: 1, endLine: 2, endColumn: 1 });
    expect(result.omittedRanges[0]).toEqual({ line: 4, endLine: 4, reason: 'budget' });
    expect(sourceContext(source('\nabc'), [ref(1)], 3000).snippets[0]).toMatchObject({
      text: '',
      line: 1,
    });
  });

  it('上下文汇集节点、关系、知识点及图解所有层级证据，不默认输出正文', () => {
    const p = validateProject(structuredClone(fixture));
    p.sources = [
      source(Array.from({ length: 250 }, (_, i) => `line ${i + 1} ${'x'.repeat(30)}`).join('\n')),
    ];
    p.nodes = p.nodes.slice(0, 2).map((n, i) => ({
      ...n,
      sourceIds: [],
      sourceRefs: [ref(140 + i)],
      conceptIds: [p.concepts[0].id],
    }));
    p.edges = [
      {
        ...p.edges[0],
        source: p.nodes[0].id,
        target: p.nodes[1].id,
        sourceIds: [],
        sourceRefs: [ref(150)],
      },
    ];
    p.concepts = [{ ...p.concepts[0], prerequisites: [], sourceIds: [], sourceRefs: [ref(160)] }];
    const d = p.diagrams[0];
    p.diagrams = [
      {
        ...d,
        nodeIds: [p.nodes[0].id],
        conceptIds: [],
        sourceIds: [],
        sourceRefs: [ref(170)],
        nodes: d.nodes.map((n) => ({ ...n, projectNodeId: undefined, sourceRefs: [ref(180)] })),
        edges: d.edges.map((e) => ({ ...e, sourceRefs: [ref(190)] })),
        steps: d.steps?.map((s) => ({ ...s, sourceRefs: [ref(200)] })),
      },
    ];
    p.tour = [];
    const validated = validateProject(p);
    const saved = JSON.stringify(validated);
    const opts = { nodeIds: p.nodes.map((n) => n.id) };
    const result = projectContext(validated, { ...opts, includeSource: true });
    const body = result.sources[0];
    if (!('snippets' in body)) throw new Error('Expected source snippets');
    expect(body.snippets.map((s) => s.line)).toEqual([140, 150, 160, 170, 180, 190, 200]);
    expect(body.excerpt).not.toContain('line 1 ');
    expect(projectContext(validated, opts).sources[0]).not.toHaveProperty('snippets');
    expect(projectContext(validated, opts).sources[0]).not.toHaveProperty('excerpt');
    expect(JSON.stringify(validated)).toBe(saved);
  });

  it('精确范围共用全局预算，预算耗尽仍公开后续请求范围', () => {
    const p = validateProject(structuredClone(fixture));
    p.sources = Array.from({ length: 10 }, (_, i) =>
      source(`ignored\n${'实'.repeat(4000)}`, {
        id: `source:${i}`,
        path: `${i}.ts`,
      }),
    );
    p.nodes = [
      {
        ...p.nodes[0],
        sourceIds: [],
        conceptIds: [],
        sourceRefs: p.sources.map((s) => ({ sourceId: s.id, line: 2 })),
      },
    ];
    p.edges = [];
    p.diagrams = [];
    p.concepts = [];
    p.tour = [];
    const result = projectContext(validateProject(p), { includeSource: true });
    const bodies = result.sources.flatMap((s) => ('snippets' in s ? [s] : []));
    expect(bodies.reduce((sum, s) => sum + s.excerpt.length, 0)).toBe(24000);
    expect(bodies.every((s) => s.excerpt.length <= 3000)).toBe(true);
    expect(bodies.slice(0, 8).every((s) => s.snippets[0].line === 2)).toBe(true);
    expect(bodies.slice(8).every((s) => s.excerpt === '' && s.snippets.length === 0)).toBe(true);
    expect(bodies.every((s) => s.omittedRanges[0].reason === 'budget')).toBe(true);
    expect(bodies[9].requestedRanges).toEqual([{ line: 2, endLine: 2 }]);
  });
});
