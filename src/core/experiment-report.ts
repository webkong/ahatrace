import { experimentKinds, type Project } from './project';
import { runExperiment } from './simulation';
import { guideContentLines } from './guide-references';

const comparisons = {
  singleflight: {
    question: '同 Key 并发未命中时，合并在途任务改变了什么？',
    changedParameter: 'enabled',
    baseline: { concurrency: 12, duration: 120, enabled: false },
    comparison: { concurrency: 12, duration: 120, enabled: true },
  },
  retry: {
    question: '响应超时后重试，服务端幂等去重改变了什么？',
    changedParameter: 'idempotent',
    baseline: { attempts: 3, timeout: 200, latency: 450, idempotent: false },
    comparison: { attempts: 3, timeout: 200, latency: 450, idempotent: true },
  },
  ttl: {
    question: '固定种子下，TTL 抖动改变峰值还是总回源量？',
    changedParameter: 'jitter',
    baseline: { keys: 200, jitter: 0, seed: 42 },
    comparison: { keys: 200, jitter: 10, seed: 42 },
  },
} as const;

/** Fixed teaching comparisons, explicitly selected by retained concepts' experiment bindings. */
export function createExperimentReport(project: Project) {
  return {
    schemaVersion: 1 as const,
    projectId: project.id,
    revision: project.revision,
    basis: 'deterministic-teaching-model' as const,
    comparisons: experimentKinds.flatMap((kind) => {
      const conceptIds = project.concepts.filter((c) => c.experiment === kind).map((c) => c.id);
      if (!conceptIds.length) return [];
      const preset = comparisons[kind];
      return [
        {
          kind,
          conceptIds,
          question: preset.question,
          changedParameter: preset.changedParameter,
          baseline: runExperiment(kind, preset.baseline),
          comparison: runExperiment(kind, preset.comparison),
        },
      ];
    }),
  };
}
export type ExperimentReport = ReturnType<typeof createExperimentReport>;

// Compare the complete bounded result, ignoring only JSON object-key order.
function sameJSON(input: unknown, expected: unknown): boolean {
  if (input === expected) return true;
  if (Array.isArray(expected))
    return (
      Array.isArray(input) &&
      input.length === expected.length &&
      expected.every((value, i) => sameJSON(input[i], value))
    );
  if (expected && typeof expected === 'object') {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
    const actual = input as Record<string, unknown>;
    const entries = Object.entries(expected);
    return (
      Object.keys(actual).length === entries.length &&
      entries.every(([key, value]) => Object.hasOwn(actual, key) && sameJSON(actual[key], value))
    );
  }
  return false;
}

/** No uploaded scripts or supplied result fields are executed. Recompute with the installed models. */
export function validateExperimentReport(input: unknown, project: Project): ExperimentReport {
  const expected = createExperimentReport(project);
  if (!expected.comparisons.length) throw new Error('当前材料没有关联内置实验，不应附带实验报告');
  if (!sameJSON(input, expected))
    throw new Error('实验报告与当前材料或内置模型复算不一致；请核对版本后重新生成');
  return expected;
}

const inline = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]|]/g, '\\$&')
    .replace(/[\r\n]+/g, ' ');

/** Visible parameters and all assumptions travel with the numbers, not just a JSON download. */
export function renderExperimentReport(report: ExperimentReport): string {
  if (!report.comparisons.length) return '';
  const lines = [
    '## 机制验证：可重复模型对照',
    '以下结果由内置确定性教学模型计算，未执行目标项目，不是项目测试结果、生产性能数据或语义证明。A/B 仅改变一个参数，其他参数保持一致。',
    '完整参数、时间帧、指标与假设见 [experiments.json](experiments.json)。',
  ];
  for (const entry of report.comparisons) {
    lines.push(
      `### ${entry.question}`,
      `关联知识点：${entry.conceptIds.map(inline).join('、')}。模型：${entry.kind}；唯一改变参数：${entry.changedParameter}。`,
      `参数 A：\`${JSON.stringify(entry.baseline.parameters)}\`。`,
      `参数 B：\`${JSON.stringify(entry.comparison.parameters)}\`。`,
      [
        '| 指标 | A | B |',
        '| --- | --- | --- |',
        ...entry.baseline.metrics.map((metric, i) => {
          const other = entry.comparison.metrics[i];
          return `| ${inline(metric.label)} | ${inline(`${metric.value} ${metric.unit}`.trim())} | ${inline(`${other.value} ${other.unit}`.trim())} |`;
        }),
      ].join('\n'),
      `A：${entry.baseline.summary}`,
      `B：${entry.comparison.summary}`,
      '模型假设与反例边界：',
      ...[...new Set([...entry.baseline.assumptions, ...entry.comparison.assumptions])].map(
        (a) => `- ${a}`,
      ),
      '复算：将 &lt;runner&gt; 替换为已安装 Skill 中 scripts/ahatrace.mjs 的绝对路径，在目标项目目录执行。',
      '```bash\n' +
        `node "<runner>" simulate ${entry.kind} --params '${JSON.stringify(entry.baseline.parameters)}'\n` +
        `node "<runner>" simulate ${entry.kind} --params '${JSON.stringify(entry.comparison.parameters)}'\n` +
        '```',
    );
  }
  return lines.join('\n\n') + '\n';
}

/** Check the controlled visible result section as well as its JSON artifact link. */
export function validateExperimentGuide(report: ExperimentReport, markdown: string) {
  const normalized = (value: string) =>
    [...guideContentLines(value)]
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');
  if (!normalized(markdown).includes(normalized(renderExperimentReport(report))))
    throw new Error('指南缺少一致的模型对照参数、指标或假设');
}
