import type { Project } from './project';
import {
  materialType,
  materialPresentation,
  questionLabel,
  viewLabels,
  audienceLabels,
  basisLabels,
  validationLabels,
} from './presentation';
import { edgeEvidenceLabels, type SourceRef } from './evidence';
import { diagramImage } from './guide-references';
import { renderExperimentReport, type ExperimentReport } from './experiment-report';

const text = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const cell = (value: string) => text(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
function code(value: string, language: string) {
  const runs = value.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
  return `${fence}${language.replace(/[^\w+-]/g, '')}\n${value}\n${fence}`;
}

// 输入是经过范围裁剪的材料；是否含源码由调用方显式选择。
export function renderMarkdown(
  project: Project,
  diagramFiles?: Record<string, string>,
  experiments?: ExperimentReport,
): string {
  const presentation = materialPresentation(materialType(project));
  const cite = (refs: SourceRef[] = []) =>
    refs
      .map((ref) => {
        const s = project.sources.find((s) => s.id === ref.sourceId)!;
        return `${text(s.path)}:${ref.line}${ref.endLine ? `–${ref.endLine}` : ''}`;
      })
      .join('；');
  const lines = [
    `# ${text(project.title)}`,
    text(project.description),
    `材料版本：${text(project.revision)}。${presentation.relationNote}`,
  ];
  if (diagramFiles) {
    for (const role of ['architecture', 'flow', 'mechanism'] as const) {
      const diagrams = project.diagrams.filter((d) => d.role === role);
      if (!diagrams.length) continue;
      lines.push(`## ${presentation.roles[role]}`);
      for (const diagram of diagrams) {
        lines.push(
          `### ${text(diagram.title)}`,
          `**${text(diagram.question)}**`,
          diagramImage(diagram.title, diagramFiles[diagram.id]),
          `**读图结论：${text(diagram.conclusion)}**`,
          text(diagram.explanation),
          `证据类型：${presentation.evidence[diagram.evidence]}。依据：${
            cite(diagram.sourceRefs) ||
            diagram.sourceIds
              .map((id) => {
                const source = project.sources.find((s) => s.id === id)!;
                return `${text(source.path)}:${source.startLine}`;
              })
              .join('；') ||
            presentation.noSource
          }。`,
        );
        for (const [i, step] of (diagram.steps ?? []).entries())
          lines.push(
            `**${i + 1}. ${text(step.title)}**：${text(step.body)}`,
            `图中对象：${step.nodeIds.map((id) => text(diagram.nodes.find((n) => n.id === id)!.label)).join('、')}。${step.sourceRefs?.length ? `依据：${cite(step.sourceRefs)}。` : ''}`,
          );
        const objects = diagram.nodes.filter((n) => n.sourceRefs?.length || n.projectNodeId);
        if (objects.length)
          lines.push(
            '对象依据：',
            ...objects.map(
              (n) => `- **${text(n.label)}**：${cite(n.sourceRefs) || text(n.projectNodeId ?? '')}`,
            ),
          );
        for (const [i, edge] of diagram.edges.entries())
          if (edge.sourceRefs?.length)
            lines.push(`关系 ${i + 1}（${text(edge.label)}）依据：${cite(edge.sourceRefs)}。`);
      }
    }
  }
  if (project.tour.length) {
    lines.push('## 阅读路径');
    project.tour.forEach((step, index) =>
      lines.push(
        `${index + 1}. **${text(step.title)}**：${text(step.description)}${step.languageLesson ? `\n\n   关联知识：${text(step.languageLesson)}` : ''}${step.sourceRefs?.length ? `\n\n   依据：${cite(step.sourceRefs)}` : ''}`,
        ...(step.learning
          ? [
              `视角：${viewLabels[step.learning.view]}；受众：${audienceLabels[step.learning.audience]}。问题：${text(step.learning.question)}`,
              `看图：${step.learning.diagramIds.map((id) => text(project.diagrams.find((d) => d.id === id)!.title)).join('、')}；前置：${text(step.learning.prerequisites.join('、') || '无')}`,
              `例子：${text(step.learning.example)}`,
              `完成判断：${text(step.learning.checkpoint)}`,
            ]
          : []),
      ),
    );
  }
  if (project.nodes.length && !diagramFiles) {
    const nodes = ['| 节点 ID | 名称 | 职责 | 来源 ID |', '| --- | --- | --- | --- |'];
    for (const node of project.nodes)
      nodes.push(
        `| ${cell(node.id)} | ${cell(node.label)} | ${cell(node.summary)} | ${cell(cite(node.sourceRefs) || node.sourceIds.join(', '))} |`,
      );
    const edges = ['| 起点 | 关系 | 终点 | 证据 |', '| --- | --- | --- | --- |'];
    for (const edge of project.edges)
      edges.push(
        `| ${cell(edge.source)} | ${cell(edge.kind)} | ${cell(edge.target)} | ${edgeEvidenceLabels[edge.evidence]} |`,
      );
    lines.push(
      materialType(project) === 'code' ? '## 项目结构' : '## 材料结构',
      nodes.join('\n'),
      '## 关系索引',
      edges.join('\n'),
    );
  }
  if (!project.concepts.length)
    lines.push('## 知识点', '当前材料仅有结构；需要由当前 Agent 依据来源补充讲解与迁移题。');
  for (const concept of project.concepts) {
    lines.push(
      `## ${text(concept.title)}`,
      text(concept.summary),
      `学习目标：${text(concept.goal)}`,
      `常见误区：${text(concept.misconception)}`,
    );
    if (concept.prerequisites.length)
      lines.push(`前置知识点：${text(concept.prerequisites.join(', '))}`);
    for (const section of concept.explanation)
      lines.push(`### ${text(section.title)}`, text(section.body));
    if (concept.experiment)
      lines.push(
        `可重复实验：${concept.experiment}。通过 simulate 命令改变参数；结果受模型假设约束。`,
      );
    if (concept.mechanism) {
      const m = concept.mechanism;
      lines.push(`### ${presentation.mechanismTitle}`, text(m.problem));
      for (const claim of m.claims)
        lines.push(
          `- ${text(claim.id)}（${basisLabels[claim.basis]}）：${text(claim.statement)}。依据：${cite(claim.sourceRefs)}。边界：${text(claim.limitation)}`,
        );
      lines.push(
        `改变条件：${text(m.counterexample.condition)}。预测：${text(m.counterexample.prediction)}。原因：${text(m.counterexample.reason)}`,
        `验证方法：${validationLabels[m.validation.method]}。结果：${text(m.validation.result)}。限制：${text(m.validation.limitation)}`,
        `迁移任务：${text(m.transferQuestionIds.join('、'))}。此处提供题目，不代表已有真实学习评估。`,
      );
    }
    for (const question of concept.questions) {
      lines.push(
        `### ${questionLabel(question.kind)}：${text(question.prompt)}`,
        ...question.options.map((option, index) => `${index + 1}. ${text(option)}`),
        `参考答案：${question.answer + 1}。${text(question.explanation)}`,
      );
    }
    for (const task of concept.tasks ?? [])
      lines.push(
        `### 实际${task.kind === 'transfer' ? '迁移' : '理解'}任务：${text(task.prompt)}`,
        ...task.rubric.map((r) => `- ${text(r.criterion)}`),
        `复核参考：${text(task.expectedOutcome)}。作答需提供产物和人工/Agent 评分理由；不自动执行提交代码。`,
      );
    lines.push(`依据来源 ID：${text(concept.sourceIds.join(', ') || '未提供，需要核实')}`);
    if (concept.sourceRefs?.length) lines.push(`精确依据：${cite(concept.sourceRefs)}。`);
  }
  if (experiments?.comparisons.length) lines.push(renderExperimentReport(experiments));
  if (project.sources.length) {
    if (diagramFiles) lines.push(`<details>\n<summary>展开${presentation.sourceTitle}</summary>\n`);
    const sources = ['| 来源 ID | 相对路径 | 起始行 | SHA256 |', '| --- | --- | --- | --- |'];
    for (const source of project.sources)
      sources.push(
        `| ${cell(source.id)} | ${cell(source.path)} | ${source.startLine} | ${cell(source.hash)} |`,
      );
    lines.push('## 来源快照', sources.join('\n'));
    for (const source of project.sources)
      if (source.content)
        lines.push(
          `### ${materialType(project) === 'code' ? '源码' : '原始材料'}：${text(source.path)}`,
          code(source.content, source.language),
        );
    if (diagramFiles) lines.push('</details>');
  }
  if (project.warnings.length)
    lines.push('## 材料边界', ...project.warnings.map((warning) => `- ${text(warning)}`));
  return lines.join('\n\n') + '\n';
}
