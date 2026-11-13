import { validateProject, type Project } from './project';
import { diagramSourceRefs, conceptSourceRefs } from './evidence';
export type ShareScope =
  { kind: 'project' } | { kind: 'concept'; id: string } | { kind: 'path'; nodeIds: string[] };
export function scopeProject(project: Project, scope: ShareScope, includeSource = false): Project {
  const p = structuredClone(project);
  if (scope.kind !== 'project') {
    const nodeIds = new Set(
      scope.kind === 'path'
        ? scope.nodeIds
        : p.nodes.filter((n) => n.conceptIds.includes(scope.id)).map((n) => n.id),
    );
    const conceptIds = new Set(
      scope.kind === 'concept'
        ? [scope.id]
        : p.nodes.filter((n) => nodeIds.has(n.id)).flatMap((n) => n.conceptIds),
    );
    const addPrereqs = (id: string) => {
      for (const key of p.concepts.find((c) => c.id === id)?.prerequisites ?? [])
        if (!conceptIds.has(key)) {
          conceptIds.add(key);
          addPrereqs(key);
        }
    };
    [...conceptIds].forEach(addPrereqs);
    if (scope.kind === 'concept' && !p.concepts.some((c) => c.id === scope.id))
      throw new Error('选择的知识点不存在');
    if (
      scope.kind === 'path' &&
      (!nodeIds.size || [...nodeIds].some((id) => !p.nodes.some((n) => n.id === id)))
    )
      throw new Error('请先选择一条有效路径');
    p.nodes = p.nodes
      .filter((n) => nodeIds.has(n.id))
      .map((n) => ({ ...n, conceptIds: n.conceptIds.filter((id) => conceptIds.has(id)) }));
    p.edges = p.edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target));
    p.concepts = p.concepts.filter((c) => conceptIds.has(c.id));
    // Keep only complete illustrations. Partial diagrams can misrepresent a flow.
    p.diagrams = (p.diagrams ?? []).filter(
      (d) =>
        (d.nodeIds.length > 0 ||
          d.conceptIds.length > 0 ||
          d.nodes.some((n) => n.projectNodeId && nodeIds.has(n.projectNodeId))) &&
        d.nodeIds.every((id) => nodeIds.has(id)) &&
        d.conceptIds.every((id) => conceptIds.has(id)),
    );
    // Keep an illustration intact; optional project links outside the shared graph are removed.
    // Its precise source ranges still travel with the illustration.
    for (const diagram of p.diagrams)
      for (const node of diagram.nodes)
        if (node.projectNodeId && !nodeIds.has(node.projectNodeId)) delete node.projectNodeId;
    p.tour = p.tour
      .map((t) => ({
        ...t,
        nodeIds: t.nodeIds.filter((n) => nodeIds.has(n)),
        conceptId: t.conceptId && conceptIds.has(t.conceptId) ? t.conceptId : undefined,
        learning: t.learning
          ? {
              ...t.learning,
              diagramIds: t.learning.diagramIds.filter((id) => p.diagrams.some((d) => d.id === id)),
              prerequisites: t.learning.prerequisites.filter((id) => conceptIds.has(id)),
            }
          : undefined,
      }))
      .filter(
        (t) => (t.nodeIds.length || t.conceptId) && (!t.learning || t.learning.diagramIds.length),
      );
    p.description = `${scope.kind === 'concept' ? '知识点' : '路径'}分享 · ${p.description}`;
  }
  const refs = new Set([
    ...p.nodes.flatMap((n) => n.sourceIds),
    ...p.nodes.flatMap((n) => (n.sourceRefs ?? []).map((r) => r.sourceId)),
    ...p.edges.flatMap((e) => e.sourceIds),
    ...p.edges.flatMap((e) => (e.sourceRefs ?? []).map((r) => r.sourceId)),
    ...p.concepts.flatMap((c) => c.sourceIds),
    ...p.concepts.flatMap((c) => conceptSourceRefs(c).map((r) => r.sourceId)),
    ...p.tour.flatMap((t) => (t.sourceRefs ?? []).map((r) => r.sourceId)),
    ...(p.diagrams ?? []).flatMap((d) => d.sourceIds),
    ...p.diagrams.flatMap((d) => diagramSourceRefs(d).map((r) => r.sourceId)),
  ]);
  p.sources = p.sources
    .filter((s) => refs.has(s.id))
    .map((s) => ({ ...s, content: includeSource ? s.content : '' }));
  if (!includeSource)
    p.warnings = [...p.warnings, '分享者未嵌入源文件正文；来源路径和 hash 仍可用于对照。'];
  return validateProject(p);
}

/** Metadata-only coverage of an actual projection, never a claim about unselected content. */
export function describeScope(project: Project, selected: Project, scope: ShareScope) {
  const coverage = (all: { id: string }[], included: { id: string }[]) => {
    const ids = new Set(included.map((item) => item.id));
    return {
      includedIds: included.map((item) => item.id),
      omittedIds: all.filter((item) => !ids.has(item.id)).map((item) => item.id),
    };
  };
  return {
    schemaVersion: 1 as const,
    kind: scope.kind,
    ...(scope.kind === 'concept' ? { conceptId: scope.id } : {}),
    ...(scope.kind === 'path' ? { requestedNodeIds: [...new Set(scope.nodeIds)] } : {}),
    nodes: coverage(project.nodes, selected.nodes),
    edges: coverage(project.edges, selected.edges),
    concepts: coverage(project.concepts, selected.concepts),
    diagrams: coverage(project.diagrams, selected.diagrams),
    sources: coverage(project.sources, selected.sources),
    note: '范围外内容未核验；图解完整保留，范围外可选项目链接已移除，不能据此推断运行影响或完整语义。',
  };
}
export function embedProject(template: string, project: Project): string {
  // 数据容器是 body 的最后一个元素；打包脚本自身也可能含有相同的标签字符串。
  const opening = '<script id="ahatrace-data" type="application/json">';
  const closing = '</script>';
  const start = template.lastIndexOf(opening);
  const end = template.indexOf(closing, start + opening.length);
  if (
    start < 0 ||
    end < 0 ||
    !/^\s*<\/body>\s*<\/html>\s*$/i.test(template.slice(end + closing.length))
  )
    throw new Error('找不到离线模板，请先运行 npm run build');
  const data = JSON.stringify(validateProject(project))
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return template.slice(0, start + opening.length) + data + template.slice(end);
}
