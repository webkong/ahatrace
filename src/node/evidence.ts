import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Project, Source } from '../core/project';
import { indexSourceUsage, type SourceCheck } from '../core/evidence';
import {
  compareSourceText,
  sourceDiffTextLimit,
  sourceDiffTotalTextLimit,
  type SourceDifference,
} from '../core/source-diff';

export type { SourceCheck } from '../core/evidence';
const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const inside = (root: string, file: string) => {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/** Verify bytes/ranges, not the semantic truth of the author's assertions. Never run target code. */
export async function verifySources(
  project: Project,
  repositoryRoot: string,
  options: { includeDiff?: boolean } = {},
): Promise<SourceCheck[]> {
  const root = await realpath(repositoryRoot);
  const references = indexSourceUsage(project);
  const checks: SourceCheck[] = [];
  let diffBudget = sourceDiffTotalTextLimit;
  for (const source of project.sources) {
    const use = references.get(source.id);
    const base = { sourceId: source.id, path: source.path, affected: [...(use?.affected ?? [])] };
    let currentContent: string | undefined;
    const checkSource = async (): Promise<SourceCheck> => {
      if (source.originalPath)
        return { ...base, status: 'unverified', reason: '外部绝对路径尚未显式映射到本地仓库' };
      try {
        const file = await realpath(path.resolve(root, source.path));
        if (!inside(root, file)) throw new Error('来源路径或软链接越过仓库边界');
        if ((await stat(file)).size > 8 * 1024 * 1024)
          throw new Error('来源超过核验读取上限 8 MiB');
        const bytes = await readFile(file);
        const content = bytes.toString('utf8');
        currentContent = content;
        const lines = content.split('\n');
        const lineCount = content ? lines.length - (content.endsWith('\n') ? 1 : 0) : 0;
        if (
          (use?.refs ?? []).some((r) => (r.endLine ?? r.line) > lineCount) ||
          source.startLine > Math.max(1, lineCount) ||
          (source.endLine ?? 0) > lineCount
        ) {
          return { ...base, status: 'stale', reason: '引用行号超出当前文件范围' };
        }
        if (!/^[a-f0-9]{64}$/i.test(source.hash)) {
          return {
            ...base,
            status: 'unverified',
            reason: '文件可读取，但缺少有效快照 SHA256，不能确认材料新鲜度',
          };
        }
        const excerpt =
          source.hashScope === 'excerpt' ||
          (source.hashScope === undefined && source.startLine > 1);
        let candidates: (string | Buffer)[];
        if (!excerpt) candidates = [bytes];
        else {
          const count = source.content
            ? source.content.split('\n').length - (source.content.endsWith('\n') ? 1 : 0)
            : undefined;
          const end = source.endLine ?? (count ? source.startLine + count - 1 : undefined);
          if (!end) {
            return {
              ...base,
              status: 'unverified',
              reason: '片段缺少结束行，无法核验已移除正文的快照',
            };
          }
          if (end > lineCount) {
            return { ...base, status: 'stale', reason: '快照片段超出当前文件范围' };
          }
          if (
            (use?.refs ?? []).some((r) => r.line < source.startLine || (r.endLine ?? r.line) > end)
          ) {
            return {
              ...base,
              status: 'unverified',
              reason: '精确引用超出已保存快照片段，不能核验整条断言的来源',
            };
          }
          const slice = lines.slice(source.startLine - 1, end).join('\n');
          candidates = [slice, slice + '\n'];
        }
        const current = candidates.some((text) => hash(text) === source.hash.toLowerCase());
        return {
          ...base,
          status: current ? 'current' : 'stale',
          reason: current
            ? '当前来源字节与快照一致；不代表断言语义已审查'
            : '当前来源与快照 SHA256 不一致，需要重新核实关联内容',
        };
      } catch (error) {
        return {
          ...base,
          status: 'stale',
          reason: error instanceof Error ? error.message : String(error),
        };
      }
    };
    const check = await checkSource();
    if (options.includeDiff) {
      check.diff = sourceDifference(
        source,
        check,
        currentContent,
        Math.min(sourceDiffTextLimit, diffBudget),
      );
      if (check.diff.status === 'compared')
        diffBudget -= check.diff.hunks.reduce(
          (sum, h) => sum + h.before.text.length + h.after.text.length,
          0,
        );
    }
    checks.push(check);
  }
  return checks;
}

function sourceDifference(
  source: Source,
  check: SourceCheck,
  currentContent: string | undefined,
  textBudget: number,
): SourceDifference {
  if (check.status === 'current') return { status: 'unchanged' };
  if (currentContent === undefined)
    return { status: 'unavailable', reason: `未读取当前来源：${check.reason}` };
  if (!/^[a-f0-9]{64}$/i.test(source.hash))
    return { status: 'unavailable', reason: '缺少有效快照 SHA256，不能提供可信基线差异' };
  if (hash(source.content) !== source.hash.toLowerCase())
    return {
      status: 'unavailable',
      reason: source.content
        ? '保存正文与快照 hash 不一致，不能作为完整差异基线'
        : '材料已移除快照正文，无法生成新旧文本差异',
    };
  const excerpt =
    source.hashScope === 'excerpt' || (source.hashScope === undefined && source.startLine > 1);
  let current = currentContent;
  if (excerpt) {
    const lines = currentContent.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    if (source.startLine > lines.length + 1)
      return {
        status: 'unavailable',
        reason: '当前文件已短于片段起点，无法提供可对齐的新行号窗口',
      };
    const count = source.content.match(/[^\n]*\n|[^\n]+$/g)?.length ?? 0;
    const end = source.endLine ?? source.startLine + count - 1;
    if (end < source.startLine)
      return { status: 'unavailable', reason: '片段缺少有效结束行，无法确定当前比较窗口' };
    if (count !== end - source.startLine + 1)
      return {
        status: 'unavailable',
        reason: '保存正文行数与片段范围不一致，不能作为完整差异基线',
      };
    current = lines.slice(source.startLine - 1, end).join('');
    // Legacy excerpt hashes accept a missing trailing LF, matching verifySources above.
    if (!source.content.endsWith('\n') && current.endsWith('\n')) current = current.slice(0, -1);
  }
  return compareSourceText(source.content, current, {
    startLine: excerpt ? source.startLine : 1,
    scope: excerpt ? 'excerpt' : 'file',
    textBudget,
  });
}
