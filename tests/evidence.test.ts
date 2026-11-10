import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, readFile, rm, symlink, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { tmpdir } from 'node:os';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { importProject } from '../src/core/importers';
import { buildReadingPlan } from '../src/core/reading-plan';
import { projectContext } from '../src/core/context';
import { scopeProject } from '../src/core/delivery';
import { renderMarkdown } from '../src/core/markdown';
import { verifySources } from '../src/node/evidence';
import { writeGuide, checkGuide } from '../src/node/guide';
import { toArchify } from '../src/node/archify';
import { findPath } from '../src/core/graph';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const project = () => validateProject(structuredClone(fixture));

describe('上游数据保真', () => {
  it('Graphify 保留旧方向、歧义、原因、位置与原关系元数据；未知字段公开诊断', () => {
    const p = importProject({
      nodes: [
        { id: 'a', label: 'API', source_file: 'api.ts', source_location: 'L42-L50', custom: 'x' },
        { id: 'b', label: 'DB' },
      ],
      edges: [
        {
          id: 'original-edge',
          source: 'a',
          target: 'b',
          _src: 'b',
          _tgt: 'a',
          confidence: 'Ambiguous',
          description: '上游摘要',
          label: '可能调用',
          rationale: '两种绑定均可能',
          weight: 0.4,
          source_file: 'api.ts',
          source_location: 'L45',
          direction: 'bidirectional',
        },
      ],
    });
    expect(p.edges[0]).toMatchObject({
      originalId: 'original-edge',
      source: 'n:1',
      target: 'n:0',
      evidence: 'ambiguous',
      originalEvidence: 'Ambiguous',
      explanation: '上游摘要',
      rationale: '两种绑定均可能',
      label: '可能调用',
      weight: 0.4,
      direction: 'bidirectional',
    });
    expect(p.nodes[0].sourceRefs).toEqual([{ sourceId: 'source:0', line: 42, endLine: 50 }]);
    expect(p.edges[0].sourceRefs).toEqual([{ sourceId: 'source:0', line: 45 }]);
    expect(p.warnings.some((w) => w.includes('nodes.custom'))).toBe(true);
    expect(renderMarkdown(p)).toContain('歧义');
    expect(findPath(p, 'n:0', 'n:1')).toEqual(['n:0', 'n:1']);
    const undirected = importProject({
      directed: false,
      nodes: [{ id: 'a' }, { id: 'b' }],
      edges: [{ source: 'a', target: 'b' }],
    });
    expect(findPath(undirected, 'n:1', 'n:0')).toEqual(['n:1', 'n:0']);
  });
  it('UA 保留导览排序、语言课、标签与语言说明；绝对路径不冒充本地快照', () => {
    const p = importProject({
      project: { name: 'UA' },
      nodes: [
        { id: 'a', name: 'main', filePath: '/tmp/main.ts', tags: ['entry'], languageNotes: '闭包' },
      ],
      tour: [
        { order: 2, title: '后读', nodeIds: ['a'], languageLesson: 'Promise 与异常' },
        { order: 1, title: '先读', nodeIds: ['a'] },
      ],
    });
    expect(p.tour.map((t) => t.title)).toEqual(['先读', '后读']);
    expect(p.tour[1].languageLesson).toBe('Promise 与异常');
    expect(p.nodes[0]).toMatchObject({ tags: ['entry'], languageNotes: '闭包' });
    expect(p.sources[0]).toMatchObject({ originalPath: '/tmp/main.ts', content: '', hash: '' });
  });
  it('拒绝半对方向标记、悬空引用和伪造相对来源路径', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }];
    expect(() =>
      importProject({ nodes, edges: [{ source: 'a', target: 'b', _src: 'b' }] }),
    ).toThrow('方向标记不完整');
    expect(() => importProject({ nodes, edges: [{ source: 'a', target: 'missing' }] })).toThrow(
      '不存在',
    );
    expect(() => importProject({ nodes: [{ id: 'a', file: '../a.ts' }] })).toThrow('上级目录');
  });
});

describe('精确来源与阅读计划', () => {
  it('来源独立于粗粒度 sourceIds，在范围导出、上下文及 Markdown 中保留', () => {
    const p = project(),
      s = p.sources.find((s) => s.path === 'retry.ts')!;
    p.diagrams[0].steps = [
      {
        id: 'entry',
        title: '请求入口',
        body: '从已核对的范围开始',
        nodeIds: ['entry'],
        sourceRefs: [{ sourceId: s.id, line: 3, endLine: 8 }],
      },
    ];
    const c = projectContext(validateProject(p), { nodeIds: ['file:main.ts'] });
    expect(c.sources.some((x) => x.id === s.id)).toBe(true);
    const scoped = scopeProject(p, { kind: 'project' });
    expect(scoped.sources.some((x) => x.id === s.id)).toBe(true);
    expect(
      renderMarkdown(
        scoped,
        Object.fromEntries(p.diagrams.map((d) => [d.id, `diagrams/${d.id}.svg`])),
      ),
    ).toContain('retry.ts:3–8');
    p.diagrams[0].steps[0].sourceRefs![0].sourceId = 'missing';
    expect(() => validateProject(p)).toThrow('不存在');
    expect(() =>
      validateProject({ ...project(), sources: [{ ...s, startLine: 9, endLine: 2 }] }),
    ).toThrow('结束行');
  });
  it('入口依赖决定先读 main，熟练读者按职责层聚合，说明启发式边界', () => {
    const p = project();
    const a = buildReadingPlan(p, { task: '理解缓存', audience: 'newcomer' });
    const b = buildReadingPlan(p, {
      task: '理解缓存',
      audience: 'experienced',
      known: '已熟悉 JS',
    });
    expect(a.steps[0].nodeIds).toEqual(['file:main.ts']);
    expect(a.steps[1].nodeIds).toEqual(['file:api.ts']);
    expect(b.steps[0].nodeIds.length).toBeGreaterThan(1);
    expect(b.steps[0].description).toContain('已熟悉 JS');
    expect(a.note).toContain('不是运行轨迹');
  });
  it('原生图型转换使用四种专用编译契约，不将 comparison 静默降级', () => {
    for (const d of project().diagrams) expect(toArchify(d).meta.locale).toBe('zh-CN');
    const d = project().diagrams[0];
    d.kind = 'state';
    expect(() => toArchify(d)).toThrow('不能丢弃边界');
    d.groups = [];
    d.nodes[0].stateRole = 'initial';
    d.nodes.at(-1)!.stateRole = 'final';
    expect(toArchify(d).diagram_type).toBe('lifecycle');
    expect(toArchify(d)).toMatchObject({
      states: expect.arrayContaining([
        {
          id: d.nodes.at(-1)!.id,
          label: d.nodes.at(-1)!.label,
          sublabel: d.nodes.at(-1)!.detail,
          type: 'neutral',
        },
      ]),
    });
    d.kind = 'comparison';
    expect(() => toArchify(d)).toThrow('不能静默换图型');
  });
});

describe('真实文件核验和成品收据', () => {
  it('当前→过期时返回受影响对象；缺 hash、片段、空文件及越界分开处理', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-source-'));
    try {
      const p = project();
      p.sources = [
        {
          id: 's',
          path: 'a.ts',
          language: 'ts',
          content: '',
          hash: hash('a\nb\nc\n'),
          startLine: 1,
          hashScope: 'file',
        },
      ];
      p.nodes = [
        {
          id: 'a',
          label: 'a',
          kind: 'file',
          layer: 'x',
          summary: '',
          sourceIds: ['s'],
          sourceRefs: [{ sourceId: 's', line: 2, endLine: 3 }],
          conceptIds: [],
        },
      ];
      p.edges = [];
      p.concepts = [];
      p.tour = [];
      p.diagrams = [];
      await writeFile(path.join(dir, 'a.ts'), 'a\nb\nc\n');
      expect((await verifySources(p, dir))[0].status).toBe('current');
      await writeFile(path.join(dir, 'a.ts'), 'a\nB\nc\n');
      expect((await verifySources(p, dir))[0]).toMatchObject({
        status: 'stale',
        affected: ['node:a'],
      });
      p.sources[0].hash = '';
      expect((await verifySources(p, dir))[0].status).toBe('unverified');
      Object.assign(p.sources[0], {
        hash: hash('B\nc\n'),
        hashScope: 'excerpt',
        startLine: 2,
        endLine: 3,
      });
      expect((await verifySources(p, dir))[0].status).toBe('current');
      p.nodes[0].sourceRefs![0].line = 1;
      expect((await verifySources(p, dir))[0].status).toBe('unverified');
      p.nodes[0].sourceRefs![0].line = 2;
      delete p.sources[0].endLine;
      expect((await verifySources(p, dir))[0].status).toBe('unverified');
      await writeFile(path.join(dir, 'a.ts'), '');
      expect((await verifySources(p, dir))[0].status).toBe('stale');
      await symlink(path.resolve('examples/cache-service/main.ts'), path.join(dir, 'escape'));
      p.sources[0].path = 'escape';
      expect((await verifySources(p, dir))[0]).toMatchObject({
        status: 'stale',
        reason: expect.stringContaining('边界'),
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('兼容交付明确跳过浏览器；篡改会失败且过期来源不发布', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ahatrace-finalize-'));
    try {
      const p = project(),
        root = path.resolve('examples/cache-service');
      const out = path.join(dir, 'guide');
      const result = await writeGuide(p, out, { repoRoot: root });
      expect(result.receipt.stages.find((s) => s.id === 'browser')?.status).toBe('skipped');
      expect((await checkGuide(out)).ok).toBe(true);
      await writeFile(path.join(out, 'guide.md'), 'changed');
      await expect(checkGuide(out)).rejects.toThrow('收据不一致');
      await expect(writeGuide(p, out, { repoRoot: root })).rejects.toThrow('已存在');
      p.sources[0].hash = '0'.repeat(64);
      await expect(
        writeGuide(p, path.join(dir, 'stale'), { repoRoot: root, renderCheck: true }),
      ).rejects.toThrow('[evidence]');
      expect(await readdir(dir)).toEqual(['guide']);
      const receipt = JSON.parse(await readFile(path.join(out, 'verification.json'), 'utf8'));
      expect(receipt.visualReview).toBe('not-requested');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 20000);
});
