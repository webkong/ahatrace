import { describe, expect, it } from 'vitest';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { projectContext } from '../src/core/context';
import { applyLesson } from '../src/core/lesson';
import { renderMarkdown } from '../src/core/markdown';
import { scopeProject } from '../src/core/delivery';
import { runExperiment } from '../src/core/simulation';

const project = () => validateProject(structuredClone(fixture));
function draft() {
  return {
    ...structuredClone(fixture.concepts[0]),
    id: 'lesson:agent',
    nodeIds: ['file:cache.ts'],
    questions: [],
  };
}
describe('Agent 上下文', () => {
  it('按范围提取来源，默认无正文，查询无匹配不会回退成全量', () => {
    const p = project();
    const context = projectContext(p, { query: 'cache' });
    expect(
      context.nodes.every(
        (node) =>
          node.label.toLowerCase().includes('cache') ||
          node.summary.toLowerCase().includes('cache'),
      ),
    ).toBe(true);
    expect(
      context.sources.every((source) => !('content' in source) && !('excerpt' in source)),
    ).toBe(true);
    expect(projectContext(p, { query: 'UNMATCHED-985' }).nodes).toEqual([]);
    expect(projectContext(p, { query: 'UNMATCHED-985' }).sources).toEqual([]);
  });
  it('有向路径保持顺序，缺少终点、反向不可达和过长路径明确拒绝', () => {
    const p = project();
    const options = { from: 'file:main.ts', to: 'file:database.ts' };
    expect(projectContext(p, options).path).toEqual([
      'file:main.ts',
      'file:api.ts',
      'file:cache.ts',
      'file:database.ts',
    ]);
    expect(() => projectContext(p, { from: options.from })).toThrow('一起');
    expect(() => projectContext(p, { from: options.to, to: options.from })).toThrow('未找到');
    expect(() => projectContext(p, { ...options, limit: 2 })).toThrow('超过');
    expect(() => projectContext(p, { query: 'cache', nodeIds: ['file:cache.ts'] })).toThrow('只能');
    expect(() => projectContext(p, { limit: NaN })).toThrow('整数');
    expect(() => projectContext(p, { nodeIds: ['missing'] })).toThrow('不存在');
  });
  it('显式正文具有单来源和总预算，截断有标记，原材料不变', () => {
    const p = project();
    const source = p.sources[0];
    p.sources = Array.from({ length: 12 }, (_, i) => ({
      ...source,
      id: `budget:${i}`,
      path: `file${i}.ts`,
      content: 'A'.repeat(8000),
    }));
    p.nodes[0].sourceIds = p.sources.map((item) => item.id);
    const context = projectContext(p, { nodeIds: [p.nodes[0].id], includeSource: true });
    const excerpts = context.sources.map((item) => ('excerpt' in item ? String(item.excerpt) : ''));
    expect(excerpts.reduce((sum, item) => sum + item.length, 0)).toBe(24000);
    expect(excerpts.every((item) => item.length <= 3000)).toBe(true);
    expect(context.sources.every((item) => 'truncated' in item && item.truncated)).toBe(true);
    expect(p.sources[0].content).toHaveLength(8000);
  });
});

describe('当前 Agent 创作与文档', () => {
  it('草稿只合并有效知识点，其他概念和原项目保留', () => {
    const p = project();
    const next = applyLesson(p, draft());
    expect(next.concepts).toHaveLength(p.concepts.length + 1);
    expect(next.nodes.find((node) => node.id === 'file:cache.ts')?.conceptIds).toContain(
      'lesson:agent',
    );
    expect(p.concepts).toHaveLength(3);
    expect(() => applyLesson(p, { ...draft(), nodeIds: ['missing'] })).toThrow('不存在');
    expect(() => applyLesson(p, { ...draft(), sourceIds: ['missing'] })).toThrow('不存在');
    expect(() => applyLesson(p, { ...draft(), arbitraryScript: 'bad' })).toThrow();
  });
  it('同 ID 默认拒绝；显式替换更新节点关联，保留其他知识点', () => {
    const first = applyLesson(project(), draft());
    const update = { ...draft(), nodeIds: ['file:database.ts'], title: '更新后的解释' };
    expect(() => applyLesson(first, update)).toThrow('--replace');
    const next = applyLesson(first, update, true);
    expect(next.concepts).toHaveLength(4);
    expect(next.nodes.find((node) => node.id === 'file:cache.ts')?.conceptIds).not.toContain(
      update.id,
    );
    expect(next.nodes.find((node) => node.id === 'file:cache.ts')?.conceptIds).toContain(
      'singleflight',
    );
    expect(next.nodes.find((node) => node.id === 'file:database.ts')?.conceptIds).toContain(
      update.id,
    );
    expect(first.nodes.find((node) => node.id === 'file:cache.ts')?.conceptIds).toContain(
      update.id,
    );
  });
  it('无来源的讲解明确带警告，错误答案与前置仍被校验', () => {
    expect(applyLesson(project(), { ...draft(), sourceIds: [] }).warnings.at(-1)).toContain(
      '没有关联来源',
    );
    const topic = validateProject({
      ...project(),
      sourceKind: 'authored',
      sources: [],
      nodes: [],
      edges: [],
      concepts: [],
      diagrams: [],
      tour: [],
      warnings: [],
    });
    const authored = applyLesson(topic, { ...draft(), sourceIds: [], nodeIds: [] });
    expect(authored.nodes).toEqual([]);
    expect(renderMarkdown(authored)).toContain('未提供，需要核实');
    expect(() => applyLesson(project(), { ...draft(), prerequisites: ['missing'] })).toThrow(
      '不存在',
    );
    expect(() =>
      applyLesson(project(), {
        ...draft(),
        questions: [
          { id: 'bad:q', prompt: '判断', options: ['A', 'B'], answer: 2, explanation: '错误草稿' },
        ],
      }),
    ).toThrow('越界');
  });
  it('Markdown 默认无源码；显式正文正确封装反引号，表格连续且 HTML 文本转义', () => {
    const p = project();
    p.title = '<script>alert(1)</script>';
    p.sources[0].content = 'PRIVATE-775\n```\n<script>bad()</script>';
    const plain = renderMarkdown(scopeProject(p, { kind: 'project' }));
    expect(plain).not.toContain('PRIVATE-775');
    expect(plain).not.toContain('<script>');
    expect(plain).toContain('| 节点 ID | 名称 | 职责 | 来源 ID |\n| --- |');
    const withSource = renderMarkdown(scopeProject(p, { kind: 'project' }, true));
    expect(withSource).toContain('````ts\nPRIVATE-775\n```\n<script>bad()</script>\n````');
  });
});

describe('对话实验接口', () => {
  it('合并、幂等和抖动可比较，固定参数可复现，保留假设', () => {
    expect(runExperiment('singleflight', { concurrency: 60 }).metrics[0].value).toBe('1');
    expect(
      runExperiment('singleflight', { concurrency: 60, enabled: false }).metrics[0].value,
    ).toBe('60');
    expect(runExperiment('retry', { idempotent: true }).metrics[1].value).toBe('1');
    const ttl = runExperiment('ttl', { keys: 200, jitter: 0 });
    expect(ttl.metrics[0].value).toBe('200');
    expect(ttl).toEqual(runExperiment('ttl', { keys: 200, jitter: 0 }));
    expect(ttl.assumptions.length).toBeGreaterThan(0);
  });
  it('未知模型、拼错参数、伪布尔值、非有限数值和越界拒绝', () => {
    expect(() => runExperiment('unknown')).toThrow('未知');
    expect(() => runExperiment('ttl', { jiter: 3 })).toThrow();
    expect(() => runExperiment('retry', { idempotent: 'false' })).toThrow();
    expect(() => runExperiment('ttl', { seed: Infinity })).toThrow();
    expect(() => runExperiment('singleflight', { concurrency: 1000 })).toThrow();
  });
});
