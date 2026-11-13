import type { Project } from './project';
import { searchNodes } from './graph';
import type { SourceRef } from './evidence';

export interface ReadingGoal {
  audience?: 'newcomer' | 'experienced';
  task?: string;
  known?: string;
  query?: string;
  nodeIds?: string[];
  limit?: number;
}
/** UA-inspired structural signals propose reading order; they do not prove runtime architecture. */
export function buildReadingPlan(project: Project, goal: ReadingGoal = {}) {
  const audience = goal.audience ?? 'newcomer';
  if (!['newcomer', 'experienced'].includes(audience))
    throw new Error('阅读计划的 audience 仅支持 newcomer / experienced');
  const limit = goal.limit ?? (audience === 'experienced' ? 6 : 8);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new Error('阅读计划步骤上限必须为 1–50 的整数');
  if (goal.query !== undefined && goal.nodeIds !== undefined)
    throw new Error('阅读计划的 --query 和 --nodes 不能同时使用');
  if (goal.query !== undefined && !goal.query.trim()) throw new Error('阅读计划关键词不能为空');
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  if (
    goal.nodeIds !== undefined &&
    (!goal.nodeIds.length || goal.nodeIds.some((id) => !byId.has(id)))
  )
    throw new Error('阅读计划包含空范围或不存在的节点，请核对 --nodes');
  const focused = goal.query !== undefined || goal.nodeIds !== undefined;
  const anchors =
    goal.query !== undefined
      ? searchNodes(project, goal.query)
      : [...new Set(goal.nodeIds ?? [])].map((id) => byId.get(id)!);
  if (focused && !anchors.length)
    throw new Error('阅读计划未匹配任何节点，请调整 --query 或使用 --nodes 指定已核对的节点');
  if (anchors.length > 50)
    throw new Error('阅读计划匹配超过 50 个锚点，请缩小 --query 或使用 --nodes 明确范围');
  const incoming = new Map(project.nodes.map((n) => [n.id, 0]));
  const outgoing = new Map(project.nodes.map((n) => [n.id, [] as string[]]));
  const callers = new Map(project.nodes.map((n) => [n.id, [] as string[]]));
  const relations = project.edges.filter((e) =>
    ['imports', 'calls', 'depends_on', ...(focused ? ['contains'] : [])].includes(e.kind),
  );
  for (const e of relations) {
    outgoing.get(e.source)?.push(e.target);
    callers.get(e.target)?.push(e.source);
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
    if (focused && ['bidirectional', 'undirected'].includes(e.direction ?? '')) {
      outgoing.get(e.target)?.push(e.source);
      callers.get(e.source)?.push(e.target);
    }
  }
  const files = project.nodes.filter((n) =>
    ['file', 'document', 'module', 'config', 'service', 'endpoint', 'pipeline'].includes(n.kind),
  );
  const candidates = focused ? project.nodes : files.length ? files : project.nodes;
  const entryScore = (n: Project['nodes'][number]) => {
    const path = n.originalId ?? n.id;
    return (
      (/\b(main|index|server|app|program|__main__)(\.|:)/i.test(`${path} ${n.label}`) ? 8 : 0) +
      (incoming.get(n.id) === 0 ? 2 : 0) +
      Math.min(4, outgoing.get(n.id)?.length ?? 0)
    );
  };
  const ordered = [...candidates].sort(
    (a, b) => entryScore(b) - entryScore(a) || a.id.localeCompare(b.id),
  );
  const walk = (roots: string[], adjacency: Map<string, string[]>) => {
    const visited = new Set(roots),
      queue = [...roots];
    for (let i = 0; i < queue.length; i++)
      for (const id of adjacency.get(queue[i]) ?? [])
        if (!visited.has(id)) {
          visited.add(id);
          queue.push(id);
        }
    return queue;
  };
  const anchorIds = anchors.map((n) => n.id);
  const dependencies = walk(focused ? anchorIds : ordered[0] ? [ordered[0].id] : [], outgoing);
  // Walk the two directions independently: a caller's unrelated dependencies
  // must not turn a focused plan back into a tour of the whole repository.
  const upstream = focused ? walk(anchorIds, callers) : [];
  const traversal = [...new Set([...dependencies, ...upstream])];
  if (!focused) for (const n of ordered) if (!traversal.includes(n.id)) traversal.push(n.id);
  const relatedIds = new Set(traversal);
  const grouped = new Map<string, string[]>();
  for (const id of traversal) {
    const n = byId.get(id)!;
    if (!candidates.some((c) => c.id === id)) continue;
    const key = audience === 'experienced' ? n.layer : id;
    grouped.set(key, [...(grouped.get(key) ?? []), id]);
  }
  const task = goal.task?.trim() || '理解入口、数据流和关键边界';
  const semantic = project.tour.filter(
    (s) =>
      s.learning &&
      ['all', audience].includes(s.learning.audience) &&
      (!focused || s.nodeIds.some((id) => relatedIds.has(id))),
  );
  if (semantic.length) {
    const order =
      audience === 'newcomer'
        ? ['structure', 'business', 'mechanism']
        : ['mechanism', 'business', 'structure'];
    const selected = [...semantic]
      .sort((a, b) => order.indexOf(a.learning!.view) - order.indexOf(b.learning!.view))
      .slice(0, limit);
    const scheduled = new Set(selected.flatMap((s) => s.nodeIds));
    return {
      audience,
      task,
      known: goal.known ?? '',
      steps: selected,
      scope: {
        mode: goal.query !== undefined ? 'query' : goal.nodeIds !== undefined ? 'nodes' : 'project',
        anchorNodeIds: anchorIds,
        relatedNodeIds: traversal,
        scheduledNodes: scheduled.size,
        omittedNodeIds: traversal.filter((id) => !scheduled.has(id)),
        truncated: selected.length < semantic.length || traversal.some((id) => !scheduled.has(id)),
        omittedStepIds: semantic.filter((s) => !selected.includes(s)).map((s) => s.id),
        ambiguousRelations: relations
          .filter(
            (e) =>
              relatedIds.has(e.source) && relatedIds.has(e.target) && e.evidence === 'ambiguous',
          )
          .map((e) => e.id),
      },
      diagnostics: anchors.length > 1 ? [`匹配 ${anchors.length} 个锚点，未自动消歧。`] : [],
      note: '采用 Agent 编写并绑定来源与图解的语义导览；受众决定路径、例子和检查问题。不是运行轨迹或已验证学习效果。',
    };
  }
  const groups = [...grouped].flatMap(([key, ids]) => {
    const chunks: [string, string[]][] = [];
    let chunk: string[] = [],
      references = new Set<string>();
    for (const id of ids) {
      const refs = (byId.get(id)!.sourceRefs ?? []).map(
        (r) => `${r.sourceId}:${r.line}:${r.endLine ?? r.line}`,
      );
      const combined = new Set([...references, ...refs]);
      if (chunk.length && (chunk.length >= 40 || combined.size > 40)) {
        chunks.push([key, chunk]);
        chunk = [];
        references = new Set();
      }
      chunk.push(id);
      refs.forEach((r) => references.add(r));
    }
    if (chunk.length) chunks.push([key, chunk]);
    return chunks;
  });
  const steps: Project['tour'] = groups.slice(0, limit).map(([key, ids], i) => {
    const first = byId.get(ids[0])!;
    const refs = new Map<string, SourceRef>();
    for (const id of ids)
      for (const r of byId.get(id)!.sourceRefs ?? [])
        refs.set(`${r.sourceId}:${r.line}:${r.endLine ?? r.line}`, r);
    return {
      id: `plan:${i}`,
      title:
        audience === 'experienced'
          ? `${key}：约束与异常`
          : `${i === 0 ? (focused ? '从问题定位' : '从入口开始') : focused ? '核对相关依赖与入口' : '沿依赖继续'}：${first.label}`,
      description:
        audience === 'experienced'
          ? `围绕“${task}”检查 ${ids.map((id) => project.nodes.find((n) => n.id === id)!.label).join('、')} 的输入输出、失败条件及设计取舍。${goal.known ? `已有基础：${goal.known}。` : ''}`
          : `围绕“${task}”先理解 ${first.label} 的职责，再沿静态依赖追踪数据去向。${first.summary}`,
      nodeIds: ids,
      ...(refs.size ? { sourceRefs: [...refs.values()] } : {}),
      ...(first.languageNotes ? { languageLesson: first.languageNotes } : {}),
    };
  });
  const scheduled = new Set(steps.flatMap((s) => s.nodeIds));
  const eligible = traversal.filter((id) => candidates.some((n) => n.id === id));
  const scopeRelations = relations.filter(
    (e) => relatedIds.has(e.source) && relatedIds.has(e.target),
  );
  return {
    audience,
    task,
    known: goal.known ?? '',
    steps,
    scope: {
      mode: goal.query !== undefined ? 'query' : goal.nodeIds !== undefined ? 'nodes' : 'project',
      anchorNodeIds: anchorIds,
      relatedNodeIds: eligible,
      scheduledNodes: scheduled.size,
      omittedNodeIds: eligible.filter((id) => !scheduled.has(id)),
      truncated: eligible.some((id) => !scheduled.has(id)),
      ambiguousRelations: scopeRelations.filter((e) => e.evidence === 'ambiguous').map((e) => e.id),
    },
    diagnostics:
      anchors.length > 1
        ? [
            `匹配 ${anchors.length} 个锚点，全部作为独立起点保留；同名或范围过宽时请用 --nodes 消歧。`,
          ]
        : [],
    note: '依据入口命名和静态依赖提出的阅读计划，需由当前 Agent 结合源码组织语义；不是运行轨迹或已验证学习效果。',
  };
}
