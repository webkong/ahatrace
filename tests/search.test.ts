import { describe, expect, it } from 'vitest';
import { validateProject, type GraphNode, type Source } from '../src/core/project';
import { searchProject } from '../src/core/search';
import { projectContext } from '../src/core/context';
import { buildReadingPlan } from '../src/core/reading-plan';

function source(id: string, content = '', startLine = 1): Source {
  return {
    id,
    path: `${id.replaceAll(':', '-')}/module.ts`,
    content,
    language: 'ts',
    hash: '',
    startLine,
  };
}
function node(id: string, label: string, sourceIds: string[] = []): GraphNode {
  return {
    id,
    label,
    summary: '职责说明',
    kind: 'function',
    layer: '业务',
    sourceIds,
    conceptIds: [],
  };
}
function project(nodes: GraphNode[], sources: Source[] = []) {
  return validateProject({
    schemaVersion: 1,
    id: 'retrieval',
    title: '词面检索样例',
    description: '静态范围和消歧验证',
    revision: 'test',
    createdAt: '2026-11-11T00:00:00Z',
    sourceKind: 'authored',
    nodes,
    sources,
    edges: [],
    concepts: [],
    tour: [],
  });
}
const snippets = (result: ReturnType<typeof searchProject>) =>
  result.matches.flatMap((m) => m.sources.flatMap((s) => ('snippets' in s ? s.snippets : [])));

describe('本地词面检索与符号消歧', () => {
  it('精确名称优先于名称子串和职责文本，公开匹配理由，不由重复出现次数放大得分', () => {
    const p = project([
      { ...node('description', 'other'), summary: 'cache '.repeat(100) },
      node('partial', 'cacheLoader'),
      node('exact', 'cache'),
    ]);
    const result = searchProject(p, { query: 'CACHE' });
    expect(result.matches.map((m) => m.nodeId)).toEqual(['exact', 'partial', 'description']);
    expect(result.matches[0].signals).toEqual([{ term: 'cache', field: 'label', match: 'exact' }]);
    expect(result.matches[2].signals[0].field).toBe('summary');
    expect(result.bodySearch.enabled).toBe(false);
  });

  it('标识、来源路径、标签和中文职责均可组合查询，全部字面词必须匹配', () => {
    const p = project(
      [
        {
          ...node('symbol:service:load', 'load', ['server']),
          tags: ['缓存'],
          originalId: 'upstream-234',
          languageNotes: '异步任务',
          summary: '同 Key 共享',
        },
      ],
      [source('server')],
    );
    for (const [query, field] of [
      ['symbol:service:load', 'id'],
      ['server/module.ts', 'path'],
      ['upstream-234', 'originalId'],
      ['缓存', 'tag'],
      ['异步任务', 'languageNotes'],
    ])
      expect(searchProject(p, { query }).matches[0].signals[0].field).toBe(field);
    const combined = searchProject(p, { query: '缓存 server/ 共享' });
    expect(combined.matches).toHaveLength(1);
    expect(combined.terms).toHaveLength(3);
    expect(() => searchProject(p, { query: '缓存 unrelated' })).toThrow('未匹配');
  });

  it('同名候选即使被 limit 裁剪也全部报告；明确 ID 可以继续上下文与阅读计划', () => {
    const p = project(
      [node('symbol:b:load', 'load', ['b']), node('symbol:a:load', 'load', ['a'])],
      [source('a'), source('b')],
    );
    const result = searchProject(p, { query: 'load', limit: 1 });
    expect(result.totalMatches).toBe(2);
    expect(result.truncated).toBe(true);
    expect(result.ambiguities).toEqual([
      {
        label: 'load',
        nodeIds: ['symbol:a:load', 'symbol:b:load'],
        returnedNodeIds: ['symbol:a:load'],
      },
    ]);
    expect(result.diagnostics.join(' ')).toContain('同名');
    const selected = searchProject(p, { query: 'load b/module.ts' });
    expect(selected.matches.map((m) => m.nodeId)).toEqual(['symbol:b:load']);
    expect(projectContext(p, { nodeIds: [selected.matches[0].nodeId] }).nodes[0].sourceIds).toEqual(
      ['b'],
    );
    expect(
      buildReadingPlan(p, { nodeIds: [selected.matches[0].nodeId] }).scope.anchorNodeIds,
    ).toEqual(['symbol:b:load']);
  });

  it('默认不检索/返回正文；显式开启后，片段保留真实行号、列和 CRLF', () => {
    const p = project(
      [node('handler', 'handler', ['excerpt'])],
      [
        {
          ...source('excerpt', '// header\r\n  focus-period.updated\r\n// end\r\n', 140),
          endLine: 142,
          hashScope: 'excerpt',
        },
      ],
    );
    expect(() => searchProject(p, { query: 'focus-period.updated' })).toThrow('未匹配');
    const metadata = searchProject(p, { query: 'handler' });
    expect(JSON.stringify(metadata)).not.toContain('focus-period.updated');
    expect(metadata.bodySearch.inspectedSources).toBe(0);
    const result = searchProject(p, { query: 'focus-period.updated', includeSource: true });
    expect(result.matches[0].signals[0].field).toBe('body');
    expect(snippets(result)[0]).toMatchObject({
      line: 141,
      endLine: 141,
      column: 1,
      hitColumn: 3,
      text: '  focus-period.updated\r',
    });
    expect(snippets(result)[0].endColumn).toBe(snippets(result)[0].text.length + 1);
  });

  it('正文命中遵守节点精确范围，不把同文件其他函数的实现归给当前符号', () => {
    const text = [
      'first function',
      'alpha branch',
      'close',
      'second function',
      'beta branch',
      'close',
    ].join('\n');
    const p = project(
      [
        { ...node('first', 'first', ['s']), sourceRefs: [{ sourceId: 's', line: 1, endLine: 3 }] },
        {
          ...node('second', 'second', ['s']),
          sourceRefs: [{ sourceId: 's', line: 4, endLine: 6 }],
        },
        node('file', 'module.ts', ['s']),
      ],
      [source('s', text)],
    );
    expect(
      searchProject(p, { query: 'beta', includeSource: true })
        .matches.map((m) => m.nodeId)
        .sort(),
    ).toEqual(['file', 'second']);
    expect(
      searchProject(p, { query: 'first beta', includeSource: true }).matches.map((m) => m.nodeId),
    ).toEqual(['file']);
    p.nodes[0].sourceRefs!.push({ sourceId: 's', line: 5, endLine: 5 });
    expect(
      searchProject(p, { query: 'first beta', includeSource: true }).matches.map((m) => m.nodeId),
    ).toEqual(['first', 'file']);
  });

  it('正文词按字面值匹配，正则字符和脚本只作为数据，未引用来源不被检索', () => {
    const p = project(
      [node('entry', 'entry', ['s'])],
      [source('s', 'x .* [value] $(throw)\n'), source('unused', 'only-unused')],
    );
    const result = searchProject(p, { query: '.* [value] $(throw)', includeSource: true });
    expect(result.matches[0].nodeId).toBe('entry');
    expect(snippets(result).every((s) => s.line === 1)).toBe(true);
    expect(() => searchProject(p, { query: 'only-unused', includeSource: true })).toThrow('未匹配');
  });

  it('大小写转换会改变长度的 Unicode 字面词仍可命中原文，列号不经过归一化偏移', () => {
    const p = project([node('entry', 'entry', ['s'])], [source('s', '😀 İşlem tamam\n')]);
    const result = searchProject(p, { query: 'İşlem', includeSource: true });
    expect(snippets(result)[0]).toMatchObject({ line: 1, hitColumn: 4, text: '😀 İşlem tamam' });
  });

  it('命中长行靠近末尾时保留命中窗口，列号可准确还原原文，避免拆开 emoji', () => {
    const text = '😀'.repeat(2100) + 'needle' + 'x'.repeat(1500);
    const p = project([node('entry', 'entry', ['s'])], [source('s', text)]);
    const result = searchProject(p, { query: 'needle', includeSource: true });
    const window = snippets(result)[0];
    expect(window.text).toContain('needle');
    expect(window.text).toBe(text.slice(window.column - 1, window.endColumn - 1));
    expect(window.hitColumn).toBe(4201);
    expect(/[\uDC00-\uDFFF]/.test(window.text[0])).toBe(false);
    expect(/[\uD800-\uDBFF]/.test(window.text.at(-1)!)).toBe(false);
    expect(window.truncated).toBe(true);
    expect(result.sourceTextTruncated).toBe(true);
  });

  it('正文按来源和全局限制字符，省略明确报告，小余额不能产生未包含命中的窗口', () => {
    const p = project(
      Array.from({ length: 20 }, (_, i) => node(`entry:${i}`, 'entry', ['s'])),
      [source('s', 'x'.repeat(400) + 'needle' + 'x'.repeat(87))],
    );
    const result = searchProject(p, { query: 'needle', includeSource: true, limit: 50 });
    expect(result.totalMatches).toBe(20);
    expect(result.sourceTextChars).toBeLessThanOrEqual(3000);
    expect(snippets(result).every((s) => s.text.includes('needle'))).toBe(true);
    expect(
      result.matches.some((m) =>
        m.sources.some((s) => 'snippetsOmitted' in s && s.snippetsOmitted),
      ),
    ).toBe(true);
    const many = project(
      Array.from({ length: 50 }, (_, i) => node(`entry:${i}`, 'entry', [`s:${i}`])),
      Array.from({ length: 50 }, (_, i) => source(`s:${i}`, 'needle' + 'x'.repeat(1000))),
    );
    const total = searchProject(many, { query: 'needle', includeSource: true, limit: 50 });
    expect(total.sourceTextChars).toBe(24000);
    expect(snippets(total).reduce((sum, s) => sum + s.text.length, 0)).toBe(24000);
    expect(total.sourceTextTruncated).toBe(true);
  });

  it('缺少正文时公开覆盖缺口；来源正文不在声明 endLine 之外产生匹配', () => {
    const p = project(
      [node('entry', 'entry', ['s']), node('empty', 'entry', ['empty'])],
      [
        { ...source('s', 'visible\nhidden\n', 30), endLine: 30, hashScope: 'excerpt' },
        source('empty'),
      ],
    );
    const result = searchProject(p, { query: 'entry', includeSource: true });
    expect(result.bodySearch.sourcesWithoutContent).toEqual(['empty']);
    expect(result.diagnostics.join(' ')).toContain('没有正文');
    expect(() => searchProject(p, { query: 'hidden', includeSource: true })).toThrow('未匹配');
  });

  it('结果与输入顺序无关且不修改快照，重复词去重，不返回无关节点', () => {
    const p = project([node('b', 'load'), node('a', 'load')]);
    const before = structuredClone(p);
    const first = searchProject(p, { query: 'load LOAD' });
    expect(first.terms).toEqual(['load']);
    expect(p).toEqual(before);
    p.nodes.reverse();
    expect(searchProject(p, { query: 'load LOAD' })).toEqual(first);
  });

  it('空查询、过长查询、过多词、非法预算和无匹配明确拒绝', () => {
    const p = project([node('entry', 'entry')]);
    for (const query of [
      '',
      ' ',
      'x'.repeat(301),
      Array.from({ length: 13 }, (_, i) => `word${i}`).join(' '),
      'unmatched',
    ])
      expect(() => searchProject(p, { query })).toThrow();
    for (const limit of [0, 51, 1.5, Number.NaN, Infinity])
      expect(() => searchProject(p, { query: 'entry', limit })).toThrow('1–50');
    expect(() => searchProject(project([]), { query: 'entry' })).toThrow('未匹配');
  });
});
