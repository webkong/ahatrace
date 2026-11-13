import { describe, expect, it } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { describeScope, scopeProject } from '../src/core/delivery';
import { diagramSourceRefs } from '../src/core/evidence';
import { writeGuide, checkGuide } from '../src/node/guide';

const project = () => validateProject(structuredClone(fixture));
const scope = { kind: 'concept', id: 'singleflight' } as const;

describe('局部图文交付', () => {
  it('仅图内对象关联时保留整图、步骤与证据，移除范围外可选链接', () => {
    const p = project();
    p.diagrams = [p.diagrams[0]];
    const d = p.diagrams[0];
    d.nodeIds = [];
    d.conceptIds = [];
    const selectedId = 'file:cache.ts';
    d.nodes.forEach((n, i) => {
      n.projectNodeId = i === 0 ? selectedId : i === 1 ? 'file:main.ts' : undefined;
    });
    const original = JSON.stringify(p);
    const selected = scopeProject(p, { kind: 'path', nodeIds: [selectedId] });
    expect(selected.diagrams).toHaveLength(1);
    const result = selected.diagrams[0];
    expect(result.nodes.map((n) => [n.id, n.label])).toEqual(d.nodes.map((n) => [n.id, n.label]));
    expect(result.edges).toEqual(d.edges);
    expect(result.steps).toEqual(d.steps);
    expect(result.nodes.slice(1).every((n) => n.projectNodeId === undefined)).toBe(true);
    expect(diagramSourceRefs(result)).toEqual(diagramSourceRefs(d));
    for (const ref of diagramSourceRefs(d))
      expect(selected.sources.some((s) => s.id === ref.sourceId)).toBe(true);
    expect(JSON.stringify(p)).toBe(original);
    expect(scopeProject(p, { kind: 'path', nodeIds: ['file:retry.ts'] }).diagrams).toHaveLength(0);
    d.nodeIds = [selectedId, 'file:main.ts'];
    expect(scopeProject(p, { kind: 'path', nodeIds: [selectedId] }).diagrams).toHaveLength(0);
  });

  it('覆盖报告描述实际保留和省略，不包含正文；知识点前置仍保留', () => {
    const p = project();
    p.concepts.find((c) => c.id === scope.id)!.prerequisites = ['retry'];
    const selected = scopeProject(p, scope);
    const report = describeScope(p, selected, scope);
    expect(report.kind).toBe('concept');
    expect(report.conceptId).toBe(scope.id);
    expect(report.concepts.includedIds).toEqual(['singleflight', 'retry']);
    expect(report.diagrams.includedIds).toHaveLength(2);
    expect(report.diagrams.omittedIds).toEqual([p.diagrams[0].id]);
    expect(report.nodes.includedIds).toEqual(selected.nodes.map((n) => n.id));
    expect(report.sources.omittedIds.length).toBeGreaterThan(0);
    expect(JSON.stringify(report)).not.toContain('content');
  });

  it('按知识点默认 focused，图文与指纹绑定范围清单，篡改和缺清单会失败', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-scoped-'));
    try {
      const p = project(),
        original = JSON.stringify(p);
      const out = path.join(dir, 'guide');
      const result = await writeGuide(p, out, { scope });
      expect(result.diagrams).toBe(2);
      expect(result.receipt.stages.find((s) => s.id === 'scope')?.status).toBe('passed');
      expect((await checkGuide(out)).ok).toBe(true);
      const selected = validateProject(
        JSON.parse(await readFile(path.join(out, 'project.json'), 'utf8')),
      );
      expect(selected.sources.every((s) => !s.content)).toBe(true);
      expect(selected.concepts.map((c) => c.id)).toEqual(['singleflight']);
      const report = JSON.parse(await readFile(path.join(out, 'scope.json'), 'utf8'));
      expect(report.mode).toBe('focused');
      expect(report.sources.includedIds).toEqual(selected.sources.map((s) => s.id));
      expect(await readFile(path.join(out, 'guide.md'), 'utf8')).toContain(
        '[scope.json](scope.json)',
      );
      const receiptPath = path.join(out, 'verification.json');
      const receiptText = await readFile(receiptPath, 'utf8');
      const receipt = JSON.parse(receiptText);
      receipt.artifacts = receipt.artifacts.filter(
        (a: { path: string }) => a.path !== 'scope.json',
      );
      await writeFile(receiptPath, JSON.stringify(receipt));
      await expect(checkGuide(out)).rejects.toThrow('缺少必要文件');
      await writeFile(receiptPath, receiptText);
      await writeFile(path.join(out, 'scope.json'), '{}');
      await expect(checkGuide(out)).rejects.toThrow('收据不一致');
      await expect(writeGuide(p, out, { scope })).rejects.toThrow('已存在');
      expect(JSON.stringify(p)).toBe(original);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('局部来源核验忽略范围外漂移，但保留图解依赖的来源仍会阻断', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-scoped-evidence-'));
    try {
      const p = project(),
        repoRoot = path.join(dir, 'repo');
      await cp('examples/cache-service', repoRoot, { recursive: true });
      await writeFile(path.join(repoRoot, 'ttl.ts'), '// unrelated drift\n');
      const out = path.join(dir, 'selected');
      await writeGuide(p, out, { scope, repoRoot });
      const receipt = JSON.parse(await readFile(path.join(out, 'verification.json'), 'utf8'));
      expect(
        receipt.sources.every(
          (s: { path: string; status: string }) => s.path !== 'ttl.ts' && s.status === 'current',
        ),
      ).toBe(true);
      await writeFile(path.join(repoRoot, 'database.ts'), '// referenced diagram source drift\n');
      await expect(writeGuide(p, path.join(dir, 'stale'), { scope, repoRoot })).rejects.toThrow(
        '[evidence]',
      );
      await expect(access(path.join(dir, 'stale'))).rejects.toThrow();
      await expect(writeGuide(p, path.join(dir, 'whole'), { repoRoot })).rejects.toThrow(
        '[evidence]',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('局部不能绕过三图、来源根目录或完整输入契约，无图时明确失败', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-scoped-errors-'));
    try {
      const p = project();
      await expect(
        writeGuide(p, path.join(dir, 'strict'), { scope, mode: 'project' }),
      ).rejects.toThrow('架构');
      await expect(
        writeGuide(p, path.join(dir, 'root'), { scope, renderCheck: true }),
      ).rejects.toThrow('--repo-root');
      await expect(
        writeGuide(p, path.join(dir, 'no-diagram'), { scope: { kind: 'concept', id: 'retry' } }),
      ).rejects.toThrow('缺少图解');
      await expect(
        writeGuide(p, path.join(dir, 'bad-mode'), { scope, mode: '' as 'focused' }),
      ).rejects.toThrow('mode');
      p.nodes.at(-1)!.sourceIds = ['missing'];
      await expect(writeGuide(p, path.join(dir, 'bad-input'), { scope })).rejects.toThrow('不存在');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('按节点导出共享相同图解选择，显式开启才附带所选来源正文', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-scoped-source-'));
    try {
      const p = project();
      const nodeScope = { kind: 'path', nodeIds: ['file:cache.ts'] } as const;
      const out = path.join(dir, 'package');
      await writeGuide(p, out, {
        scope: { ...nodeScope, nodeIds: [...nodeScope.nodeIds] },
        includeSource: true,
      });
      const selected = validateProject(
        JSON.parse(await readFile(path.join(out, 'project.json'), 'utf8')),
      );
      expect(selected.diagrams).toHaveLength(2);
      expect(
        selected.sources.every((s) => s.content === p.sources.find((r) => r.id === s.id)!.content),
      ).toBe(true);
      expect(selected.sources.some((s) => s.path === 'ttl.ts')).toBe(false);
      const report = JSON.parse(await readFile(path.join(out, 'scope.json'), 'utf8'));
      expect(report.requestedNodeIds).toEqual(['file:cache.ts']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
