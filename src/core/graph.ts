import type { Project } from './project';

export function searchNodes(project: Project, query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return project.nodes.filter((node) =>
    terms.every((t) =>
      `${node.label} ${node.summary} ${node.layer}`.toLocaleLowerCase().includes(t),
    ),
  );
}

export function findPath(project: Project, from: string, to: string): string[] | null {
  if (!project.nodes.some((n) => n.id === from) || !project.nodes.some((n) => n.id === to))
    return null;
  const queue = [from];
  const parent = new Map<string, string | null>([[from, null]]);
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (current === to) {
      const result: string[] = [];
      let node: string | null = current;
      while (node !== null) {
        result.unshift(node);
        node = parent.get(node) ?? null;
      }
      return result;
    }
    for (const edge of project.edges) {
      const target =
        edge.source === current
          ? edge.target
          : edge.target === current &&
              ['bidirectional', 'undirected'].includes(edge.direction ?? '')
            ? edge.source
            : undefined;
      if (target && !parent.has(target)) {
        parent.set(target, current);
        queue.push(target);
      }
    }
  }
  return null;
}

export function explainNode(
  project: Project,
  nodeId: string,
  level: 'overview' | 'learn' | 'deep',
) {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error('节点不存在');
  const incoming = project.edges.filter((e) => e.target === nodeId);
  const outgoing = project.edges.filter((e) => e.source === nodeId);
  const label = (key: string) => project.nodes.find((n) => n.id === key)?.label ?? key;
  return {
    conclusion: node.summary || `${node.label} 是项目中的 ${node.kind} 节点。`,
    role:
      level === 'overview'
        ? '先关注这个模块的职责，以及它与其他模块的连接。'
        : '沿着输入、处理和输出阅读；静态调用不代表每次运行都会发生。',
    dependencies: outgoing.map((e) => ({
      label: label(e.target),
      relation: e.kind,
      evidence: e.evidence,
    })),
    callers: incoming.map((e) => label(e.source)),
    sources: project.sources.filter((s) => node.sourceIds.includes(s.id)),
    concepts: project.concepts.filter((c) => node.conceptIds.includes(c.id)),
  };
}
