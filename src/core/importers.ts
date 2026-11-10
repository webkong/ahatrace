import { validateProject, type Project } from './project';
import type { SourceRef } from './evidence';
import { buildReadingPlan } from './reading-plan';

const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown, fallback = '') =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : fallback;
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const positive = (v: unknown) =>
  Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : undefined;
const strings = (v: unknown) =>
  array(v)
    .map((x) => str(x))
    .filter(Boolean);
function safePath(value: string) {
  const p = value.replaceAll('\\', '/');
  if (/(?:^|\/)\.\.(?:\/|$)/.test(p)) throw new Error('上游来源路径包含上级目录，拒绝伪造相对位置');
  if (/^(?:\/|[A-Za-z]:)/.test(p)) return p.split('/').filter(Boolean).at(-1) || 'source.txt';
  return (
    p
      .split('/')
      .filter((x) => x && x !== '.')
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
  const nodeRows = array(raw.nodes).map(record),
    edgeRows = array(raw.edges ?? raw.links).map(record);
  if (nodeRows.length > 2000 || edgeRows.length > 8000)
    throw new Error('图谱超过 2000 节点或 8000 关系，请先导出子图');
  const keys = nodeRows.map((n, i) => str(n.id, `node-${i}`));
  if (new Set(keys).size !== keys.length) throw new Error('图谱节点存在重复 ID');
  const ids = new Map(keys.map((key, i) => [key, `n:${i}`]));
  const meta = record(raw.project ?? raw.graph),
    warnings: string[] = [];
  const omitted = new Map<string, number>();
  const noteUnknown = (r: Record<string, unknown>, allowed: string[], where: string) => {
    for (const key of Object.keys(r))
      if (!allowed.includes(key)) {
        const name = `${where}.${key}`;
        omitted.set(name, (omitted.get(name) ?? 0) + 1);
      }
  };
  const sources: Project['sources'] = [],
    sourceIds = new Map<string, string>();
  const locate = (r: Record<string, unknown>): { sourceIds: string[]; sourceRefs: SourceRef[] } => {
    const file = str(r.filePath ?? r.file_path ?? r.source_file ?? r.file);
    if (!file) return { sourceIds: [], sourceRefs: [] };
    const absolute = /^(?:[\\/]|[A-Za-z]:)/.test(file),
      clean = safePath(file);
    const location = str(r.source_location),
      parsed = /^(?:L)?(\d+)(?:(?:-|:|\.\.)(?:L)?(\d+))?$/.exec(location);
    const line = positive(
      r.startLine ?? r.line ?? r.lineNumber ?? record(r.location).startLine ?? parsed?.[1],
    );
    const endLine = positive(r.endLine ?? record(r.location).endLine ?? parsed?.[2]);
    if (location && !parsed)
      warnings.push(`来源 ${clean} 的位置格式无法解析：${location.slice(0, 120)}`);
    if (endLine && (!line || endLine < line)) throw new Error(`来源范围无效：${clean}`);
    if (!sourceIds.has(file)) {
      const id = `source:${sources.length}`;
      sourceIds.set(file, id);
      sources.push({
        id,
        path: absolute ? `external/${sources.length}/${clean}` : clean,
        ...(absolute ? { originalPath: file.slice(0, 1000) } : {}),
        language: str(r.language, 'text'),
        content: '',
        hash: '',
        startLine: line ?? 1,
      });
      if (absolute)
        warnings.push(`绝对来源 ${file.slice(0, 180)} 保留为外部索引，未映射到本地仓库`);
    }
    const id = sourceIds.get(file)!;
    const source = sources.find((s) => s.id === id)!;
    source.startLine = Math.min(source.startLine, line ?? source.startLine);
    return {
      sourceIds: [id],
      sourceRefs: line ? [{ sourceId: id, line, ...(endLine ? { endLine } : {}) }] : [],
    };
  };
  const layers = array(raw.layers).map(record);
  noteUnknown(meta, ['name', 'description', 'gitCommitHash', 'revision'], ua ? 'project' : 'graph');
  layers.forEach((layer) => noteUnknown(layer, ['name', 'nodeIds'], 'layers'));
  const nodes: Project['nodes'] = nodeRows.map((n, i) => {
    noteUnknown(
      n,
      [
        'id',
        'name',
        'label',
        'type',
        'kind',
        'filePath',
        'file_path',
        'source_file',
        'file',
        'language',
        'source_location',
        'line',
        'startLine',
        'endLine',
        'lineNumber',
        'location',
        'summary',
        'description',
        'community',
        'layer',
        'tags',
        'languageNotes',
      ],
      'nodes',
    );
    return {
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
      ...locate(n),
      conceptIds: [],
      tags: strings(n.tags),
      ...(typeof n.languageNotes === 'string' ? { languageNotes: n.languageNotes } : {}),
    };
  });
  const edges: Project['edges'] = edgeRows.map((e, i) => {
    noteUnknown(
      e,
      [
        'id',
        'source',
        'target',
        '_src',
        '_tgt',
        'type',
        'relation',
        'label',
        'confidence',
        'evidence',
        'origin',
        'description',
        'explanation',
        'rationale',
        'weight',
        'direction',
        'source_file',
        'source_location',
        'filePath',
        'file_path',
        'file',
        'line',
        'startLine',
        'endLine',
      ],
      'edges',
    );
    if ('_src' in e !== '_tgt' in e)
      throw new Error('Graphify 方向标记不完整：_src 与 _tgt 必须同时提供');
    const from = e._src ?? e.source,
      to = e._tgt ?? e.target;
    const source = ids.get(str(record(from).id ?? from)),
      target = ids.get(str(record(to).id ?? to));
    if (!source || !target) throw new Error(`第 ${i + 1} 条关系引用不存在的节点`);
    const originalEvidence = str(e.confidence ?? e.evidence ?? e.origin);
    const tag = originalEvidence.toUpperCase();
    const evidence =
      tag === 'EXTRACTED' ? 'extracted' : tag === 'AMBIGUOUS' ? 'ambiguous' : 'inferred';
    const rawDirection = str(
      e.direction,
      '_src' in e ? 'forward' : raw.directed === false ? 'undirected' : 'forward',
    ).toLowerCase();
    const direction = ['bidirectional', 'both'].includes(rawDirection)
      ? 'bidirectional'
      : rawDirection === 'undirected'
        ? 'undirected'
        : 'forward';
    if (
      rawDirection &&
      !['forward', 'unidirectional', 'bidirectional', 'both', 'undirected'].includes(rawDirection)
    )
      warnings.push(`关系 ${i} 的未知方向 ${rawDirection.slice(0, 80)} 按 source → target 保留`);
    return {
      id: `e:${i}`,
      ...(e.id !== undefined ? { originalId: str(e.id).slice(0, 1000) } : {}),
      source,
      target,
      kind: str(e.type ?? e.relation ?? e.label, 'related').slice(0, 80),
      evidence,
      ...(tag ? { originalEvidence: originalEvidence.slice(0, 100) } : {}),
      ...(e.label !== undefined ? { label: str(e.label).slice(0, 2000) } : {}),
      ...(e.rationale !== undefined ? { rationale: str(e.rationale).slice(0, 2000) } : {}),
      direction,
      ...(typeof e.weight === 'number' ? { weight: e.weight } : {}),
      ...locate(e),
      explanation: str(
        e.description ?? e.explanation ?? e.rationale,
        evidence === 'ambiguous'
          ? '上游标记为歧义关系，需要进一步核实。'
          : evidence === 'extracted'
            ? '上游标记为提取关系；未作运行验证。'
            : '上游关系没有直接证据，保守显示为推断。',
      ).slice(0, 2000),
    };
  });
  const tour: Project['tour'] = array(raw.tour)
    .map(record)
    .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .map((t, i) => {
      noteUnknown(t, ['id', 'order', 'title', 'description', 'nodeIds', 'languageLesson'], 'tour');
      const targets = strings(t.nodeIds).map((key) => {
        const id = ids.get(key);
        if (!id) throw new Error(`导览引用不存在：${key}`);
        return id;
      });
      return {
        id: `tour:${i}`,
        title: str(t.title, `阅读第 ${i + 1} 步`),
        description: str(t.description, '沿选定节点了解项目。'),
        nodeIds: targets,
        ...(typeof t.languageLesson === 'string' ? { languageLesson: t.languageLesson } : {}),
      };
    });
  noteUnknown(
    raw,
    [
      'nodes',
      'edges',
      'links',
      'project',
      'graph',
      'tour',
      'layers',
      'name',
      'directed',
      'multigraph',
    ],
    'root',
  );
  for (const [field, count] of [...omitted].slice(0, 60))
    warnings.push(`未映射上游字段 ${field}（${count} 处），未计入已保留能力`);
  if (omitted.size > 60) warnings.push(`另有 ${omitted.size - 60} 类上游字段未映射`);
  const p = validateProject({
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
    tour,
    warnings: [
      '导入图谱没有原始文件快照/hash；来源位置保留但尚未核验。',
      '图谱权重仅为上游元数据，不是正确概率。',
      ...warnings.slice(0, 450),
    ],
  });
  if (!p.tour.length) p.tour = buildReadingPlan(p).steps;
  return validateProject(p);
}
