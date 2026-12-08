// Local development only: serves the same /api handlers inside the Vite dev/preview server.
// Storage = @netlify/blobs' own local BlobsServer (files under .local-data/ by default), accessed
// through the real Netlify Blobs client, so the production code path is exercised locally.
import { mkdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { getStore } from '@netlify/blobs';
import { handleApi } from './api';
import { BlobsKV, type KV } from './kv';

export function devApi(env: Record<string, string | undefined>): Plugin {
  let kvPromise: Promise<KV> | null = null;
  const getKv = () =>
    (kvPromise ??= (async () => {
      const { BlobsServer } = await import('@netlify/blobs/server');
      const dir = resolve(env.DEV_DATA_DIR || '.local-data/blobs');
      mkdirSync(dir, { recursive: true });
      const srv = new BlobsServer({ directory: dir, token: 'local-dev-token', port: 0 });
      const { port } = await srv.start();
      const url = `http://localhost:${port}`;
      console.log(`[study2-dev-api] local Netlify Blobs emulation in ${dir}`);
      return new BlobsKV(getStore({ name: 'study2-data', edgeURL: url, uncachedEdgeURL: url, token: 'local-dev-token', siteID: 'local-dev', consistency: 'strong' }));
    })());

  const latency = Number(env.DEV_API_LATENCY_MS || 0);
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith('/api/')) return next();
    try {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const method = req.method ?? 'GET';
      const request = new Request(`http://${req.headers.host}${req.url}`, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks) });
      if (latency > 0) await new Promise((r) => setTimeout(r, latency));
      const r = await handleApi(request, { kv: await getKv(), env, ip: req.socket.remoteAddress ?? 'local', secureCookies: false });
      res.statusCode = r.status;
      r.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      console.error(e);
      res.statusCode = 500;
      res.end('dev api error');
    }
  };
  return {
    name: 'study2-dev-api',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
