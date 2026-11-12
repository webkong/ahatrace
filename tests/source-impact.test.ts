import { describe, expect, it } from 'vitest';
import { sourceImpact } from '../src/core/source-impact';
import { indexSourceUsage, type SourceCheck } from '../src/core/evidence';
import { validateProject, type Project, type GraphNode, type Concept } from '../src/core/project';
import fixture from '../examples/cache-project.ahatrace.json';

function node(id: string, sourceIds: string[] = ['current']): GraphNode {
  return {
    id,
    label: id,
    kind: 'function',
    layer: '业务',
    summary: '测试职责',
    sourceIds,
    conceptIds: [],
  };
}
function concept(id: string, prerequisites: string[] = []): Concept {
  return {
    id,
    title: id,
    summary: '机制摘要',
    goal: '核对机制',
    misconception: '引用不代表已经错误',
    explanation: [{ title: '条件', body: '根据真实来源核对' }],
    prerequisites,
    sourceIds: [],
    questions: [],
  };
}
function diagram(
  id: string,
  nodeIds: string[] = [],
  conceptIds: string[] = [],
): Project['diagrams'][number] {
  const original = validateProject(structuredClone(fixture)).diagrams[0];
  return {
    ...original,
    id,
    nodeIds,
    conceptIds,
    sourceIds: [],
    sourceRefs: [],
    nodes: original.nodes.map(({ projectNodeId: _binding, ...n }) => ({ ...n, sourceRefs: [] })),
    edges: original.edges.map((e) => ({ ...e, sourceRefs: [] })),
    steps: [],
  };
}
function graph() {
  const nodes = [
    { ...node('worker:load', ['changed']), conceptIds: ['base'] },
    node('caller'),
    node('entry'),
    node('unrelated'),
    node('peer'),
  ];
  const bound = diagram('bound', ['worker:load']);
  const internal = diagram('internal');
  internal.nodes[0].projectNodeId = 'worker:load';
  return validateProject({
    schemaVersion: 1,
    id: 'impact-test',
    title: '来源影响',
    description: '受控静态复核范围',
    revision: 'test',
    createdAt: '2026-11-11T00:00:00Z',
    sourceKind: 'authored',
    sources: ['changed', 'current', 'unknown', 'unused'].map((id) => ({
      id,
      path: `${id}.ts`,
      content: '// saved',
      language: 'ts',
      hash: '',
      startLine: 1,
    })),
    nodes,
    edges: [
      ['caller', 'worker:load'],
      ['entry', 'caller'],
      ['caller', 'unrelated'],
    ].map(([source, target], i) => ({
      id: `e:${i}`,
      source,
      target,
      kind: 'calls',
      evidence: 'inferred',
      sourceIds: ['current'],
      explanation: '静态候选',
    })),
    concepts: [concept('base'), concept('advanced', ['base']), concept('isolated')],
    tour: [
      { id: 'node-step', title: '节点步骤', description: '复核入口', nodeIds: ['worker:load'] },
      {
        id: 'concept-step',
        title: '知识步骤',
        description: '复核条件',
        nodeIds: [],
        conceptId: 'advanced',
      },
    ],
    diagrams: [bound, internal, diagram('concept-diagram', [], ['advanced'])],
    warnings: [],
  });
}
function checks(
  p: Project,
  status: Record<string, SourceCheck['status']> = { changed: 'stale' },
): SourceCheck[] {
  return p.sources.map((s) => ({
    sourceId: s.id,
    path: s.path,
    status: status[s.id] ?? 'current',
    reason: '测试核验状态',
    affected: [],
  }));
}

describe('来源变化后的复核候选范围', () => {
  it('直接来源传播到关联知识点、前置依赖、导览和图解，保留依据并排除无关内容', () => {
    const p = graph();
    const report = sourceImpact(p, checks(p));
    expect(report.state).toBe('needs-review');
    expect(report.items.map((i) => i.key).sort()).toEqual(
      [
        'node:worker:load',
        'concept:base',
        'concept:advanced',
        'tour:node-step',
        'tour:concept-step',
        'diagram:bound',
        'diagram:internal',
        'diagram:concept-diagram',
      ].sort(),
    );
    expect(report.items.find((i) => i.key === 'node:worker:load')).toMatchObject({
      basis: 'source',
      triggerStatus: 'stale',
      triggerSourceIds: ['changed'],
      via: { key: 'source:changed' },
    });
    expect(report.items.find((i) => i.key === 'concept:advanced')).toMatchObject({
      basis: 'reference',
      via: { key: 'concept:base' },
    });
    expect(report.summary.byKind).toEqual({ node: 1, edge: 0, concept: 2, tour: 2, diagram: 3 });
    expect(report.items.some((i) => i.id === 'caller' || i.id === 'isolated')).toBe(false);
  });

  it('图内对象、关系与步骤的精确来源均属于直接证据，与核验共用使用索引', () => {
    const p = graph();
    const d = p.diagrams[0];
    d.nodes[0].sourceRefs = [{ sourceId: 'unknown', line: 1 }];
    d.edges[0].sourceRefs = [{ sourceId: 'unknown', line: 2 }];
    d.steps = [
      {
        id: 'detail',
        title: '细节',
        body: '来源范围',
        nodeIds: [d.nodes[0].id],
        sourceRefs: [{ sourceId: 'unknown', line: 3 }],
      },
    ];
    const index = indexSourceUsage(validateProject(p));
    expect([...index.get('unknown')!.affected]).toEqual(['diagram:bound']);
    expect(index.get('unknown')!.refs.map((r) => r.line)).toEqual([1, 2, 3]);
    const report = sourceImpact(p, checks(p, { unknown: 'unverified' }));
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({
      key: 'diagram:bound',
      basis: 'source',
      triggerStatus: 'unverified',
    });
    expect(report.diagnostics.join(' ')).toContain('不能宣称这些来源已经变化');
  });

  it('合并多个触发来源，直接引用优先于间接关联，不把 triggerStatus 当作对象自身状态', () => {
    const p = graph();
    p.diagrams[0].sourceIds = ['unknown'];
    const report = sourceImpact(p, checks(p, { changed: 'stale', unknown: 'unverified' }));
    expect(report.items.find((i) => i.key === 'diagram:bound')).toMatchObject({
      basis: 'source',
      triggerSourceIds: ['changed', 'unknown'],
      triggerStatus: 'stale',
      via: { key: 'source:unknown' },
    });
    expect(report.note).toContain('不是对象错误状态');
  });

  it('显式追踪调用入口，处理循环并保留歧义，不扩展入口的无关依赖', () => {
    const p = graph();
    p.edges[0].evidence = 'ambiguous';
    p.edges.push({ ...p.edges[0], id: 'back', source: 'worker:load', target: 'caller' });
    const report = sourceImpact(validateProject(p), checks(p), { includeCallers: true });
    expect(report.items.find((i) => i.key === 'node:caller')).toMatchObject({
      basis: 'structure',
      triggerStatus: 'stale',
      via: { key: 'node:worker:load', relationId: 'e:0', relationKind: 'calls' },
    });
    expect(report.items.some((i) => i.key === 'node:entry')).toBe(true);
    expect(report.items.some((i) => i.key === 'node:unrelated')).toBe(false);
    expect(report.ambiguousRelationIds).toEqual(['back', 'e:0']);
    expect(new Set(report.items.map((i) => i.key)).size).toBe(report.items.length);
  });

  it.each(['forward', 'bidirectional', 'undirected'] as const)(
    '静态关联尊重显式方向 %s，未知关系不猜测为调用',
    (direction) => {
      const p = graph();
      p.edges.push({ ...p.edges[0], id: 'peer', source: 'worker:load', target: 'peer', direction });
      p.edges.push({
        ...p.edges[0],
        id: 'unknown-relation',
        source: 'unrelated',
        target: 'worker:load',
        kind: 'custom',
      });
      const report = sourceImpact(validateProject(p), checks(p), { includeCallers: true });
      expect(report.items.some((i) => i.key === 'node:peer')).toBe(direction !== 'forward');
      expect(report.items.some((i) => i.key === 'node:unrelated')).toBe(false);
    },
  );

  it('只有关系来源受影响时，端点默认保持独立；显式请求后列为结构候选', () => {
    const p = graph();
    p.nodes[0].sourceIds = ['current'];
    p.edges[0].sourceIds = ['changed'];
    p.edges[0].evidence = 'ambiguous';
    const direct = sourceImpact(p, checks(p));
    expect(direct.items.map((i) => i.key)).toEqual(['edge:e:0']);
    expect(direct.ambiguousRelationIds).toEqual(['e:0']);
    const expanded = sourceImpact(p, checks(p), { includeCallers: true });
    expect(expanded.items.find((i) => i.key === 'node:worker:load')?.basis).toBe('structure');
    expect(expanded.items.find((i) => i.key === 'diagram:internal')?.basis).toBe('structure');
    expect(expanded.summary.sourceStatus.current).toBe(3);
  });

  it('完整传播后限制展示，计数和截断仍包含省略对象，不能以低 limit 截断分析', () => {
    const p = graph();
    const full = sourceImpact(p, checks(p));
    const limited = sourceImpact(p, checks(p), { limit: 1 });
    expect(limited.summary.totalItems).toBe(full.items.length);
    expect(limited.summary.byKind).toEqual(full.summary.byKind);
    expect(limited.summary.omittedItems).toBe(full.items.length - 1);
    expect(limited.truncated).toBe(true);
    expect(limited.items[0].basis).toBe('source');
  });

  it('全部 current、未引用的过期来源和完全无来源三种情况分别报告', () => {
    const p = graph();
    expect(sourceImpact(p, checks(p, {}))).toMatchObject({
      state: 'current-sources',
      items: [],
      truncated: false,
    });
    const unused = sourceImpact(p, checks(p, { unused: 'stale' }));
    expect(unused.state).toBe('needs-review');
    expect(unused.items).toEqual([]);
    expect(unused.unreferencedSourceIds).toEqual(['unused']);
    p.sources = [];
    p.nodes = [];
    p.edges = [];
    p.concepts = [];
    p.tour = [];
    p.diagrams = [];
    expect(sourceImpact(validateProject(p), [])).toMatchObject({ state: 'no-sources', items: [] });
  });

  it('不信任核验记录携带的旧 affected 清单，拒绝遗漏、未知、重复及路径不一致的状态', () => {
    const p = graph();
    const rows = checks(p);
    rows[0].affected = ['node:unrelated'];
    expect(sourceImpact(p, rows).items.some((i) => i.key === 'node:unrelated')).toBe(false);
    expect(() => sourceImpact(p, rows.slice(1))).toThrow('全部来源');
    expect(() => sourceImpact(p, [...rows, rows[0]])).toThrow('重复');
    expect(() => sourceImpact(p, [{ ...rows[0], sourceId: 'missing' }, ...rows.slice(1)])).toThrow(
      '未知',
    );
    expect(() => sourceImpact(p, [{ ...rows[0], path: 'other.ts' }, ...rows.slice(1)])).toThrow(
      '不一致',
    );
    for (const limit of [0, 201, 1.5, NaN, Infinity])
      expect(() => sourceImpact(p, rows, { limit })).toThrow('1–200');
  });

  it('稳定复核顺序不受来源/实体顺序影响，不修改 Project 或核验记录', () => {
    const p = graph();
    const rows = checks(p, { changed: 'stale', unknown: 'unverified' });
    const before = structuredClone({ p, rows });
    const first = sourceImpact(p, rows, { includeCallers: true });
    expect({ p, rows }).toEqual(before);
    p.nodes.reverse();
    p.edges.reverse();
    p.sources.reverse();
    p.diagrams.reverse();
    p.tour.reverse();
    p.concepts.reverse();
    rows.reverse();
    expect(sourceImpact(p, rows, { includeCallers: true })).toEqual(first);
  });
});
