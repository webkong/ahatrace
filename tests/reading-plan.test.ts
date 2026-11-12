import { describe, expect, it } from 'vitest';
import { buildReadingPlan } from '../src/core/reading-plan';
import { validateProject, type Project } from '../src/core/project';
import fixture from '../examples/cache-project.ahatrace.json';

function graph() {
  const project = validateProject(structuredClone(fixture));
  const sourceId = project.sources[0].id;
  const names = ['App.tsx', 'live-events.ts', 'query-events.ts', 'team-role.ts', 'unrelated.ts'];
  project.nodes = names.map((label) => ({
    id: label,
    label,
    kind: 'file',
    layer: 'web',
    summary: `真实文件 ${label}`,
    sourceIds: [sourceId],
    sourceRefs: [{ sourceId, line: 1, endLine: 2 }],
    conceptIds: [],
  }));
  project.edges = [
    ['App.tsx', 'live-events.ts'],
    ['live-events.ts', 'query-events.ts'],
    ['App.tsx', 'team-role.ts'],
  ].map(([source, target], i) => ({
    id: `e:${i}`,
    source,
    target,
    kind: 'imports',
    evidence: 'extracted',
    sourceIds: [sourceId],
    explanation: '静态导入',
  }));
  project.diagrams = [];
  project.tour = [];
  project.concepts = [];
  return validateProject(project);
}

describe('围绕问题的阅读计划', () => {
  it('分别追踪锚点的依赖与入口，保留真实来源，不扩展入口的无关分支', () => {
    const p = graph();
    const plan = buildReadingPlan(p, { query: 'live-events', task: '理解 SSE 重连' });
    expect(plan.steps.map((s) => s.nodeIds)).toEqual([
      ['live-events.ts'],
      ['query-events.ts'],
      ['App.tsx'],
    ]);
    expect(plan.scope).toMatchObject({
      mode: 'query',
      anchorNodeIds: ['live-events.ts'],
      truncated: false,
      omittedNodeIds: [],
    });
    expect(plan.scope.relatedNodeIds).not.toContain('team-role.ts');
    expect(plan.steps[0].sourceRefs).toEqual(p.nodes[1].sourceRefs);
    expect(validateProject({ ...p, tour: plan.steps }).tour).toHaveLength(3);
    expect(p.tour).toEqual([]);
  });

  it('步骤上限明确报告省略范围，可扩大上限继续阅读', () => {
    const p = graph();
    const plan = buildReadingPlan(p, { nodeIds: ['live-events.ts'], limit: 1 });
    expect(plan.steps).toHaveLength(1);
    expect(plan.scope.truncated).toBe(true);
    expect(plan.scope.omittedNodeIds).toEqual(['query-events.ts', 'App.tsx']);
    expect(buildReadingPlan(p, { nodeIds: ['live-events.ts'], limit: 3 }).scope.truncated).toBe(
      false,
    );
  });

  it('重复锚点去重并保留显式顺序，多匹配不会偷偷选择一个同名符号', () => {
    const p = graph();
    p.nodes[2].label = p.nodes[1].label;
    const multiple = buildReadingPlan(p, { query: 'live-events' });
    expect(multiple.scope.anchorNodeIds).toEqual(['live-events.ts', 'query-events.ts']);
    expect(multiple.diagnostics).toHaveLength(1);
    const explicit = buildReadingPlan(p, {
      nodeIds: ['query-events.ts', 'live-events.ts', 'query-events.ts'],
    });
    expect(explicit.scope.anchorNodeIds).toEqual(['query-events.ts', 'live-events.ts']);
    expect(explicit.steps[0].nodeIds).toEqual(['query-events.ts']);
  });

  it('无匹配、空查询、非法节点、互斥选项与非法上限均拒绝，不回退整仓计划', () => {
    const p = graph();
    for (const goal of [
      { query: '不存在的关键字' },
      { query: ' ' },
      { nodeIds: [] },
      { nodeIds: ['missing'] },
      { query: 'live', nodeIds: ['live-events.ts'] },
      { limit: 0 },
      { limit: 51 },
      { limit: Number.NaN },
      { limit: 1.5 },
    ])
      expect(() => buildReadingPlan(p, goal)).toThrow();
    const source = p.nodes[0];
    p.nodes = Array.from({ length: 51 }, (_, i) => ({
      ...source,
      id: `match:${i}`,
      label: 'same',
    }));
    p.edges = [];
    expect(() => buildReadingPlan(p, { query: 'same' })).toThrow('50 个锚点');
  });

  it('循环依赖与显式无向/双向关系只安排一次，并列出歧义关系', () => {
    const p = graph();
    p.edges.push({
      ...p.edges[0],
      id: 'back',
      source: 'query-events.ts',
      target: 'live-events.ts',
    });
    p.edges.push({
      ...p.edges[0],
      id: 'uncertain',
      source: 'unrelated.ts',
      target: 'query-events.ts',
      direction: 'undirected',
      evidence: 'ambiguous',
    });
    const plan = buildReadingPlan(p, { nodeIds: ['live-events.ts'] });
    expect(plan.scope.relatedNodeIds).toContain('unrelated.ts');
    expect(plan.scope.relatedNodeIds).not.toContain('team-role.ts');
    expect(new Set(plan.scope.relatedNodeIds).size).toBe(plan.scope.relatedNodeIds.length);
    expect(plan.scope.ambiguousRelations).toEqual(['uncertain']);
  });

  it('经验读者的聚合不丢来源；超过来源上限时分步骤，仍可写回原有 tour 契约', () => {
    const p = graph();
    const base = p.nodes[0];
    p.nodes = Array.from({ length: 45 }, (_, i) => ({
      ...base,
      id: `module:${i}`,
      label: `module-${i}`,
      sourceRefs: [{ sourceId: p.sources[0].id, line: i + 1 }],
    }));
    p.edges = p.nodes.slice(1).map((node, i) => ({
      id: `dep:${i}`,
      source: 'module:0',
      target: node.id,
      kind: 'depends_on',
      evidence: 'extracted',
      sourceIds: [],
      explanation: '依赖',
    }));
    const plan = buildReadingPlan(p, { nodeIds: ['module:0'], audience: 'experienced' });
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps.flatMap((s) => s.sourceRefs ?? [])).toHaveLength(45);
    expect(plan.scope.truncated).toBe(false);
    expect(validateProject({ ...p, tour: plan.steps }).tour).toHaveLength(2);
  });

  it('没有聚焦参数时保留原有入口优先行为，同时说明默认上限造成的省略', () => {
    const p = graph();
    const plan = buildReadingPlan(p);
    expect(plan.steps[0].nodeIds).toEqual(['App.tsx']);
    expect(plan.scope.mode).toBe('project');
    expect(plan.scope.relatedNodeIds).toContain('unrelated.ts');
    expect(plan.note).toContain('不是运行轨迹');
    const empty = buildReadingPlan({ ...p, nodes: [], edges: [] } as Project);
    expect(empty.steps).toEqual([]);
    expect(empty.scope.truncated).toBe(false);
  });
});
