import loadRecord from './service';

// 普通箭头入口经默认导入进入服务层。
export const main = (id: string) => loadRecord(id);

// 同名参数遮蔽导入，不能连到 service 的默认函数。
export const withLocalLoader = (loadRecord: () => unknown) => loadRecord();
