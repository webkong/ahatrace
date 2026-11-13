import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fixture from '../examples/cache-project.ahatrace.json';
import draft from '../examples/cache-diagrams.json';
import { validateProject } from '../src/core/project';
import { applyDiagrams } from '../src/core/diagrams';
import { requireVisualGuide } from '../src/core/diagram-schema';
import { layoutDiagram, renderDiagramSvg } from '../src/core/diagram-svg';
import { segmentHits, overlaps } from '../src/core/diagram-layout';
import { scopeProject } from '../src/core/delivery';
import { writeGuide } from '../src/node/guide';

const project = () =>
  applyDiagrams(validateProject({ ...structuredClone(fixture), diagrams: [] }), draft);

describe('图解材料与布局', () => {
  it('旧材料仍可读取，完整项目指南要求架构、流程和机制而非扫描图', () => {
    const legacy = validateProject({ ...fixture, diagrams: undefined });
    expect(legacy.diagrams).toEqual([]);
    expect(() => requireVisualGuide(legacy)).toThrow('不能把扫描文件图');
    const p = project();
    requireVisualGuide(p);
    expect(() => requireVisualGuide({ ...p, diagrams: [p.diagrams[2]] })).toThrow('架构');
    requireVisualGuide({ ...p, diagrams: [p.diagrams[2]] }, 'focused');
  });
  it('拒绝悬空引用、位置重叠、越界栏位和混入脚本字段，替换必须明确', () => {
    const p = project();
    expect(() => applyDiagrams(p, draft)).toThrow('--replace');
    expect(applyDiagrams(p, draft, true).diagrams).toHaveLength(3);
    for (const mutate of [
      (d: typeof draft) => {
        d.diagrams[0].sourceIds = ['missing'];
      },
      (d: typeof draft) => {
        d.diagrams[0].nodeIds = ['missing'];
      },
      (d: typeof draft) => {
        d.diagrams[0].nodes[0].lane = 3;
      },
      (d: typeof draft) => {
        Object.assign(d.diagrams[0].nodes[0], { pos: [-1, 0] });
      },
      (d: typeof draft) => {
        d.diagrams[0].edges[0].target = 'missing';
      },
    ]) {
      const bad = structuredClone(draft);
      mutate(bad);
      expect(() => applyDiagrams(p, bad, true)).toThrow();
    }
    expect(() => applyDiagrams(p, { ...draft, script: 'arbitrary()' }, true)).toThrow();
    const collision = structuredClone(p.diagrams[0]);
    collision.nodes[0].pos = collision.nodes[1].pos;
    expect(() => renderDiagramSvg(collision)).toThrow('重叠');
    expect(() => validateProject({ ...p, diagrams: [collision] })).toThrow('重叠');
  });
  it('实际连线避开节点，关系标签直接附在连线上且不遮挡其他关系', () => {
    for (const d of project().diagrams.filter((d) => d.kind !== 'sequence')) {
      const l = layoutDiagram(d);
      l.routes.forEach((route, i) => {
        for (let k = 1; k < route.points.length; k++)
          for (const box of l.boxes)
            expect(segmentHits(route.points[k - 1], route.points[k], box)).toBe(false);
        if (!d.edges[i].label) return;
        expect(route.label?.lines.join('').replaceAll(' ', '')).toBe(
          d.edges[i].label.replaceAll(' ', ''),
        );
        expect(l.boxes.some((box) => overlaps(box, route.label!))).toBe(false);
        for (const [j, other] of l.routes.entries()) {
          if (j === i) continue;
          for (let k = 1; k < other.points.length; k++)
            expect(segmentHits(other.points[k - 1], other.points[k], route.label!)).toBe(false);
        }
      });
    }
  });
  it('图解作用域完整保留，图解独有来源不丢失，范围外图解不泄漏', () => {
    const p = project();
    const single = scopeProject(p, { kind: 'concept', id: 'singleflight' });
    expect(single.diagrams.map((d) => d.role)).toEqual(['flow', 'mechanism']);
    const sourceIds = new Set(single.sources.map((s) => s.id));
    expect(single.diagrams.every((d) => d.sourceIds.every((id) => sourceIds.has(id)))).toBe(true);
    expect(single.sources.every((s) => !s.content)).toBe(true);
    expect(scopeProject(p, { kind: 'path', nodeIds: ['file:main.ts'] }).diagrams).toEqual([]);
  });
  it('SVG 为受控的无脚本图形，长中文会换行且节点位置互不重叠', () => {
    const p = project();
    const d = p.diagrams[0];
    d.nodes[0].label = '<script>alert("x")</script>';
    d.nodes[0].detail = '很长的中文标签用于验证图中内容可以完整换行而不是静默截断'.repeat(5);
    const svg = renderDiagramSvg(d),
      layout = layoutDiagram(d);
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toMatch(/<script|foreignObject|https?:\/\/[^w]|onload=/);
    expect(layout.detailLines.get(d.nodes[0].id)!.length).toBeGreaterThan(1);
    for (const a of layout.boxes)
      for (const b of layout.boxes) {
        if (a.id === b.id) continue;
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        ).toBe(true);
      }
    expect(layout.height).toBeGreaterThan(Math.max(...layout.boxes.map((b) => b.y + b.height)));
  });
});

describe('图文包交付', () => {
  it('生成真实 SVG、有效 Markdown 配图路径及可再读取材料，默认不附源码', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-图文 '));
    try {
      const out = path.join(dir, 'guide');
      const result = await writeGuide(project(), out);
      expect(result.diagrams).toBe(3);
      const markdown = await readFile(path.join(out, 'guide.md'), 'utf8');
      const images = [...markdown.matchAll(/!\[.*?\]\((diagrams\/[^)]+)\)/g)].map((m) => m[1]);
      expect(images).toHaveLength(3);
      const firstImage = markdown.indexOf(`![${project().diagrams[0].title}]`);
      expect(firstImage).toBeGreaterThan(0);
      expect(firstImage).toBeLessThan(markdown.indexOf('## 阅读路径'));
      expect(markdown).not.toContain('| 节点 ID |');
      for (const image of images)
        expect(await readFile(path.join(out, image), 'utf8')).toContain('<svg');
      const material = validateProject(
        JSON.parse(await readFile(path.join(out, 'project.json'), 'utf8')),
      );
      expect(material.diagrams).toHaveLength(3);
      expect(material.sources.every((s) => !s.content)).toBe(true);
      expect((await readdir(out)).sort()).toEqual([
        'diagrams',
        'experiments.json',
        'guide.md',
        'project.json',
        'verification.json',
      ]);
      await writeFile(path.join(out, 'keep.txt'), 'USER MATERIAL');
      await expect(writeGuide(project(), out)).rejects.toThrow('已存在');
      expect(await readFile(path.join(out, 'keep.txt'), 'utf8')).toBe('USER MATERIAL');
      const bad = project();
      bad.diagrams[0].sourceIds = ['missing'];
      await expect(writeGuide(bad, path.join(dir, 'bad'))).rejects.toThrow('不存在');
      expect(await readdir(dir)).toEqual(['guide']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
