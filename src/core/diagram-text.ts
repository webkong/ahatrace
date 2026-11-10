// Shared estimates are conservative; browser checks verify the actual glyph boxes.
export function diagramTextWidth(value: string, size: number) {
  return [...value].reduce(
    (sum, char) =>
      sum + size * (/[\u0020-\u007e]/.test(char) ? (/[MW@#%]/.test(char) ? 0.88 : 0.6) : 1.04),
    0,
  );
}

export function wrapDiagramText(value: string, width: number, size: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split('\n')) {
    let line = '';
    for (const token of paragraph.match(/[A-Za-z0-9_./:+-]+|\s+|[^\s]/gu) ?? []) {
      const parts = diagramTextWidth(token, size) > width ? [...token] : [token];
      for (const part of parts) {
        if (line && diagramTextWidth(line + part, size) > width) {
          lines.push(line.trim());
          line = '';
        }
        line += line ? part : part.trimStart();
      }
    }
    lines.push(line.trim());
  }
  return lines;
}
