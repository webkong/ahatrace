import { describe, it, expect } from 'vitest';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject, parseProjectJSON } from '../src/core/project';
import { importProject } from '../src/core/importers';
import { findPath, searchNodes } from '../src/core/graph';
import { simulateSingleflight, simulateRetry, simulateTTL } from '../src/core/experiments';
import { embedProject, scopeProject } from '../src/core/delivery';
const project = () => validateProject(structuredClone(fixture));
describe('实验模型的不变量', () => {
  it('同 Key 合并只发起一次查询，完成所有并发请求', () => {
    const p = simulateSingleflight({ concurrency: 60, duration: 120, enabled: true });
    expect(p.frames.at(-1)?.database).toBe(1);
    expect(p.frames.at(-1)?.completed).toBe(60);
    expect(
      simulateSingleflight({ concurrency: 60, duration: 120, enabled: false }).frames.at(-1)
        ?.database,
    ).toBe(60);
  });
  it('收到及时响应不重试；超时下持久幂等保证一次副作用', () => {
    expect(
      simulateRetry({ attempts: 5, timeout: 500, latency: 100, idempotent: false }).metrics[0]
        .value,
    ).toBe('1');
    expect(
      simulateRetry({ attempts: 5, timeout: 100, latency: 500, idempotent: false }).frames.at(-1)
        ?.database,
    ).toBe(5);
    expect(
      simulateRetry({ attempts: 5, timeout: 100, latency: 500, idempotent: true }).frames.at(-1)
        ?.database,
    ).toBe(1);
  });
  it('TTL 总回源守恒、固定种子可复现，无抖动集中到期', () => {
    const options = { keys: 500, jitter: 30, seed: 42 };
    const a = simulateTTL(options),
      b = simulateTTL(options);
    expect(a).toEqual(b);
    expect(a.frames.reduce((s, f) => s + f.database, 0)).toBe(500);
    expect(simulateTTL({ ...options, jitter: 0 }).frames[0].database).toBe(500);
    expect(Number(a.metrics[0].value)).toBeLessThan(500);
  });
  it('拒绝非有限参数，限制异常范围', () => {
    expect(() =>
      simulateSingleflight({ concurrency: NaN, duration: 120, enabled: true }),
    ).toThrow();
    expect(simulateTTL({ keys: 100000, jitter: 40, seed: 42 }).metrics[1].value).toBe('1000');
  });
});
describe('材料与外部图谱', () => {
  it('拒绝重复 ID、悬空关系、错误题目、循环前置与不安全来源', () => {
    const p = project();
    p.nodes.push(p.nodes[0]);
    expect(() => validateProject(p)).toThrow('重复');
    const q = project();
    q.edges[0].target = 'missing';
    expect(() => validateProject(q)).toThrow('不存在');
    const r = project();
    r.concepts[0].questions[0].answer = 99;
    expect(() => validateProject(r)).toThrow('越界');
    const s = project();
    s.concepts[0].prerequisites = ['ttl'];
    expect(() => validateProject(s)).toThrow('循环');
    const t = project();
    t.sources[0].url = 'javascript:alert(1)';
    expect(() => validateProject(t)).toThrow('HTTP');
    const u = project();
    u.sources[0].path = '../../secret';
    expect(() => validateProject(u)).toThrow('路径');
    const v = project();
    v.concepts[1].questions[0].id = v.concepts[0].questions[0].id;
    expect(() => validateProject(v)).toThrow('重复');
  });
  it('兼容 UA，保留原始 ID，未知关系保守显示推断', () => {
    const p = importProject({
      project: { name: 'ua-test', gitCommitHash: 'abc' },
      nodes: [
        { id: 'f:a', name: 'A', filePath: 'src/a.ts' },
        { id: 'f:b', name: 'B' },
      ],
      edges: [{ source: 'f:a', target: 'f:b', type: 'calls', weight: 0.99 }],
      tour: [{ title: '入口', description: '阅读入口', nodeIds: ['f:a'] }],
    });
    expect(p.sourceKind).toBe('understand-anything');
    expect(p.nodes[0].originalId).toBe('f:a');
    expect(p.edges[0].evidence).toBe('inferred');
    expect(p.sources[0].content).toBe('');
  });
  it('兼容 Graphify node-link 图；拒绝损坏边而不是静默丢弃', () => {
    const p = importProject({
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      links: [{ source: 'a', target: 'b', confidence: 'EXTRACTED' }],
    });
    expect(p.sourceKind).toBe('graphify');
    expect(p.edges[0].evidence).toBe('extracted');
    expect(() =>
      importProject({ nodes: [{ id: 'a' }], links: [{ source: 'a', target: 'b' }] }),
    ).toThrow('不存在');
    expect(() => parseProjectJSON('{broken')).toThrow('JSON');
    expect(() => importProject({ ...project(), schemaVersion: 2 })).toThrow('不支持');
  });
  it('有向查询不反转调用关系，搜索覆盖职责', () => {
    const p = project();
    expect(findPath(p, 'file:main.ts', 'file:database.ts')).toEqual([
      'file:main.ts',
      'file:api.ts',
      'file:cache.ts',
      'file:database.ts',
    ]);
    expect(findPath(p, 'file:database.ts', 'file:main.ts')).toBeNull();
    expect(searchNodes(p, 'cache').length).toBeGreaterThan(0);
  });
});
describe('可携带交付', () => {
  it('同一个节点关联多个知识点时，单概念分享只保留范围内引用', () => {
    const p = project();
    const node = p.nodes.find((n) => n.id === 'file:cache.ts')!;
    node.conceptIds.push('retry');
    const share = scopeProject(p, { kind: 'concept', id: 'singleflight' });
    expect(share.concepts.map((c) => c.id)).toEqual(['singleflight']);
    expect(share.nodes.find((n) => n.id === node.id)?.conceptIds).toEqual(['singleflight']);
    expect(node.conceptIds).toEqual(['singleflight', 'retry']);
    validateProject(share);
  });
  it('分享概念包含前置，默认不包含源码，且不修改原项目', () => {
    const p = project(),
      share = scopeProject(p, { kind: 'concept', id: 'ttl' });
    expect(share.concepts.map((c) => c.id)).toEqual(['singleflight', 'ttl']);
    expect(share.sources.every((s) => !s.content)).toBe(true);
    expect(p.sources.some((s) => s.content)).toBe(true);
    expect(share.nodes.every((n) => n.conceptIds.includes('ttl'))).toBe(true);
    validateProject(share);
  });
  it('只包含路径内部关系；按选项附带必要来源', () => {
    const p = scopeProject(
      project(),
      { kind: 'path', nodeIds: ['file:main.ts', 'file:api.ts'] },
      true,
    );
    expect(p.nodes).toHaveLength(2);
    expect(p.edges).toHaveLength(1);
    expect(p.sources.every((s) => s.path !== 'database.ts')).toBe(true);
    expect(() => scopeProject(project(), { kind: 'path', nodeIds: ['missing'] })).toThrow();
  });
  it('内嵌材料不会通过闭合 script 标签执行代码', () => {
    const p = project();
    p.description = '</script><script>alert(1)</script>';
    const template =
      '<html><head><script>const sample = `<script id="ahatrace-data" type="application/json">`;</script></head><body><div id="root"></div><script id="ahatrace-data" type="application/json">null</script></body></html>';
    const html = embedProject(template, p);
    expect(html).not.toContain('</script><script>alert');
    expect(html).toContain('const sample =');
    const embedded = html.match(/application\/json">([^<]*)<\/script><\/body>/)![1];
    expect(JSON.parse(embedded).description).toBe(p.description);
    expect(() => embedProject('<html></html>', p)).toThrow('模板');
  });
});
