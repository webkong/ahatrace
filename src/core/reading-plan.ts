import type { Project } from './project';

export interface ReadingGoal {
  audience?: 'newcomer' | 'experienced';
  task?: string;
  known?: string;
}
/** UA-inspired structural signals propose reading order; they do not prove runtime architecture. */
export function buildReadingPlan(project: Project, goal: ReadingGoal = {}) {
  const audience = goal.audience ?? 'newcomer';
  const incoming = new Map(project.nodes.map((n) => [n.id, 0]));
  const outgoing = new Map(project.nodes.map((n) => [n.id, [] as string[]]));
  for (const e of project.edges) {
    if (!['imports', 'calls', 'depends_on'].includes(e.kind)) continue;
    outgoing.get(e.source)?.push(e.target);
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
  }
  const files = project.nodes.filter((n) =>
    ['file', 'document', 'module', 'config', 'service', 'endpoint', 'pipeline'].includes(n.kind),
  );
  const candidates = files.length ? files : project.nodes;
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
  const visited = new Set<string>(),
    traversal: string[] = [],
    queue = ordered[0] ? [ordered[0].id] : [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (visited.has(id)) continue;
    visited.add(id);
    traversal.push(id);
    queue.push(...(outgoing.get(id) ?? []));
  }
  for (const n of ordered) if (!visited.has(n.id)) traversal.push(n.id);
  const grouped = new Map<string, string[]>();
  for (const id of traversal) {
    const n = project.nodes.find((n) => n.id === id)!;
    if (!candidates.some((c) => c.id === id)) continue;
    const key = audience === 'experienced' ? n.layer : id;
    grouped.set(key, [...(grouped.get(key) ?? []), id]);
  }
  const task = goal.task?.trim() || '理解入口、数据流和关键边界';
  const steps = [...grouped].slice(0, audience === 'experienced' ? 6 : 8).map(([key, ids], i) => {
    const first = project.nodes.find((n) => n.id === ids[0])!;
    return {
      id: `plan:${i}`,
      title:
        audience === 'experienced'
          ? `${key}：约束与异常`
          : `${i === 0 ? '从入口开始' : '沿依赖继续'}：${first.label}`,
      description:
        audience === 'experienced'
          ? `围绕“${task}”检查 ${ids.map((id) => project.nodes.find((n) => n.id === id)!.label).join('、')} 的输入输出、失败条件及设计取舍。${goal.known ? `已有基础：${goal.known}。` : ''}`
          : `围绕“${task}”先理解 ${first.label} 的职责，再沿静态依赖追踪数据去向。${first.summary}`,
      nodeIds: ids,
      ...(first.languageNotes ? { languageLesson: first.languageNotes } : {}),
    };
  });
  return {
    audience,
    task,
    known: goal.known ?? '',
    steps,
    note: '依据入口命名和静态依赖提出的阅读计划，需由当前 Agent 结合源码组织语义；不是运行轨迹或已验证学习效果。',
  };
}
