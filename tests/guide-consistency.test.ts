import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { describeScope, scopeProject } from '../src/core/delivery';
import { diagramFilename } from '../src/core/diagram-schema';
import { diagramImage, validateGuideReferences } from '../src/core/guide-references';
import { renderMarkdown } from '../src/core/markdown';
import { validateScopeReport } from '../src/core/scope-report';
import { checkGuide, writeGuide } from '../src/node/guide';

const project = () => validateProject(structuredClone(fixture));
const scope = { kind: 'concept', id: 'singleflight' } as const;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
async function rewriteArtifact(directory: string, filename: string, content: string) {
  await writeFile(path.join(directory, filename), content);
  const receiptPath = path.join(directory, 'verification.json');
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  receipt.artifacts.find((a: { path: string }) => a.path === filename).sha256 = hash(content);
  await writeFile(receiptPath, JSON.stringify(receipt));
}

describe('图文引用一致性', () => {
  it('特殊标题保持在图片 alt 中，SVG 与 PNG 均可引用', () => {
    const p = project();
    const title = '缓存 [key]\\path\n与 <读写> & 返回';
    p.diagrams[0].title = title;
    for (const extension of ['svg', 'png']) {
      const files = Object.fromEntries(
        p.diagrams.map((d, i) => [
          d.id,
          `diagrams/${diagramFilename(d, i).replace('.svg', `.${extension}`)}`,
        ]),
      );
      const md = renderMarkdown(p, files);
      expect(md).toContain(
        `![缓存 \\[key\\]\\\\path 与 &lt;读写&gt; &amp; 返回](${files[p.diagrams[0].id]})`,
      );
      expect(() => validateGuideReferences(p, md, Object.values(files))).not.toThrow();
    }
  });

  it.each(['```markdown', '````', '~~~markdown', '<!--'])(
    '不把 %s 内的图片语法当成配图',
    (opening) => {
      const p = project();
      const files = p.diagrams.map((d, i) => `diagrams/${diagramFilename(d, i)}`);
      const images = p.diagrams.map((d, i) => diagramImage(d.title, files[i])).join('\n');
      const closing =
        opening === '<!--' ? '-->' : opening.startsWith('~') ? '~~~' : opening.match(/^`+/)![0];
      expect(() => validateGuideReferences(p, `${opening}\n${images}\n${closing}`, files)).toThrow(
        '缺少独立图片引用',
      );
      expect(() =>
        validateGuideReferences(p, `${opening}\n${images}\n${closing}\n${images}`, files),
      ).not.toThrow();
    },
  );

  it('错误路径和未登记图片不会通过，即使另一种格式仍在收据', () => {
    const p = project();
    const files = p.diagrams.map((d, i) => `diagrams/${diagramFilename(d, i)}`);
    const md = p.diagrams.map((d, i) => diagramImage(d.title, files[i])).join('\n');
    expect(() =>
      validateGuideReferences(p, md.replace(files[0], files[0].replace('.svg', '.png')), files),
    ).toThrow('未纳入交付收据');
    expect(() =>
      validateGuideReferences(p, md.replace(files[0], 'diagrams/wrong.svg'), files),
    ).toThrow('未知图解');
    expect(() => validateGuideReferences(p, md.replace(/^!\[/, '['), files)).toThrow(
      '缺少独立图片引用',
    );
    expect(() => validateGuideReferences(p, md.replace(/^!\[/, '![[broken'), files)).toThrow(
      '缺少独立图片引用',
    );
  });

  it('删除 PNG 并删除收据条目后，实际指南引用仍使复核失败', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-guide-png-'));
    try {
      const out = path.join(dir, 'package');
      await writeGuide(project(), out, { scope });
      const receiptPath = path.join(out, 'verification.json');
      const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
      const svg = receipt.artifacts.find((a: { path: string }) => a.path.endsWith('.svg')).path;
      const png = svg.replace('.svg', '.png');
      // This consistency test does not claim to validate PNG bytes; the browser suite uses real PNGs.
      await cp(path.join(out, svg), path.join(out, png));
      receipt.artifacts.push({
        path: png,
        sha256: hash(await readFile(path.join(out, png), 'utf8')),
      });
      await writeFile(receiptPath, JSON.stringify(receipt));
      const md = (await readFile(path.join(out, 'guide.md'), 'utf8')).replace(svg, png);
      await rewriteArtifact(out, 'guide.md', md);
      expect((await checkGuide(out)).ok).toBe(true);
      await rm(path.join(out, png));
      const updated = JSON.parse(await readFile(receiptPath, 'utf8'));
      updated.artifacts = updated.artifacts.filter((a: { path: string }) => a.path !== png);
      await writeFile(receiptPath, JSON.stringify(updated));
      await expect(checkGuide(out)).rejects.toThrow('未纳入交付收据');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('改写指南并重算收据不能掩盖缺图或仅代码块引用；旧整包仍兼容', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-guide-links-'));
    try {
      const out = path.join(dir, 'package');
      await writeGuide(project(), out);
      expect((await checkGuide(out)).ok).toBe(true);
      const md = await readFile(path.join(out, 'guide.md'), 'utf8');
      for (const changed of [
        md.replace(/^!\[.*\]\(.*\)$/gm, ''),
        `\`\`\`markdown\n${md}\n\`\`\``,
      ]) {
        await rewriteArtifact(out, 'guide.md', changed);
        await expect(checkGuide(out)).rejects.toThrow('缺少独立图片引用');
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('范围清单一致性', () => {
  const material = () => {
    const p = project(),
      selected = scopeProject(p, scope);
    return { selected, report: { ...describeScope(p, selected, scope), mode: 'focused' } };
  };

  it('知识点和去重节点清单有效，ID 顺序不改变覆盖集合', () => {
    const { selected, report } = material();
    report.sources.includedIds.reverse();
    expect(() => validateScopeReport(report, selected)).not.toThrow();
    const p = project(),
      pathScope = { kind: 'path', nodeIds: ['file:cache.ts', 'file:cache.ts'] } as const;
    const chosen = scopeProject(p, { ...pathScope, nodeIds: [...pathScope.nodeIds] });
    expect(() =>
      validateScopeReport(
        {
          ...describeScope(p, chosen, { ...pathScope, nodeIds: [...pathScope.nodeIds] }),
          mode: 'focused',
        },
        chosen,
      ),
    ).not.toThrow();
  });

  it.each(['nodes', 'edges', 'concepts', 'diagrams', 'sources'] as const)(
    '逐项核对 %s，不只检查 JSON 和指纹',
    (key) => {
      const { selected, report } = material();
      report[key].includedIds = ['not-delivered'];
      expect(() => validateScopeReport(report, selected)).toThrow(`${key} 保留 ID 与材料不一致`);
    },
  );

  it('拒绝重复、保留/省略交叉、无效请求、空模式与错误图型要求', () => {
    const { selected, report } = material();
    for (const changed of [
      {
        ...report,
        nodes: {
          ...report.nodes,
          includedIds: [...report.nodes.includedIds, ...report.nodes.includedIds],
        },
      },
      {
        ...report,
        nodes: {
          ...report.nodes,
          omittedIds: [...report.nodes.omittedIds, ...report.nodes.includedIds],
        },
      },
      { ...report, sources: { ...report.sources, omittedIds: ['duplicate', 'duplicate'] } },
    ])
      expect(() => validateScopeReport(changed, selected)).toThrow('重复或保留与省略相交');
    expect(() => validateScopeReport({ ...report, conceptId: 'not-present' }, selected)).toThrow(
      '知识点不存在',
    );
    const { conceptId: _, ...base } = report;
    for (const ids of [
      [],
      ['not-delivered'],
      [...report.nodes.includedIds, ...report.nodes.includedIds],
    ])
      expect(() =>
        validateScopeReport({ ...base, kind: 'path', requestedNodeIds: ids }, selected),
      ).toThrow();
    expect(() => validateScopeReport({ ...report, mode: '' }, selected)).toThrow('范围清单格式');
    expect(() => validateScopeReport({ ...report, mode: 'project' }, selected)).toThrow('架构');
  });

  it('check 对重新计算指纹后的错误清单仍明确失败', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-scope-consistency-'));
    try {
      const out = path.join(dir, 'package');
      await writeGuide(project(), out, { scope });
      const report = JSON.parse(await readFile(path.join(out, 'scope.json'), 'utf8'));
      report.nodes.includedIds = [];
      await rewriteArtifact(out, 'scope.json', JSON.stringify(report));
      await expect(checkGuide(out)).rejects.toThrow('nodes 保留 ID 与材料不一致');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('删去范围文件和收据阶段仍不能留下悬空的指南范围链接', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-scope-link-'));
    try {
      const out = path.join(dir, 'package');
      await writeGuide(project(), out, { scope });
      await rm(path.join(out, 'scope.json'));
      const receiptPath = path.join(out, 'verification.json');
      const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
      receipt.artifacts = receipt.artifacts.filter(
        (a: { path: string }) => a.path !== 'scope.json',
      );
      receipt.stages = receipt.stages.filter((s: { id: string }) => s.id !== 'scope');
      await writeFile(receiptPath, JSON.stringify(receipt));
      await expect(checkGuide(out)).rejects.toThrow('范围清单未纳入交付收据');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
