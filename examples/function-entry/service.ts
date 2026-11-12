import { read } from './storage';

// 默认导出的箭头函数，经显式重导出调用真正的存储函数。
export default (id: string) => read(id);
