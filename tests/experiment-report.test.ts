import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { tmpdir } from 'node:os';
import fixture from '../examples/cache-project.ahatrace.json';
import { validateProject } from '../src/core/project';
import { scopeProject } from '../src/core/delivery';
import { runExperiment } from '../src/core/simulation';
import {
  createExperimentReport,
  validateExperimentReport,
  renderExperimentReport,
  validateExperimentGuide,
} from '../src/core/experiment-report';
import { writeGuide, checkGuide } from '../src/node/guide';

const project = () => validateProject(structuredClone(fixture));
const scope = { kind: 'concept', id: 'singleflight' } as const;

describe('确定性实验对照', () => {
  it('每组只改变一个参数，结果与独立 simulate 相同，种子与假设均保留', () => {
    const p = project(),
      original = JSON.stringify(p);
    const report = createExperimentReport(p);
    expect(report.comparisons.map((e) => e.kind)).toEqual(['singleflight', 'retry', 'ttl']);
    for (const e of report.comparisons) {
      const a = e.baseline.parameters as Record<string, unknown>;
      const b = e.comparison.parameters as Record<string, unknown>;
      expect(Object.keys(a).filter((key) => a[key] !== b[key])).toEqual([e.changedParameter]);
      expect(e.baseline).toEqual(runExperiment(e.kind, a));
      expect(e.comparison).toEqual(runExperiment(e.kind, b));
      expect(e.baseline.assumptions.length).toBeGreaterThan(0);
    }
    const [single, retry, ttl] = report.comparisons;
    expect(single.baseline.metrics[0].value).toBe('12');
    expect(single.comparison.metrics[0].value).toBe('1');
    expect(single.baseline.frames.at(-1)!.label).toContain('分别完成回源');
    expect(single.comparison.frames.at(-1)!.label).toContain('共享结果');
    expect(retry.baseline.metrics[1].value).toBe('3');
    expect(retry.comparison.metrics[1].value).toBe('1');
    expect(ttl.baseline.metrics[1].value).toBe(ttl.comparison.metrics[1].value);
    expect(Number(ttl.comparison.metrics[0].value)).toBeLessThan(
      Number(ttl.baseline.metrics[0].value),
    );
    expect(createExperimentReport(p)).toEqual(report);
    expect(JSON.stringify(p)).toBe(original);
    expect(JSON.stringify(report)).not.toContain('sourceIds');
  });

  it('同模型共用一组对照，局部包只携带保留知识点的实验', () => {
    const p = project();
    p.concepts.push({ ...structuredClone(p.concepts[0]), id: 'another-single', questions: [] });
    const report = createExperimentReport(p);
    expect(report.comparisons).toHaveLength(3);
    expect(report.comparisons[0].conceptIds).toEqual(['singleflight', 'another-single']);
    const local = createExperimentReport(scopeProject(p, scope));
    expect(local.comparisons).toHaveLength(1);
    expect(local.comparisons[0].conceptIds).toEqual(['singleflight']);
    p.concepts.forEach((c) => {
      delete c.experiment;
    });
    expect(createExperimentReport(p).comparisons).toEqual([]);
    expect(() => validateExperimentReport(report, p)).toThrow('没有关联内置实验');
  });

  it('复算检查不受 JSON 对象键顺序影响', () => {
    const p = project(),
      report = createExperimentReport(p);
    const reordered = JSON.parse(
      JSON.stringify(report, (_key, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).reverse())
          : value,
      ),
    );
    expect(validateExperimentReport(reordered, p)).toEqual(report);
  });

  it.each([
    'identity',
    'revision',
    'binding',
    'parameter',
    'metric',
    'frame',
    'assumption',
    'summary',
    'script',
  ])('拒绝错误的 %s，不把上传结果当成已验证数据', (field) => {
    const p = project(),
      report = createExperimentReport(p);
    const input = JSON.parse(JSON.stringify(report));
    const e = input.comparisons[0];
    if (field === 'identity') input.projectId = 'wrong-project';
    if (field === 'revision') input.revision = 'wrong-revision';
    if (field === 'binding') e.conceptIds = ['wrong-concept'];
    if (field === 'parameter') e.comparison.parameters.duration++;
    if (field === 'metric') e.comparison.metrics[0].value = '0';
    if (field === 'frame') e.comparison.frames[0].database = 100;
    if (field === 'assumption') e.comparison.assumptions = [];
    if (field === 'summary') e.comparison.summary = '生产性能已经验证';
    if (field === 'script') e.script = 'throw new Error("must not execute")';
    expect(() => validateExperimentReport(input, p)).toThrow('复算不一致');
  });

  it('指南保留所有参数、数值和假设，围栏中的结果不能冒充正文', () => {
    const report = createExperimentReport(project()),
      md = renderExperimentReport(report);
    expect(md).toContain('未执行目标项目');
    expect(md).toContain('[experiments.json](experiments.json)');
    for (const e of report.comparisons) {
      expect(md).toContain(JSON.stringify(e.baseline.parameters));
      expect(md).toContain(JSON.stringify(e.comparison.parameters));
      for (const assumption of e.baseline.assumptions) expect(md).toContain(assumption);
    }
    expect(() => validateExperimentGuide(report, md)).not.toThrow();
    expect(() => validateExperimentGuide(report, md.replace('12 次', '999 次'))).toThrow(
      '指南缺少一致',
    );
    expect(() => validateExperimentGuide(report, '````markdown\n' + md + '\n````')).toThrow(
      '指南缺少一致',
    );
    expect(() =>
      validateExperimentGuide(
        report,
        md.replace(report.comparisons[0].baseline.assumptions[0], ''),
      ),
    ).toThrow('指南缺少一致');
  });
});

describe('实验随图文包交付', () => {
  it('局部报告进入收据并与指南绑定；改写后重算指纹仍检测不一致', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ahatrace-experiment-'));
    try {
      const out = path.join(directory, 'package');
      await writeGuide(project(), out, { scope });
      const receiptPath = path.join(out, 'verification.json');
      const receiptText = await readFile(receiptPath, 'utf8');
      const reportPath = path.join(out, 'experiments.json');
      const reportText = await readFile(reportPath, 'utf8');
      const mdPath = path.join(out, 'guide.md');
      const mdText = await readFile(mdPath, 'utf8');
      const report = JSON.parse(reportText);
      expect(report.comparisons).toHaveLength(1);
      expect(report.comparisons[0].conceptIds).toEqual(['singleflight']);
      expect(
        JSON.parse(receiptText).stages.find((s: { id: string }) => s.id === 'experiments').status,
      ).toBe('passed');
      expect((await checkGuide(out)).ok).toBe(true);
      for (const file of ['experiments.json', 'guide.md']) {
        const content =
          file === 'guide.md'
            ? mdText.replace('12 次', '999 次')
            : reportText.replace('"value": "12"', '"value": "999"');
        const receipt = JSON.parse(receiptText);
        receipt.artifacts.find((a: { path: string }) => a.path === file).sha256 = createHash(
          'sha256',
        )
          .update(content)
          .digest('hex');
        await writeFile(path.join(out, file), content);
        await writeFile(receiptPath, JSON.stringify(receipt));
        await expect(checkGuide(out)).rejects.toThrow(
          file === 'guide.md' ? '指南缺少一致' : '复算不一致',
        );
        await writeFile(path.join(out, file), file === 'guide.md' ? mdText : reportText);
        await writeFile(receiptPath, receiptText);
      }
      const receipt = JSON.parse(receiptText);
      receipt.artifacts = receipt.artifacts.filter(
        (a: { path: string }) => a.path !== 'experiments.json',
      );
      receipt.stages = receipt.stages.filter((s: { id: string }) => s.id !== 'experiments');
      await writeFile(receiptPath, JSON.stringify(receipt));
      await rm(reportPath);
      await expect(checkGuide(out)).rejects.toThrow('实验报告未纳入交付收据');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('没有实验绑定时不生成报告、不补造结果，其他图文与旧包可独立使用', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ahatrace-no-experiment-'));
    try {
      const p = project();
      p.concepts.forEach((c) => {
        delete c.experiment;
      });
      const out = path.join(directory, 'package');
      const result = await writeGuide(p, out);
      expect(result.receipt.stages.find((s) => s.id === 'experiments')?.status).toBe('skipped');
      await expect(access(path.join(out, 'experiments.json'))).rejects.toThrow();
      expect(await readFile(path.join(out, 'guide.md'), 'utf8')).not.toContain('## 机制验证');
      expect((await checkGuide(out)).ok).toBe(true);
      // Simulate a package made before experiment reports were part of delivery.
      const receiptPath = path.join(out, 'verification.json');
      const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
      receipt.stages = receipt.stages.filter((s: { id: string }) => s.id !== 'experiments');
      await writeFile(receiptPath, JSON.stringify(receipt));
      expect((await checkGuide(out)).ok).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
