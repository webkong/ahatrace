import { describe, expect, it } from 'vitest';
import fixture from '../examples/learning-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { applyTour } from '../src/core/tour';
import { buildReadingPlan } from '../src/core/reading-plan';
import { searchProject } from '../src/core/search';
import { scopeProject } from '../src/core/delivery';
import { projectContext } from '../src/core/context';
import { indexSourceUsage } from '../src/core/evidence';
import { renderMarkdown } from '../src/core/markdown';

describe('语义导览与机制证据', () => {
  it('同一真实样例按受众改变问题、顺序、例子和图解', () => {
    const p = validateProject(fixture),
      n = buildReadingPlan(p, { audience: 'newcomer' }),
      e = buildReadingPlan(p, { audience: 'experienced' });
    expect(n.steps.map((s) => s.id)).toEqual(['start', 'api', 'cache']);
    expect(e.steps.map((s) => s.id)).toEqual(['expert-cache']);
    expect(n.steps[0].learning!.view).toBe('structure');
    expect(e.steps[0].learning!.view).toBe('mechanism');
    expect(n.steps.at(-1)!.learning!.example).not.toBe(e.steps[0].learning!.example);
    expect(e.steps[0].learning!.diagramIds).toEqual(['shared-promise-sequence']);
    expect(n.scope.omittedNodeIds.length).toBeGreaterThan(0);
  });
  it('语义草稿必须有证据、图解、有效前置与显式更新', () => {
    const p = validateProject(fixture),
      step = structuredClone(p.tour[0]);
    expect(() => applyTour(p, { steps: [step] })).toThrow('已存在');
    expect(
      applyTour(p, { steps: [step] }, true).tour.find((s) => s.id === step.id)?.learning,
    ).toEqual(step.learning);
    expect(() => applyTour(p, { steps: [{ ...step, id: 'new', sourceRefs: [] }] })).toThrow('来源');
    expect(() =>
      applyTour(p, {
        steps: [{ ...step, id: 'new', learning: { ...step.learning, diagramIds: ['missing'] } }],
      }),
    ).toThrow('图解');
  });
  it('断言独立来源进入上下文、分享包、新鲜度索引和指南，迁移题不能悬空', () => {
    const p = validateProject(fixture),
      c = p.concepts[0];
    c.sourceIds = [];
    c.sourceRefs = [];
    expect(
      indexSourceUsage(p)
        .get(c.mechanism!.claims[0].sourceRefs[0].sourceId)
        ?.affected.has('concept:singleflight'),
    ).toBe(true);
    const scoped = scopeProject(p, { kind: 'concept', id: 'singleflight' }, true);
    expect(scoped.concepts[0].mechanism).toEqual(c.mechanism);
    expect(
      projectContext(p, { nodeIds: ['file:cache.ts'], includeSource: true }).sources.length,
    ).toBeGreaterThan(0);
    expect(renderMarkdown(scoped)).toContain('改变条件');
    c.mechanism!.transferQuestionIds = ['missing'];
    expect(() => validateProject(p)).toThrow('迁移题');
  });
  it('中文词表只映射到实际图词汇，不自动选择同名符号', () => {
    const p = validateProject(fixture);
    expect(() => searchProject(p, { query: '合并请求' })).toThrow('未匹配');
    const r = searchProject(p, {
      query: '合并请求',
      vocabulary: { 合并请求: ['loadSingleflight'] },
    });
    expect(r.expansion[0].basis).toBe('explicit-vocabulary');
    expect(r.matches.some((m) => m.nodeId === 'symbol:cache.ts:loadSingleflight')).toBe(true);
    expect(() =>
      searchProject(p, { query: '合并请求', vocabulary: { 合并请求: ['nonexistent-symbol'] } }),
    ).toThrow('已有');
    expect(() => searchProject(p, { query: '合并请求', vocabulary: null as never })).toThrow(
      '词表必须',
    );
  });
});
