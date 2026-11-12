export interface DiffSpan {
  startLine: number;
  lineCount: number;
  text: string;
  truncated: boolean;
}
export type SourceDifference =
  | { status: 'unchanged' }
  | { status: 'unavailable'; reason: string }
  | {
      status: 'compared';
      scope: 'file' | 'excerpt';
      precision: 'line' | 'coarse';
      reason?: string;
      beforeLines: number;
      afterLines: number;
      removedLines: number;
      addedLines: number;
      totalHunks: number;
      omittedHunks: number;
      truncated: boolean;
      hunks: { before: DiffSpan; after: DiffSpan }[];
    };

// Bounds are independent of the Project input limit and of review-candidate propagation.
const maxInputChars = 160000;
const maxCells = 1000000;
const maxHunks = 20;
export const sourceDiffTextLimit = 3000;
export const sourceDiffTotalTextLimit = 24000;
const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const clip = (text: string, budget: number) => {
  let result = text.slice(0, budget);
  if (result.length < text.length && /[\uD800-\uDBFF]$/.test(result)) result = result.slice(0, -1);
  return result;
};

/** Compare text at fixed source coordinates; never infer relocation or semantic validity. */
export function compareSourceText(
  before: string,
  after: string,
  options: { startLine?: number; scope?: 'file' | 'excerpt'; textBudget?: number } = {},
): SourceDifference {
  const startLine = options.startLine ?? 1;
  let budget = options.textBudget ?? sourceDiffTextLimit;
  if (!Number.isSafeInteger(startLine) || startLine < 1)
    throw new Error('差异起始行必须是正安全整数');
  if (!Number.isInteger(budget) || budget < 0 || budget > sourceDiffTextLimit)
    throw new Error('差异正文预算必须为 0–3000 的整数');
  if (before.length > maxInputChars || after.length > maxInputChars)
    return { status: 'unavailable', reason: '差异单侧正文超过 160000 字符，需缩小来源片段' };
  if (before === after) return { status: 'unchanged' };
  const oldLines = linesOf(before),
    newLines = linesOf(after);
  let prefix = 0,
    suffix = 0;
  while (
    prefix < Math.min(oldLines.length, newLines.length) &&
    oldLines[prefix] === newLines[prefix]
  )
    prefix++;
  while (
    suffix < Math.min(oldLines.length, newLines.length) - prefix &&
    oldLines[oldLines.length - suffix - 1] === newLines[newLines.length - suffix - 1]
  )
    suffix++;
  const n = oldLines.length - prefix - suffix,
    m = newLines.length - prefix - suffix;
  type Range = { oldStart: number; newStart: number; removed: number; added: number };
  const ranges: Range[] = [];
  const coarse = n > 0 && m > 0 && (n + 1) * (m + 1) > maxCells;
  if (coarse || !n || !m) ranges.push({ oldStart: prefix, newStart: prefix, removed: n, added: m });
  else {
    const columns = m + 1;
    const lcs = new Uint32Array((n + 1) * columns);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lcs[i * columns + j] =
          oldLines[prefix + i] === newLines[prefix + j]
            ? 1 + lcs[(i + 1) * columns + j + 1]
            : Math.max(lcs[(i + 1) * columns + j], lcs[i * columns + j + 1]);
    let i = 0,
      j = 0;
    let pending: Range | undefined;
    const flush = () => {
      if (pending) ranges.push(pending);
      pending = undefined;
    };
    while (i < n || j < m) {
      if (i < n && j < m && oldLines[prefix + i] === newLines[prefix + j]) {
        flush();
        i++;
        j++;
      } else {
        pending ??= { oldStart: prefix + i, newStart: prefix + j, removed: 0, added: 0 };
        if (i < n && (j === m || lcs[(i + 1) * columns + j] >= lcs[i * columns + j + 1])) {
          pending.removed++;
          i++;
        } else {
          pending.added++;
          j++;
        }
      }
    }
    flush();
  }
  const hunks = ranges.slice(0, maxHunks).map((range) => {
    const oldText = oldLines.slice(range.oldStart, range.oldStart + range.removed).join('');
    const newText = newLines.slice(range.newStart, range.newStart + range.added).join('');
    let oldBudget = Math.min(oldText.length, Math.floor(budget / 2));
    const newBudget = Math.min(newText.length, budget - oldBudget);
    oldBudget += Math.min(oldText.length - oldBudget, budget - oldBudget - newBudget);
    const oldClip = clip(oldText, oldBudget),
      newClip = clip(newText, newBudget);
    budget -= oldClip.length + newClip.length;
    return {
      before: {
        startLine: startLine + range.oldStart,
        lineCount: range.removed,
        text: oldClip,
        truncated: oldClip.length < oldText.length,
      },
      after: {
        startLine: startLine + range.newStart,
        lineCount: range.added,
        text: newClip,
        truncated: newClip.length < newText.length,
      },
    };
  });
  return {
    status: 'compared',
    scope: options.scope ?? 'file',
    precision: coarse ? 'coarse' : 'line',
    ...(coarse ? { reason: '行对齐超过 1000000 单元预算，公共首尾之间作为整体替换区间' } : {}),
    beforeLines: oldLines.length,
    afterLines: newLines.length,
    removedLines: ranges.reduce((sum, r) => sum + r.removed, 0),
    addedLines: ranges.reduce((sum, r) => sum + r.added, 0),
    totalHunks: ranges.length,
    omittedHunks: Math.max(0, ranges.length - hunks.length),
    truncated:
      hunks.length < ranges.length || hunks.some((h) => h.before.truncated || h.after.truncated),
    hunks,
  };
}
