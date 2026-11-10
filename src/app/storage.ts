import type { Project } from '../core/project';
export interface Progress {
  completed: string[];
  answers: Record<string, boolean>;
  audience: 'overview' | 'learn' | 'deep';
  background: string;
  question: string;
  goal: string;
}
export const emptyProgress = (): Progress => ({
  completed: [],
  answers: {},
  audience: 'learn',
  background: '有基本编程经验',
  question: '',
  goal: '解释关键链路，并能判断一个新场景',
});
export function progressKey(project: Project) {
  let hash = 2166136261;
  for (const c of JSON.stringify([project.id, project.revision, project.nodes, project.concepts]))
    hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return `ahatrace:progress:${(hash >>> 0).toString(36)}`;
}
export function readStored(key: string): string | null {
  try {
    // 新记录优先；仅在同一浏览器来源下读取旧品牌数据，后续保存使用新键。
    return localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^ahatrace:/, 'wanxing:'));
  } catch {
    return null;
  }
}
export function loadProgress(project: Project): Progress {
  try {
    const value: unknown = JSON.parse(readStored(progressKey(project)) || 'null');
    if (value && typeof value === 'object') {
      const data = value as Partial<Progress>;
      return {
        ...emptyProgress(),
        completed: Array.isArray(data.completed)
          ? data.completed.filter((x): x is string => typeof x === 'string')
          : [],
        answers:
          data.answers && typeof data.answers === 'object'
            ? Object.fromEntries(
                Object.entries(data.answers).filter(([, v]) => typeof v === 'boolean'),
              )
            : {},
        audience: ['overview', 'learn', 'deep'].includes(data.audience ?? '')
          ? data.audience!
          : 'learn',
        background: typeof data.background === 'string' ? data.background : '',
        question: typeof data.question === 'string' ? data.question : '',
        goal: typeof data.goal === 'string' ? data.goal : '',
      };
    }
  } catch {
    /* 浏览器禁止存储时，继续使用内存状态。 */
  }
  return emptyProgress();
}
export function saveProgress(project: Project, progress: Progress) {
  try {
    localStorage.setItem(progressKey(project), JSON.stringify(progress));
  } catch {
    /* 存储不可用不妨碍阅读。 */
  }
}
export function downloadFile(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
