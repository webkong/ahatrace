import { describe, expect, it } from 'vitest';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { projectContext } from '../src/core/context';
import { diagramSourceRefs } from '../src/core/evidence';

const project = () => validateProject(structuredClone(fixture));

describe('上下文范围和覆盖', () => {
  it('显式空白范围和无匹配查询失败，空值不能绕过互斥检查', () => {
    const p = project();
    for (const query of ['', '  \t\n', 'UNMATCHED-985'])
      expect(() => projectContext(p, { query })).toThrow(/不能为空|未匹配/);
    expect(() => projectContext(p, { query: '', nodeIds: [p.nodes[0].id] })).toThrow('只能');
    expect(() => projectContext(p, { query: '', from: '', to: '' })).toThrow('只能');
    expect(() => projectContext(p, { nodeIds: [] })).toThrow('不存在');
    expect(() => projectContext(p, { from: '', to: '' })).toThrow('不能为空');
    expect(() => projectContext(p, { from: ' ', to: p.nodes[0].id })).toThrow('不能为空');
    expect(() => projectContext(p, { to: p.nodes[0].id })).toThrow('一起');
  });

  it('节点去重保留首次顺序，不因重复节点造成虚假裁剪', () => {
    const p = project();
    const ids = [p.nodes[1].id, p.nodes[0].id];
    const result = projectContext(p, { nodeIds: [ids[0], ids[0], ids[1], ids[0]], limit: 2 });
    expect(result.nodes.map((n) => n.id)).toEqual(ids);
    expect(result.matchedNodes).toBe(2);
    expect(result.scope.mode).toBe('nodes');
    expect(result.scope.selectedNodeIds).toEqual(ids);
    expect(result.scope.omittedNodeIds).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  it('裁剪前收集同名候选，输出一个节点不代表已经消歧', () => {
    const p = project();
    p.nodes[0].label = 'Load';
    p.nodes[1].label = 'load';
    const original = JSON.stringify(p);
    const result = projectContext(p, { query: '  load  ', limit: 1 });
    expect(result.nodes).toHaveLength(1);
    expect(result.scope).toMatchObject({ mode: 'query', query: 'load' });
    expect(result.scope.ambiguities).toEqual([
      { label: 'Load', nodeIds: [p.nodes[0].id, p.nodes[1].id] },
    ]);
    expect(result.scope.omittedNodeIds).toContain(p.nodes[1].id);
    expect(result.scope.omittedNodeIds).toHaveLength(result.matchedNodes - 1);
    expect(result.diagnostics.join('\n')).toContain('不能将仅返回一个节点视为已消歧');
    const explicit = projectContext(p, { nodeIds: [p.nodes[1].id] });
    expect(explicit.scope.ambiguities).toEqual([]);
    expect(JSON.stringify(p)).toBe(original);
  });

  it('默认概览报告节点省略，路径保留顺序；空知识材料仍可概览', () => {
    const p = project();
    const overview = projectContext(p, { limit: 2 });
    expect(overview.scope.mode).toBe('project');
    expect(overview.scope.omittedNodeIds).toEqual(p.nodes.slice(2).map((n) => n.id));
    const path = projectContext(p, { from: 'file:main.ts', to: 'file:database.ts' });
    expect(path.scope.mode).toBe('path');
    expect(path.scope.selectedNodeIds).toEqual(path.path);
    expect(path.scope.omittedNodeIds).toEqual([]);
    const empty = validateProject({
      ...p,
      sourceKind: 'authored',
      nodes: [],
      edges: [],
      sources: [],
      concepts: [],
      diagrams: [],
      tour: [],
    });
    const result = projectContext(empty);
    expect(result.nodes).toEqual([]);
    expect(result.scope).toMatchObject({
      mode: 'project',
      selectedNodeIds: [],
      matchedEdges: 0,
      returnedEdges: 0,
    });
    expect(result.truncated).toBe(false);
  });

  it('关系上限公开真实省略 ID，裁剪不丢失被省略关系的来源', () => {
    const p = project();
    p.nodes = p.nodes
      .slice(0, 2)
      .map((n) => ({ ...n, conceptIds: [], sourceIds: [], sourceRefs: [] }));
    const s = p.sources[0];
    const late = p.sources[1];
    p.edges = Array.from({ length: 205 }, (_, i) => ({
      ...p.edges[0],
      id: `edge:${i}`,
      source: p.nodes[0].id,
      target: p.nodes[1].id,
      sourceIds: [i === 204 ? late.id : s.id],
      sourceRefs: [],
    }));
    p.diagrams = [];
    p.concepts = [];
    p.tour = [];
    const result = projectContext(validateProject(p));
    expect(result.edges).toHaveLength(200);
    expect(result.scope).toMatchObject({ matchedEdges: 205, returnedEdges: 200 });
    expect(result.scope.omittedEdgeIds).toEqual([
      'edge:200',
      'edge:201',
      'edge:202',
      'edge:203',
      'edge:204',
    ]);
    expect(result.sources.map((s) => s.id)).toContain(late.id);
    expect(result.truncated).toBe(true);
  });

  it('图内 projectNodeId 关联也返回整图及其专属来源和步骤证据', () => {
    const p = project();
    const selected = p.nodes[0].id;
    p.nodes[0] = { ...p.nodes[0], sourceIds: [], sourceRefs: [], conceptIds: [] };
    const diagram = p.diagrams[0];
    diagram.nodeIds = [];
    diagram.conceptIds = [];
    diagram.sourceIds = [];
    diagram.nodes.forEach((n, i) => {
      n.projectNodeId = i === 0 ? selected : undefined;
    });
    p.diagrams = [diagram];
    const validated = validateProject(p);
    const result = projectContext(validated, { nodeIds: [selected], includeSource: true });
    expect(result.diagrams).toEqual(validated.diagrams);
    const refs = diagramSourceRefs(diagram);
    expect(refs.length).toBeGreaterThan(0);
    expect(new Set(result.sources.map((s) => s.id))).toEqual(new Set(refs.map((r) => r.sourceId)));
    expect(result.sources.every((s) => 'selection' in s && s.selection === 'references')).toBe(
      true,
    );
    const unrelated = projectContext(validated, { nodeIds: [p.nodes[1].id] });
    expect(unrelated.diagrams).toEqual([]);
  });
});
