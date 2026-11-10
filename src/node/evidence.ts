import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Project } from '../core/project';
import { diagramSourceRefs, type SourceRef } from '../core/evidence';

export interface SourceCheck {
  sourceId: string;
  path: string;
  status: 'current' | 'stale' | 'unverified';
  reason: string;
  affected: string[];
}
const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const inside = (root: string, file: string) => {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/** Verify bytes/ranges, not the semantic truth of the author's assertions. Never run target code. */
export async function verifySources(
  project: Project,
  repositoryRoot: string,
): Promise<SourceCheck[]> {
  const root = await realpath(repositoryRoot);
  const references = new Map<string, { refs: SourceRef[]; affected: Set<string> }>();
  const add = (id: string, refs: SourceRef[], sourceIds: string[] = []) => {
    for (const key of new Set([...sourceIds, ...refs.map((r) => r.sourceId)])) {
      const entry = references.get(key) ?? { refs: [], affected: new Set<string>() };
      entry.affected.add(id);
      entry.refs.push(...refs.filter((r) => r.sourceId === key));
      references.set(key, entry);
    }
  };
  project.nodes.forEach((n) => add(`node:${n.id}`, n.sourceRefs ?? [], n.sourceIds));
  project.edges.forEach((e) => add(`edge:${e.id}`, e.sourceRefs ?? [], e.sourceIds));
  project.concepts.forEach((c) => add(`concept:${c.id}`, c.sourceRefs ?? [], c.sourceIds));
  project.tour.forEach((t) => add(`tour:${t.id}`, t.sourceRefs ?? []));
  project.diagrams.forEach((d) => add(`diagram:${d.id}`, diagramSourceRefs(d), d.sourceIds));
  const checks: SourceCheck[] = [];
  for (const source of project.sources) {
    const use = references.get(source.id);
    const base = { sourceId: source.id, path: source.path, affected: [...(use?.affected ?? [])] };
    if (source.originalPath) {
      checks.push({ ...base, status: 'unverified', reason: '外部绝对路径尚未显式映射到本地仓库' });
      continue;
    }
    try {
      const file = await realpath(path.resolve(root, source.path));
      if (!inside(root, file)) throw new Error('来源路径或软链接越过仓库边界');
      if ((await stat(file)).size > 8 * 1024 * 1024) throw new Error('来源超过核验读取上限 8 MiB');
      const bytes = await readFile(file);
      const content = bytes.toString('utf8');
      const lines = content.split('\n');
      const lineCount = content ? lines.length - (content.endsWith('\n') ? 1 : 0) : 0;
      if (
        (use?.refs ?? []).some((r) => (r.endLine ?? r.line) > lineCount) ||
        source.startLine > Math.max(1, lineCount) ||
        (source.endLine ?? 0) > lineCount
      ) {
        checks.push({ ...base, status: 'stale', reason: '引用行号超出当前文件范围' });
        continue;
      }
      if (!/^[a-f0-9]{64}$/i.test(source.hash)) {
        checks.push({
          ...base,
          status: 'unverified',
          reason: '文件可读取，但缺少有效快照 SHA256，不能确认材料新鲜度',
        });
        continue;
      }
      const excerpt =
        source.hashScope === 'excerpt' || (source.hashScope === undefined && source.startLine > 1);
      let candidates: (string | Buffer)[];
      if (!excerpt) candidates = [bytes];
      else {
        const count = source.content
          ? source.content.split('\n').length - (source.content.endsWith('\n') ? 1 : 0)
          : undefined;
        const end = source.endLine ?? (count ? source.startLine + count - 1 : undefined);
        if (!end) {
          checks.push({
            ...base,
            status: 'unverified',
            reason: '片段缺少结束行，无法核验已移除正文的快照',
          });
          continue;
        }
        if (end > lineCount) {
          checks.push({ ...base, status: 'stale', reason: '快照片段超出当前文件范围' });
          continue;
        }
        if (
          (use?.refs ?? []).some((r) => r.line < source.startLine || (r.endLine ?? r.line) > end)
        ) {
          checks.push({
            ...base,
            status: 'unverified',
            reason: '精确引用超出已保存快照片段，不能核验整条断言的来源',
          });
          continue;
        }
        const slice = lines.slice(source.startLine - 1, end).join('\n');
        candidates = [slice, slice + '\n'];
      }
      const current = candidates.some((text) => hash(text) === source.hash.toLowerCase());
      checks.push({
        ...base,
        status: current ? 'current' : 'stale',
        reason: current
          ? '当前来源字节与快照一致；不代表断言语义已审查'
          : '当前来源与快照 SHA256 不一致，需要重新核实关联内容',
      });
    } catch (error) {
      checks.push({
        ...base,
        status: 'stale',
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return checks;
}
