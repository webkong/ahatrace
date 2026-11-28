import type { Project } from './project';
import type { Diagram } from './diagram-schema';

export type MaterialType = 'code' | 'document' | 'knowledge';
/** Presentation only; never changes the evidence actually supplied by the author. */
export function materialType(
  project: Pick<Project, 'sourceKind' | 'materialType'> &
    Partial<Pick<Project, 'sources' | 'nodes'>>,
): MaterialType {
  if (project.materialType) return project.materialType;
  if (project.sourceKind !== 'authored') return 'code';
  if (
    project.sources?.some((s) =>
      /^(?:[cm]?[jt]sx?|py|rs|cs|go|java|c|cpp|h|rb|php|swift|kt)$/.test(s.language),
    ) ||
    project.nodes?.some((n) => n.id.startsWith('symbol:'))
  )
    return 'code';
  return project.sources?.length ? 'document' : 'knowledge';
}
export function materialPresentation(type: MaterialType) {
  const code = type === 'code';
  return {
    evidence: code
      ? { extracted: '源码提取', inferred: '源码推断', observed: '运行观测' }
      : { extracted: '材料摘录', inferred: '教学归纳', observed: '实证观测' },
    roles: code
      ? { architecture: '架构全景', flow: '核心流程', mechanism: '机制图解' }
      : { architecture: '主题全景', flow: '过程图解', mechanism: '机制图解' },
    relationNote: code
      ? '关系来自静态提取或推断，不代表运行时调用轨迹。'
      : '关系来自材料整理或教学归纳；结构与图形验收不证明结论、外部来源新鲜度或学习效果。',
    sourceTitle: code ? '源码索引与内容指纹' : '材料索引与内容指纹',
    diagramSources: code ? '查看源码依据' : '查看材料依据',
    noSource: code
      ? '通用讲解，未关联项目来源'
      : '未关联可核验的来源记录，请核对正文引用与归纳边界',
    mechanismTitle: code ? '项目机制与反例' : '关键机制与反例',
  };
}
export const questionLabel = (kind?: 'recall' | 'transfer') =>
  kind === 'transfer' ? '迁移题' : '理解题';
export const viewLabels = { structure: '结构', business: '业务', mechanism: '机制' };
export const audienceLabels = { all: '所有读者', newcomer: '入门读者', experienced: '深入读者' };
export const basisLabels = { source: '来源断言', inference: '分析推断', observation: '实际观测' };
export const validationLabels = {
  'source-review': '来源复核',
  'project-test': '目标项目测试记录',
  'teaching-model': '教学模型',
};
export function diagramPresentation(diagram: Diagram, type: MaterialType = 'code') {
  const p = materialPresentation(type);
  return `${p.roles[diagram.role]}    /    ${p.evidence[diagram.evidence]}`;
}
