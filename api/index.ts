import { getApp } from '../server.ts';

let cachedHandler: any = null;

export default async function handler(req: any, res: any) {
  if (!cachedHandler) {
    const app = await getApp();
    cachedHandler = app;
  }
  return cachedHandler(req, res);
}
