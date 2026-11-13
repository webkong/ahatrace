import { diagramFilename } from './diagram-schema';
import type { Project } from './project';

/** A standalone Markdown image, with user-authored titles kept inside its alt text. */
export function diagramImage(title: string, filename: string) {
  const alt = title
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\\/g, '\\\\')
    .replace(/[[\]]/g, '\\$&')
    .replace(/[\r\n]+/g, ' ');
  return `![${alt}](${filename})`;
}

/** Content outside fenced code and HTML comments in our controlled Markdown output. */
export function* guideContentLines(markdown: string) {
  let fence: { character: string; length: number } | undefined;
  let comment = false;
  for (const raw of markdown.split(/\r?\n/)) {
    if (fence) {
      const close = raw.match(/^ {0,3}(`+|~+)\s*$/);
      if (close && close[1][0] === fence.character && close[1].length >= fence.length)
        fence = undefined;
      continue;
    }
    // HTML comments must not turn a hidden example into an actual illustration.
    let line = '',
      offset = 0;
    while (offset < raw.length) {
      const index = raw.indexOf(comment ? '-->' : '<!--', offset);
      if (index < 0) {
        if (!comment) line += raw.slice(offset);
        break;
      }
      if (!comment) line += raw.slice(offset, index);
      offset = index + (comment ? 3 : 4);
      comment = !comment;
    }
    const open = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (open && (open[1][0] !== '`' || !open[2].includes('`'))) {
      fence = { character: open[1][0], length: open[1].length };
      continue;
    }
    yield line;
  }
}

/** Check our controlled standalone image lines, not arbitrary Markdown dialects. */
export function validateGuideReferences(
  project: Project,
  markdown: string,
  artifactPaths: Iterable<string>,
) {
  const artifacts = new Set(artifactPaths);
  const expected = new Set(
    project.diagrams.map((diagram, i) => `diagrams/${diagramFilename(diagram, i)}`),
  );
  const referenced = new Set<string>();
  for (const line of guideContentLines(markdown)) {
    for (const file of ['scope.json', 'experiments.json'])
      if (line.includes(`[${file}](${file})`) && !artifacts.has(file))
        throw new Error(
          `指南${file === 'scope.json' ? '范围清单' : '实验报告'}未纳入交付收据：${file}`,
        );
    const image = line.match(/^!\[(?:\\.|[^\[\]\\])*\]\((diagrams\/[^)]+)\)\s*$/);
    if (!image) continue;
    const filename = image[1];
    const svg = filename.replace(/\.png$/, '.svg');
    if (!expected.has(svg) || !/\.(svg|png)$/.test(filename))
      throw new Error(`指南引用未知图解：${filename}`);
    if (!artifacts.has(filename)) throw new Error(`指南图片未纳入交付收据：${filename}`);
    referenced.add(svg);
  }
  for (const filename of expected)
    if (!referenced.has(filename)) throw new Error(`指南缺少独立图片引用：${filename}`);
}
