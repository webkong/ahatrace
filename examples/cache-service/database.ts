export async function readProduct(id: string): Promise<string> {
  // 模拟数据库读延迟；演示服务没有真实外部数据库。
  await new Promise((resolve) => setTimeout(resolve, 120));
  return `product:${id}`;
}
