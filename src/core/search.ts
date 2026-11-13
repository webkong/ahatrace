import type { GraphNode, Project, Source } from './project';
import type { SourceRef } from './evidence';

export interface SearchOptions {
  query: string;
  limit?: number;
  /** Search saved source bodies and return bounded hit windows. Never reads local files. */
  includeSource?: boolean;
  /** Explicit Agent/user mapping, restricted to vocabulary present in this snapshot. */
  vocabulary?: Record<string, string[]>;
}
type Field =
  'id' | 'label' | 'originalId' | 'path' | 'tag' | 'summary' | 'layer' | 'languageNotes' | 'body';
interface Signal {
  term: string;
  field: Field;
  match: 'exact' | 'substring';
}
interface Hit {
  sourceId: string;
  line: number;
  column: number;
  length: number;
}
interface Snippet {
  line: number;
  endLine: number;
  /** One-based UTF-16 columns; endColumn is exclusive. */
  column: number;
  endColumn: number;
  hitColumn: number;
  text: string;
  truncated: boolean;
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Deterministic lexical retrieval. Scores express ranking, never evidence confidence. */
export function searchProject(project: Project, options: SearchOptions) {
  const query = options.query?.trim();
  if (!query) throw new Error('检索关键词不能为空，请用 --query 提供名称、路径或字面词');
  const literals = new Map(query.split(/\s+/).map((term) => [term.toLowerCase(), term]));
  const terms = [...literals.keys()];
  if (query.length > 300 || terms.length > 12)
    throw new Error('检索限 300 字符、12 个空格分隔的字面词');
  const limit = options.limit ?? 12;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new Error('检索结果上限必须为 1–50 的整数');
  const bySource = new Map(project.sources.map((s) => [s.id, s]));
  const vocabulary = options.vocabulary === undefined ? {} : options.vocabulary;
  if (!vocabulary || typeof vocabulary !== 'object' || Array.isArray(vocabulary))
    throw new Error('词表必须为关键词到词数组的对象');
  if (Object.keys(vocabulary).length > 12) throw new Error('词表最多 12 项');
  const corpus = project.nodes
    .flatMap((n) => [n.label, n.id, n.originalId ?? '', n.summary, ...(n.tags ?? [])])
    .concat(project.sources.map((s) => s.path))
    .join('\n')
    .toLowerCase();
  for (const [key, values] of Object.entries(vocabulary)) {
    if (
      !key.trim() ||
      !Array.isArray(values) ||
      !values.length ||
      values.length > 6 ||
      values.some(
        (s) =>
          typeof s !== 'string' ||
          !s.trim() ||
          s.length > 100 ||
          /\s/.test(s) ||
          !corpus.includes(s.toLowerCase()),
      )
    )
      throw new Error('词表必须显式映射到当前图谱已有的字面名称/路径/职责词，每项 1–6 个词');
  }
  const alternatives = terms.map((term) => [
    ...new Set([term, ...(vocabulary[term] ?? []).map((s) => s.toLowerCase())]),
  ]);
  const patterns = terms.map(
    (term) =>
      new RegExp([literals.get(term)!, ...(vocabulary[term] ?? [])].map(escape).join('|'), 'iu'),
  );
  const bodyCache = new Map<string, { lines: string[]; hits: Hit[][] }>();
  const missingBodies = new Set<string>();
  const nodeSources = (node: GraphNode) =>
    [...new Set([...node.sourceIds, ...(node.sourceRefs ?? []).map((r) => r.sourceId)])]
      .map((id) => bySource.get(id)!)
      .sort((a, b) => compare(a.path, b.path) || compare(a.id, b.id));
  const bodyIndex = (source: Source) => {
    let cached = bodyCache.get(source.id);
    if (cached) return cached;
    if (!source.content) missingBodies.add(source.id);
    const lines = source.content ? source.content.split('\n') : [];
    if (source.content.endsWith('\n')) lines.pop();
    const hits = patterns.map((pattern) => {
      const matches: Hit[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = source.startLine + i;
        if (source.endLine !== undefined && line > source.endLine) break;
        const match = pattern.exec(lines[i]);
        if (match)
          matches.push({
            sourceId: source.id,
            line,
            column: match.index + 1,
            length: match[0].length,
          });
      }
      return matches;
    });
    cached = { lines, hits };
    bodyCache.set(source.id, cached);
    return cached;
  };
  const firstInRange = (hits: Hit[], refs: SourceRef[]) => {
    if (!refs.length) return hits[0];
    let first: Hit | undefined;
    for (const ref of refs) {
      let low = 0,
        high = hits.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (hits[mid].line < ref.line) low = mid + 1;
        else high = mid;
      }
      const hit = hits[low];
      if (hit && hit.line <= (ref.endLine ?? ref.line) && (!first || hit.line < first.line))
        first = hit;
    }
    return first;
  };
  const ranked = project.nodes
    .flatMap((node) => {
      const sources = nodeSources(node);
      const fields: { field: Field; text: string; exact: number; substring: number }[] = [
        { field: 'id', text: node.id, exact: 120, substring: 60 },
        { field: 'label', text: node.label, exact: 100, substring: 50 },
        { field: 'originalId', text: node.originalId ?? '', exact: 95, substring: 45 },
        ...sources.map((s) => ({ field: 'path' as const, text: s.path, exact: 80, substring: 40 })),
        ...(node.tags ?? []).map((tag) => ({
          field: 'tag' as const,
          text: tag,
          exact: 70,
          substring: 35,
        })),
        { field: 'summary', text: node.summary, exact: 20, substring: 12 },
        { field: 'layer', text: node.layer, exact: 15, substring: 8 },
        { field: 'languageNotes', text: node.languageNotes ?? '', exact: 10, substring: 5 },
      ];
      const signals: Signal[] = [];
      const hits: Hit[] = [];
      let score = 0;
      for (const [index, term] of terms.entries()) {
        let best: { field: Field; match: Signal['match']; points: number } | undefined;
        for (const field of fields) {
          const text = field.text.toLowerCase();
          if (!alternatives[index].some((word) => text.includes(word))) continue;
          const match = alternatives[index].includes(text) ? 'exact' : 'substring';
          const points = field[match];
          if (!best || points > best.points) best = { field: field.field, match, points };
        }
        if (options.includeSource) {
          for (const source of sources) {
            const ref = firstInRange(
              bodyIndex(source).hits[index],
              (node.sourceRefs ?? []).filter((r) => r.sourceId === source.id),
            );
            if (!ref) continue;
            if (
              !hits.some(
                (h) =>
                  h.sourceId === ref.sourceId && h.line === ref.line && h.column === ref.column,
              )
            )
              hits.push(ref);
            best ??= { field: 'body', match: 'substring', points: 3 };
          }
        }
        if (!best) return [];
        score += best.points;
        signals.push({ term, field: best.field, match: best.match });
      }
      return [{ node, sources, score, signals, hits }];
    })
    .sort((a, b) => b.score - a.score || compare(a.node.id, b.node.id));
  if (!ranked.length)
    throw new Error(
      '检索未匹配任何节点；请调整字面词、扫描范围或显式用 --include-source 检索已保存正文，不能据此断言项目没有该功能',
    );

  let totalText = 0;
  let sourceTextTruncated = false;
  const usedBySource = new Map<string, number>();
  const matches = ranked.slice(0, limit).map(({ node, sources, score, signals, hits }) => ({
    nodeId: node.id,
    label: node.label,
    kind: node.kind,
    layer: node.layer,
    summary: node.summary,
    score,
    signals,
    sourceRefs: node.sourceRefs ?? [],
    sources: sources.map(({ content: _content, ...metadata }) => {
      if (!options.includeSource) return metadata;
      const allHits = hits
        .filter((h) => h.sourceId === metadata.id)
        .sort((a, b) => a.line - b.line || a.column - b.column);
      const snippets: Snippet[] = [];
      for (const hit of allHits.slice(0, 3)) {
        const available = Math.min(
          600,
          3000 - (usedBySource.get(metadata.id) ?? 0),
          24000 - totalText,
        );
        if (available < hit.length) break;
        const line = bodyCache.get(metadata.id)!.lines[hit.line - metadata.startLine];
        let start = Math.max(0, hit.column - 1 - Math.min(100, available - hit.length));
        // Do not split surrogate pairs at a clipping boundary.
        if (start && /[\uDC00-\uDFFF]/.test(line[start])) start++;
        let end = Math.min(line.length, start + available);
        if (end < line.length && /[\uDC00-\uDFFF]/.test(line[end])) end--;
        const text = line.slice(start, end);
        snippets.push({
          line: hit.line,
          endLine: hit.line,
          column: start + 1,
          endColumn: end + 1,
          hitColumn: hit.column,
          text,
          truncated: text.length < line.length,
        });
        totalText += text.length;
        usedBySource.set(metadata.id, (usedBySource.get(metadata.id) ?? 0) + text.length);
      }
      const snippetsOmitted = snippets.length < allHits.length;
      sourceTextTruncated ||= snippetsOmitted || snippets.some((s) => s.truncated);
      return { ...metadata, snippets, snippetsOmitted };
    }),
  }));
  const returnedIds = new Set(matches.map((m) => m.nodeId));
  const names = new Map<string, typeof ranked>();
  for (const match of ranked) {
    const key = match.node.label.toLowerCase();
    names.set(key, [...(names.get(key) ?? []), match]);
  }
  const ambiguities = [...names.values()]
    .filter((group) => group.length > 1)
    .map((group) => ({
      label: group[0].node.label,
      nodeIds: group.map((m) => m.node.id),
      returnedNodeIds: group.filter((m) => returnedIds.has(m.node.id)).map((m) => m.node.id),
    }));
  return {
    project: { id: project.id, title: project.title, revision: project.revision },
    query,
    terms,
    expansion: terms.map((term, i) => ({
      term,
      alternatives: alternatives[i],
      basis: alternatives[i].length > 1 ? 'explicit-vocabulary' : 'literal',
    })),
    totalMatches: ranked.length,
    truncated: ranked.length > matches.length,
    matches,
    ambiguities,
    bodySearch: {
      enabled: Boolean(options.includeSource),
      inspectedSources: bodyCache.size,
      sourcesWithoutContent: [...missingBodies].sort(compare),
    },
    sourceTextChars: totalText,
    sourceTextTruncated,
    diagnostics: [
      ...(ambiguities.length
        ? [
            '存在同名候选；结合路径和来源核对后，用明确 nodeId 交给 context/plan，不能自动选取最高分符号。',
          ]
        : []),
      ...(ranked.length > matches.length
        ? [
            `仅返回前 ${matches.length} 个，另有 ${ranked.length - matches.length} 个匹配；请增加 --limit 或加入路径词缩小范围。`,
          ]
        : []),
      ...(missingBodies.size
        ? [`${missingBodies.size} 份来源没有正文，不能对其进行正文检索。`]
        : []),
      ...(sourceTextTruncated
        ? ['命中片段受每来源 3000 字符、合计 24000 字符及每条窗口限制；请按真实行列补读。']
        : []),
    ],
    note: '这是已保存材料的词面检索；分数仅用于排序，不是正确概率或语义完整性。正文不读取本地文件，不证明来源当前新鲜度；命中也不证明调用或运行行为。',
  };
}
