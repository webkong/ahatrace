import { describe, expect, it } from 'vitest';
import fixture from '../examples/learning-project.ahatrace.json';
import document from '../examples/payment-retry.ahatrace.json';
import { validateProject } from '../src/core/project';
import { renderMarkdown } from '../src/core/markdown';
import { materialType } from '../src/core/presentation';
import { renderDiagramSvg } from '../src/core/diagram-svg';
import { applyLesson } from '../src/core/lesson';

describe('材料展示语义', () => {
  it('文档与知识主题不显示源码推断或运行调用链，SVG 与指南一致', () => {
    const p = validateProject({ ...fixture, sourceKind: 'authored', materialType: 'knowledge' });
    const files = Object.fromEntries(p.diagrams.map((d) => [d.id, `diagrams/${d.id}.svg`]));
    const md = renderMarkdown(p, files);
    expect(md).toContain('教学归纳');
    expect(md).toContain('主题全景');
    expect(md).not.toContain('源码推断');
    expect(md).not.toContain('运行时调用轨迹');
    expect(renderDiagramSvg(p.diagrams[0], undefined, materialType(p))).not.toContain('源码');
    expect(renderDiagramSvg(p.diagrams[0], undefined, materialType(p))).toContain('主题全景');
  });
  it('旧纯文档、空来源知识和已合并讲解的代码材料兼容分类', () => {
    expect(materialType(validateProject(document))).toBe('document');
    expect(materialType({ sourceKind: 'authored' })).toBe('knowledge');
    const p = validateProject({ ...fixture, sourceKind: 'authored' });
    expect(materialType(p)).toBe('code');
    const updated = applyLesson(
      validateProject(fixture),
      { ...fixture.concepts[0], nodeIds: ['file:cache.ts'] },
      true,
    );
    expect(updated.materialType).toBe('code');
    expect(renderMarkdown(updated)).toContain('不代表运行时调用轨迹');
  });
  it('理解与迁移题分别标注，旧未标类型按理解题处理', () => {
    const p = validateProject(fixture);
    const md = renderMarkdown(p);
    const recall = p.concepts.flatMap((c) => c.questions).find((q) => q.kind === 'recall')!;
    const transfer = p.concepts.flatMap((c) => c.questions).find((q) => q.kind === 'transfer')!;
    expect(md).toContain(`### 理解题：${recall.prompt}`);
    expect(md).toContain(`### 迁移题：${transfer.prompt}`);
    delete recall.kind;
    expect(renderMarkdown(p)).toContain(`### 理解题：${recall.prompt}`);
  });
});
