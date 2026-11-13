import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Project } from '../core/project';

export interface ScanOptions {
  maxFiles?: number;
  maxBytes?: number;
  /** Literal paths relative to the scan root; files may end in :start-end. */
  sources?: string[];
  engine?: 'builtin' | 'graphify';
  graphifyRoot?: string;
  python?: string;
  cacheDir?: string;
}
interface LineRange {
  start: number;
  end: number;
}
interface Candidate {
  full: string;
  relative: string;
  explicit: boolean;
  whole: boolean;
  ranges: LineRange[];
}
const ignored = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-portable',
  '.next',
  'coverage',
  'build',
  '.venv',
  'vendor',
  '.local',
  'test-results',
]);
const supported = /\.(?:[cm]?[jt]sx?|md|py|go|cs|rs|java|vue|svelte)$/;
export const scanSplitHint = '请按业务模块拆分扫描并分别交付，通过真实来源路径连接跨模块说明';

function selection(value: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('--source 不能为空');
  const match = /^(.*):(\d+)-(\d+)$/.exec(value);
  const relative = match ? match[1] : value;
  if (
    !relative ||
    relative.includes('\0') ||
    relative.includes('\\') ||
    relative.includes(':') ||
    path.posix.isAbsolute(relative) ||
    path.win32.isAbsolute(relative) ||
    relative.split('/').includes('..')
  )
    throw new Error(
      `--source 必须是根目录内的相对路径，禁止上级目录；行范围格式为 :起始行-结束行：${value}`,
    );
  let range: LineRange | undefined;
  if (match) {
    const start = Number(match[2]);
    const end = Number(match[3]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start)
      throw new Error(`--source 行范围必须是递增的正安全整数：${value}`);
    range = { start, end };
  }
  return { relative: path.posix.normalize(relative), range };
}

/** Check every component so an in-root symlink cannot silently redirect a selection. */
async function checkedPath(root: string, relative: string) {
  let current = root;
  for (const part of relative.split('/').filter((p) => p && p !== '.')) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink())
      throw new Error(`扫描路径不能经过软链接：${relative}`);
  }
  return lstat(current);
}

function mergeRanges(ranges: LineRange[]) {
  const merged: LineRange[] = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = merged.at(-1);
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  if (merged.length > 30) throw new Error('同文件合并后超过 30 个片段；请扩大连续范围或拆分材料');
  return merged;
}

/** File acquisition only. Never import or execute any selected source. */
export async function readScanSources(root: string, options: ScanOptions) {
  const maxFiles = options.maxFiles ?? 150;
  const maxBytes = options.maxBytes ?? 6 * 1024 * 1024;
  for (const [name, value] of Object.entries({ maxFiles, maxBytes }))
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error(`${name} 必须是非负安全整数；0 表示取消该预算`);
  if (!(await lstat(root)).isDirectory()) throw new Error('扫描目标必须是目录');
  if (options.sources !== undefined && (!Array.isArray(options.sources) || !options.sources.length))
    throw new Error('--source 至少选择一个路径');
  const candidates = new Map<string, Candidate>();
  const warnings: string[] = [];
  const add = (full: string, explicit: boolean, range?: LineRange) => {
    const relative = path.relative(root, full).split(path.sep).join('/');
    const existing = candidates.get(relative);
    if (existing) {
      existing.explicit ||= explicit;
      existing.whole ||= !range;
      if (range) existing.ranges.push(range);
      return;
    }
    if (maxFiles && candidates.size >= maxFiles)
      throw new Error(
        `扫描超过 ${maxFiles} 个候选文件；可用 --max-files 提高预算或设为 0；${scanSplitHint}`,
      );
    candidates.set(relative, {
      full,
      relative,
      explicit,
      whole: !range,
      ranges: range ? [range] : [],
    });
  };
  async function walk(dir: string, depth = 0): Promise<number> {
    if (depth > 12) {
      warnings.push('跳过超过 12 层的目录');
      return 0;
    }
    let count = 0;
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || ignored.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) count += await walk(full, depth + 1);
      else if (entry.isFile() && supported.test(entry.name)) {
        add(full, false);
        count++;
      }
    }
    return count;
  }
  if (options.sources) {
    for (const value of options.sources) {
      const { relative, range } = selection(value);
      let info;
      try {
        info = await checkedPath(root, relative);
      } catch (error) {
        throw new Error(
          `无法选择 ${value}：${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const full = path.resolve(root, relative);
      if (info.isDirectory()) {
        if (range) throw new Error(`目录不能指定行范围：${value}`);
        if (!(await walk(full)))
          throw new Error(`所选目录没有支持的源文件或 Markdown 文档：${value}`);
      } else if (info.isFile()) add(full, true, range);
      else throw new Error(`所选路径不是普通文件或目录：${value}`);
    }
  } else await walk(root);
  if (!candidates.size) throw new Error('没有找到支持的源文件或 Markdown 文档');
  const sources: Project['sources'] = [];
  let totalBytes = 0;
  let readFiles = 0;
  for (const [index, file] of [...candidates.values()].entries()) {
    const ranges = file.whole ? [] : mergeRanges(file.ranges);
    const limit = file.whole ? 80000 : 8 * 1024 * 1024;
    const invalid = (reason: string) => {
      if (file.explicit) throw new Error(`${file.relative}：${reason}`);
      warnings.push(`跳过${reason}：${file.relative}`);
    };
    const info = await checkedPath(root, file.relative);
    if (!info.isFile()) throw new Error(`来源不再是普通文件：${file.relative}`);
    if (info.size > limit) {
      invalid(
        file.whole ? '大文件（超过 80000 字节，可选择行范围）' : '片段原文件超过读取上限 8 MiB',
      );
      continue;
    }
    const buffer = await readFile(file.full);
    if (buffer.length > limit) {
      invalid(
        file.whole ? '大文件（超过 80000 字节，可选择行范围）' : '片段原文件超过读取上限 8 MiB',
      );
      continue;
    }
    if (buffer.includes(0)) {
      invalid('二进制文件（含 NUL）');
      continue;
    }
    const content = buffer.toString('utf8');
    const lines = ranges.length ? content.split('\n') : [];
    const lineCount = lines.length - (content.endsWith('\n') ? 1 : 0);
    const snapshots = file.whole
      ? [{ content, bytes: buffer, start: 1, end: undefined }]
      : ranges.map((range) => {
          if (!content || range.end > lineCount)
            throw new Error(
              `${file.relative} 行范围 ${range.start}-${range.end} 超出实际 ${content ? lineCount : 0} 行`,
            );
          // Preserve CRLF and whether the selected final line actually has a newline.
          const text =
            lines.slice(range.start - 1, range.end).join('\n') +
            (range.end < lines.length ? '\n' : '');
          const bytes = Buffer.from(text, 'utf8');
          if (bytes.length > 80000)
            throw new Error(
              `${file.relative} 合并片段超过来源上限 80000 字节；请缩小范围或拆分材料`,
            );
          return { content: text, bytes, start: range.start, end: range.end };
        });
    for (const [part, snapshot] of snapshots.entries()) {
      totalBytes += snapshot.bytes.length;
      if (maxBytes && totalBytes > maxBytes)
        throw new Error(
          `源码总量超过 ${maxBytes} 字节；可用 --max-bytes 提高预算或设为 0；${scanSplitHint}`,
        );
      if (sources.length >= 500) throw new Error(`来源超过 Project 契约上限 500；${scanSplitHint}`);
      sources.push({
        id: file.whole ? `s:${index}` : `s:${index}:${part}`,
        path: file.relative,
        content: snapshot.content,
        hash: createHash('sha256').update(snapshot.bytes).digest('hex'),
        language: path.extname(file.full).slice(1) || 'text',
        startLine: snapshot.start,
        ...(snapshot.end === undefined ? {} : { endLine: snapshot.end }),
        hashScope: file.whole ? 'file' : 'excerpt',
      });
    }
    if (ranges.length)
      warnings.push(
        `${file.relative} 仅读取 ${ranges.length} 个片段，建立文件节点；不对不完整语法提取符号或调用，未选依赖不自动补入。`,
      );
    readFiles++;
  }
  if (!sources.length)
    throw new Error('没有可读取的文本源文件或文档；文件均因大小或二进制内容被跳过');
  const coverage = `扫描覆盖：${candidates.size} 个候选文件，读取 ${readFiles} 个，跳过 ${candidates.size - readFiles} 个，${sources.length} 份来源快照，正文 ${totalBytes} 字节；候选预算 ${maxFiles || '不限'}，正文预算 ${maxBytes || '不限'}。目录遍历不计入隐藏项、软链接、不支持扩展名及固定忽略目录；显式文件可选隐藏项、配置与依赖文本，不能经过软链接。`;
  return { sources, warnings, coverage };
}
