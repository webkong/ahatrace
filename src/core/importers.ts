import { validateProject, type Project } from './project';

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const str = (value: unknown, fallback = '') =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
function safePath(value: string) {
  const path = value.replaceAll('\\', '/');
  if (/^(?:\/|[A-Za-z]:)/.test(path)) return path.split('/').filter(Boolean).at(-1) || 'source.txt';
  return (
    path
      .split('/')
      .filter((part) => part && part !== '.' && part !== '..')
      .join('/') || 'source.txt'
  );
}

export function importProject(input: unknown): Project {
  const raw = record(input);
  if (raw.schemaVersion === 1) return validateProject(input);
  if ('schemaVersion' in raw) throw new Error(`不支持的材料版本：${String(raw.schemaVersion)}`);
  if (!Array.isArray(raw.nodes))
    throw new Error('无法识别材料：请导入知因、Graphify 或 Understand-Anything 图谱 JSON');
  const ua = 'project' in raw || 'tour' in raw || 'layers' in raw;
  const nodeRows = array(raw.nodes).map(record);
  if (nodeRows.length > 2000) throw new Error('图谱超过 2000 个节点，请先导出子图');
  const edgeRows = array(raw.edges ?? raw.links).map(record);
  if (edgeRows.length > 8000) throw new Error('图谱超过 8000 条关系，请先缩小范围');
  const keys = nodeRows.map((n, i) => str(n.id, `node-${i}`));
  if (new Set(keys).size !== keys.length) throw new Error('图谱节点存在重复 ID');
  const ids = new Map(keys.map((key, i) => [key, `n:${i}`]));
  const meta = record(raw.project ?? raw.graph);
  const sources: Project['sources'] = [];
  const sourceIds = new Map<string, string>();
  const getSource = (row: Record<string, unknown>) => {
    const path = str(row.filePath ?? row.file_path ?? row.source_file ?? row.file);
    if (!path) return [];
    const clean = safePath(path);
    if (!sourceIds.has(path)) {
      const id = `source:${sources.length}`;
      sourceIds.set(path, id);
      sources.push({
        id,
        path: /^(?:\/|[A-Za-z]:)/.test(path) ? `external/${sources.length}/${clean}` : clean,
        language: str(row.language, 'text'),
        content: '',
        hash: '',
        startLine: 1,
      });
    }
    return [sourceIds.get(path)!];
  };
  const layers = array(raw.layers).map(record);
  const nodes: Project['nodes'] = nodeRows.map((n, i) => ({
    id: ids.get(keys[i])!,
    originalId: keys[i].slice(0, 1000),
    label: str(n.name ?? n.label, keys[i]).slice(0, 200),
    kind: str(n.type ?? n.kind, 'component').slice(0, 60),
    layer: str(
      layers.find((l) => array(l.nodeIds).includes(keys[i]))?.name ?? n.community ?? n.layer,
      '导入材料',
    ).slice(0, 80),
    summary: str(n.summary ?? n.description, '此节点来自导入图谱；请结合原材料核验职责。').slice(
      0,
      12000,
    ),
    sourceIds: getSource(n),
    conceptIds: [],
  }));
  const edges: Project['edges'] = edgeRows.map((e, i) => {
    const source = ids.get(str(record(e.source).id ?? e.source));
    const target = ids.get(str(record(e.target).id ?? e.target));
    if (!source || !target) throw new Error(`第 ${i + 1} 条关系引用不存在的节点`);
    const tag = str(e.confidence ?? e.evidence ?? e.origin).toUpperCase();
    return {
      id: `e:${i}`,
      source,
      target,
      kind: str(e.type ?? e.relation ?? e.label, 'related').slice(0, 80),
      evidence: tag === 'EXTRACTED' ? 'extracted' : 'inferred',
      sourceIds: [],
      explanation: str(
        e.description ?? e.explanation,
        tag === 'EXTRACTED'
          ? '上游标记为提取关系；未作运行验证。'
          : '上游关系未提供可核验的直接证据，保守显示为推断。',
      ).slice(0, 2000),
    };
  });
  const tour = array(raw.tour)
    .map(record)
    .map((t, i) => ({
      id: `tour:${i}`,
      title: str(t.title, `阅读第 ${i + 1} 步`),
      description: str(t.description, '沿着选定节点了解项目。'),
      nodeIds: array(t.nodeIds)
        .map((x) => ids.get(str(x)))
        .filter((x): x is string => Boolean(x)),
    }));
  const fallbackTour = nodes.slice(0, 8).map((n, i) => ({
    id: `tour:${i}`,
    title: n.label,
    description: n.summary || '查看节点与来源。',
    nodeIds: [n.id],
  }));
  return validateProject({
    schemaVersion: 1,
    id: `import:${ua ? 'ua' : 'graphify'}`,
    title: str(meta.name ?? raw.name, '导入的项目'),
    description: str(meta.description, '从图谱继续探索项目，关联知识点和解释材料。'),
    revision: str(meta.gitCommitHash ?? meta.revision, '未提供版本'),
    createdAt: new Date().toISOString(),
    sourceKind: ua ? 'understand-anything' : 'graphify',
    sources,
    nodes,
    edges,
    concepts: [],
    tour: tour.length ? tour : fallbackTour,
    warnings: [
      '导入图谱未附带原始源文件正文，关系来自上游材料，尚未运行验证。',
      '没有证据标签的关系保守标记为推断；图谱权重不会转换为置信概率。',
    ],
  });
}
