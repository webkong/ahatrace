import { getProduct } from './api';

export async function handleRequest(id: string): Promise<string> {
  return getProduct(id);
}
