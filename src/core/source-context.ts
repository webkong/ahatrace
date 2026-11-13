import type { Source } from './project';
import type { SourceRef } from './evidence';

interface LineRange {
  line: number;
  endLine: number;
}
interface ContextSnippet extends LineRange {
  /** One-based UTF-16 columns; endColumn is exclusive. */
  column: number;
  endColumn: number;
  text: string;
  truncated: boolean;
}
interface OmittedRange extends LineRange {
  reason: 'missing-content' | 'outside-snapshot' | 'budget';
}
const separator = '\n…\n';

function mergeRanges(refs: SourceRef[]): LineRange[] {
  const ranges = refs
    .map((r) => ({ line: r.line, endLine: r.endLine ?? r.line }))
    .sort((a, b) => a.line - b.line || a.endLine - b.endLine);
  const merged: LineRange[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.line <= last.endLine + 1)
      last.endLine = Math.max(last.endLine, range.endLine);
    else merged.push({ ...range });
  }
  return merged;
}

/** Extract saved evidence only. Never accesses a filesystem or changes a snapshot. */
export function sourceContext(source: Source, refs: SourceRef[], budget: number) {
  const { content, ...metadata } = source;
  const lines = content ? content.split('\n') : [];
  if (content.endsWith('\n')) lines.pop();
  const snapshotEnd = Math.min(source.startLine + lines.length - 1, source.endLine ?? Infinity);
  const requestedRanges = refs.length
    ? mergeRanges(refs)
    : [
        {
          line: source.startLine,
          endLine: source.endLine ?? Math.max(source.startLine, snapshotEnd),
        },
      ];
  const snippets: ContextSnippet[] = [];
  const omittedRanges: OmittedRange[] = [];
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length + 1;
  }
  let excerpt = '';
  const availableBudget = Math.max(0, Math.min(3000, budget));
  for (const range of requestedRanges) {
    if (!content) {
      omittedRanges.push({ ...range, reason: 'missing-content' });
      continue;
    }
    const line = Math.max(range.line, source.startLine);
    const endLine = Math.min(range.endLine, snapshotEnd);
    if (line > endLine) {
      omittedRanges.push({ ...range, reason: 'outside-snapshot' });
      continue;
    }
    if (range.line < line)
      omittedRanges.push({ line: range.line, endLine: line - 1, reason: 'outside-snapshot' });
    const prefix = snippets.length ? separator : '';
    const remaining = availableBudget - excerpt.length - prefix.length;
    if (remaining <= 0) {
      omittedRanges.push({ line, endLine, reason: 'budget' });
    } else {
      const startIndex = line - source.startLine;
      const endIndex = endLine - source.startLine;
      const start = offsets[startIndex];
      // Keep internal CRLF intact; columns exclude the final line terminator.
      const end = offsets[endIndex] + lines[endIndex].replace(/\r$/, '').length;
      let stop = Math.min(end, start + remaining);
      // A UTF-16 budget must not split a surrogate pair or a CRLF terminator.
      if (
        stop < end &&
        ((content.charCodeAt(stop - 1) >= 0xd800 &&
          content.charCodeAt(stop - 1) <= 0xdbff &&
          content.charCodeAt(stop) >= 0xdc00 &&
          content.charCodeAt(stop) <= 0xdfff) ||
          (content[stop - 1] === '\r' && content[stop] === '\n'))
      )
        stop--;
      if (stop === start && end > start) {
        omittedRanges.push({ line, endLine, reason: 'budget' });
      } else {
        let lastIndex = startIndex;
        while (lastIndex < endIndex && offsets[lastIndex + 1] <= stop) lastIndex++;
        const lastLine = source.startLine + lastIndex;
        const endColumn =
          Math.min(stop - offsets[lastIndex], lines[lastIndex].replace(/\r$/, '').length) + 1;
        const text = content.slice(start, stop);
        const truncated = stop < end;
        snippets.push({ line, endLine: lastLine, column: 1, endColumn, text, truncated });
        excerpt += prefix + text;
        if (truncated)
          omittedRanges.push({
            line:
              stop >= offsets[lastIndex] + lines[lastIndex].replace(/\r$/, '').length
                ? lastLine + 1
                : lastLine,
            endLine,
            reason: 'budget',
          });
      }
    }
    if (range.endLine > endLine)
      omittedRanges.push({ line: endLine + 1, endLine: range.endLine, reason: 'outside-snapshot' });
  }
  return {
    ...metadata,
    selection: refs.length ? ('references' as const) : ('file-start' as const),
    requestedRanges,
    snippets,
    // Legacy callers can still read excerpt; gaps are explicitly separated.
    excerpt,
    truncated: omittedRanges.length > 0,
    omittedRanges,
  };
}
