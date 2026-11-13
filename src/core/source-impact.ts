import type { Project } from './project';
import { evidenceTargets, indexSourceUsage, type EvidenceKind, type SourceCheck } from './evidence';

export interface ImpactOptions {
  includeCallers?: boolean;
  includeDiff?: boolean;
  limit?: number;
}
type Basis = 'source' | 'reference' | 'structure';
interface Via {
  key: string;
  relationId?: string;
  relationKind?: string;
}
interface Link {
  to: string;
  basis: Basis;
  reason: string;
  relationId?: string;
  relationKind?: string;
}
interface ReviewItem {
  key: string;
  kind: EvidenceKind;
  id: string;
  title: string;
  basis: Basis;
  triggerStatus: 'stale' | 'unverified';
  triggerSourceIds: Set<string>;
  via: Via;
  reason: string;
}
const rank: Record<Basis, number> = { source: 0, reference: 1, structure: 2 };
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Review candidates derived from evidence, never automatic content invalidation or regeneration. */
export function sourceImpact(project: Project, checks: SourceCheck[], options: ImpactOptions = {}) {
  const limit = options.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    throw new Error('影响报告上限必须为 1–200 的整数');
  const sources = new Map(project.sources.map((s) => [s.id, s]));
  const checked = new Set<string>();
  for (const check of checks) {
    if (
      !sources.has(check.sourceId) ||
      checked.has(check.sourceId) ||
      sources.get(check.sourceId)!.path !== check.path ||
      !['current', 'stale', 'unverified'].includes(check.status)
    )
      throw new Error('来源核验结果包含未知、重复或不一致的来源');
    checked.add(check.sourceId);
  }
  if (checked.size !== sources.size)
    throw new Error('影响报告需要全部来源的核验结果，不能静默忽略未核验来源');
  const targets = new Map(evidenceTargets(project).map((t) => [t.key, t]));
  const usage = indexSourceUsage(project);
  const links = new Map<string, Link[]>();
  const add = (
    from: string,
    to: string,
    basis: Basis,
    reason: string,
    relationId?: string,
    relationKind?: string,
  ) => {
    const entries = links.get(from) ?? [];
    if (!entries.some((l) => l.to === to && l.relationId === relationId && l.basis === basis))
      entries.push({ to, basis, reason, relationId, relationKind });
    links.set(from, entries);
  };
  for (const node of project.nodes)
    for (const conceptId of node.conceptIds)
      add(
        `node:${node.id}`,
        `concept:${conceptId}`,
        'reference',
        '知识点关联该项目节点，需核对讲解是否仍适用',
      );
  for (const concept of project.concepts)
    for (const prerequisite of concept.prerequisites)
      add(
        `concept:${prerequisite}`,
        `concept:${concept.id}`,
        'reference',
        '知识点依赖该前置概念，需核对推导条件',
      );
  for (const step of project.tour) {
    for (const id of step.learning?.diagramIds ?? [])
      add(`diagram:${id}`, `tour:${step.id}`, 'reference', '语义导览引用图解');
    for (const id of step.learning?.prerequisites ?? [])
      add(`concept:${id}`, `tour:${step.id}`, 'reference', '语义导览引用前置知识');
    for (const nodeId of step.nodeIds)
      add(`node:${nodeId}`, `tour:${step.id}`, 'reference', '导览步骤引用该项目节点');
    if (step.conceptId)
      add(`concept:${step.conceptId}`, `tour:${step.id}`, 'reference', '导览步骤引用该知识点');
  }
  for (const diagram of project.diagrams) {
    const nodeIds = new Set([
      ...diagram.nodeIds,
      ...diagram.nodes.flatMap((n) => (n.projectNodeId ? [n.projectNodeId] : [])),
    ]);
    for (const nodeId of nodeIds)
      add(`node:${nodeId}`, `diagram:${diagram.id}`, 'reference', '图解或图内对象引用该项目节点');
    for (const conceptId of diagram.conceptIds)
      add(`concept:${conceptId}`, `diagram:${diagram.id}`, 'reference', '图解引用该知识点');
  }
  const structuralEdges = new Map(project.edges.map((e) => [e.id, e]));
  if (options.includeCallers)
    for (const edge of project.edges) {
      // A changed relation may require inspecting both endpoints, without asserting their sources changed.
      for (const nodeId of new Set([edge.source, edge.target]))
        add(
          `edge:${edge.id}`,
          `node:${nodeId}`,
          'structure',
          '复核直接受影响关系的端点；不表示端点源码发生变化',
          edge.id,
          edge.kind,
        );
      if (!['imports', 'calls', 'depends_on', 'contains'].includes(edge.kind)) continue;
      add(
        `node:${edge.target}`,
        `node:${edge.source}`,
        'structure',
        '沿静态关系回溯调用或归属入口；不证明运行时影响',
        edge.id,
        edge.kind,
      );
      if (['bidirectional', 'undirected'].includes(edge.direction ?? ''))
        add(
          `node:${edge.source}`,
          `node:${edge.target}`,
          'structure',
          '按显式双向或无向关系追踪相关节点',
          edge.id,
          edge.kind,
        );
    }
  for (const entries of links.values())
    entries.sort(
      (a, b) =>
        rank[a.basis] - rank[b.basis] ||
        compare(a.to, b.to) ||
        compare(a.relationId ?? '', b.relationId ?? ''),
    );

  const review = new Map<string, ReviewItem>();
  const ambiguousRelationIds = new Set<string>();
  const triggers = checks
    .filter((c) => c.status !== 'current')
    .sort((a, b) => compare(a.sourceId, b.sourceId));
  for (const trigger of triggers) {
    const queue: { key: string; basis: Basis; via: Via; reason: string }[] = [
      ...(usage.get(trigger.sourceId)?.affected ?? []),
    ]
      .sort(compare)
      .map((key) => ({
        key,
        basis: 'source',
        via: { key: `source:${trigger.sourceId}` },
        reason: '直接引用过期或未核验的来源；需复核相关断言',
      }));
    const visited = new Map<string, number>();
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if ((visited.get(current.key) ?? Infinity) <= rank[current.basis]) continue;
      visited.set(current.key, rank[current.basis]);
      const target = targets.get(current.key)!;
      if (target.kind === 'edge' && structuralEdges.get(target.id)?.evidence === 'ambiguous')
        ambiguousRelationIds.add(target.id);
      let item = review.get(current.key);
      if (!item) {
        item = {
          key: target.key,
          kind: target.kind,
          id: target.id,
          title: target.title,
          basis: current.basis,
          triggerStatus: trigger.status === 'stale' ? 'stale' : 'unverified',
          triggerSourceIds: new Set(),
          via: current.via,
          reason: current.reason,
        };
        review.set(current.key, item);
      }
      item.triggerSourceIds.add(trigger.sourceId);
      if (trigger.status === 'stale') item.triggerStatus = 'stale';
      if (rank[current.basis] < rank[item.basis]) {
        item.basis = current.basis;
        item.via = current.via;
        item.reason = current.reason;
      }
      for (const link of links.get(current.key) ?? []) {
        if (link.relationId && structuralEdges.get(link.relationId)?.evidence === 'ambiguous')
          ambiguousRelationIds.add(link.relationId);
        queue.push({
          key: link.to,
          basis: rank[current.basis] >= rank[link.basis] ? current.basis : link.basis,
          via: {
            key: current.key,
            ...(link.relationId
              ? { relationId: link.relationId, relationKind: link.relationKind }
              : {}),
          },
          reason: link.reason,
        });
      }
    }
  }
  const all = [...review.values()].sort(
    (a, b) =>
      rank[a.basis] - rank[b.basis] ||
      (a.triggerStatus === b.triggerStatus ? 0 : a.triggerStatus === 'stale' ? -1 : 1) ||
      compare(a.key, b.key),
  );
  const count = <T extends string>(values: T[], choices: T[]) =>
    Object.fromEntries(
      choices.map((choice) => [choice, values.filter((v) => v === choice).length]),
    ) as Record<T, number>;
  return {
    project: { id: project.id, title: project.title, revision: project.revision },
    state: !sources.size ? 'no-sources' : triggers.length ? 'needs-review' : 'current-sources',
    includeCallers: Boolean(options.includeCallers),
    includeDiff: Boolean(options.includeDiff),
    summary: {
      sources: checks.length,
      sourceStatus: count(
        checks.map((c) => c.status),
        ['current', 'stale', 'unverified'],
      ),
      totalItems: all.length,
      returnedItems: Math.min(all.length, limit),
      omittedItems: Math.max(0, all.length - limit),
      byKind: count(
        all.map((r) => r.kind),
        ['node', 'edge', 'concept', 'tour', 'diagram'],
      ),
      byBasis: count(
        all.map((r) => r.basis),
        ['source', 'reference', 'structure'],
      ),
    },
    truncated: all.length > limit,
    sources: [...checks]
      .sort((a, b) => compare(a.sourceId, b.sourceId))
      .map(({ affected: _affected, diff, ...check }) => ({
        ...check,
        ...(options.includeDiff
          ? { diff: diff ?? { status: 'unavailable' as const, reason: '本次核验未提供差异数据' } }
          : {}),
        directItems: usage.get(check.sourceId)?.affected.size ?? 0,
      })),
    items: all
      .slice(0, limit)
      .map((item) => ({ ...item, triggerSourceIds: [...item.triggerSourceIds].sort(compare) })),
    ambiguousRelationIds: [...ambiguousRelationIds].sort(compare),
    unreferencedSourceIds: triggers
      .filter((s) => !usage.get(s.sourceId)?.affected.size)
      .map((s) => s.sourceId),
    diagnostics: [
      ...(!sources.size ? ['材料没有来源，不能核验内容新鲜度。'] : []),
      ...(triggers.some((s) => s.status === 'unverified')
        ? ['unverified 表示缺少核验依据，不能宣称这些来源已经变化。']
        : []),
      ...(all.length > limit
        ? [
            `复核传播已完成，但只展示前 ${limit} 项；请在 200 以内提高 --limit，或按模块缩小材料范围，完整数量见 summary。`,
          ]
        : []),
      ...(ambiguousRelationIds.size ? ['静态关联包含歧义关系，须结合源码核对。'] : []),
      ...(options.includeDiff
        ? [
            '差异按原始行号窗口比较，不自动重定位或缩小复核范围；检查 diff 的可用性、精度和省略标记，再补读当前源码。',
          ]
        : []),
    ],
    note: '这是复核候选范围；basis 区分直接来源、内容引用和静态结构，triggerStatus 属于触发来源，不是对象错误状态。via 仅展示一条关联依据。工具不改写快照、hash、讲解或图解，不代表增量重建或运行时影响分析。',
  };
}
