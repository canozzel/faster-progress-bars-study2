// Netlify Function (v2) serving every /api/* route. Data are stored in Netlify Blobs (store
// "study2-data", strong consistency) in the EU region eu-central-1 (Frankfurt, Germany).
// Netlify's docs: site-wide stores otherwise default to us-east-2 (USA), the region must be passed on
// EVERY getStore call for the store, and changing it later does not move existing data.
// Secrets come from Netlify environment variables only.
// Note: after changing an environment variable in the Netlify UI, redeploy (Deploys → Trigger deploy).
import { getStore } from '@netlify/blobs';
import { handleApi } from '../../server/api';
import { BlobsKV } from '../../server/kv';

declare const Netlify: { env: { get(key: string): string | undefined } } | undefined;

/** Runtime value from Netlify.env (preferred in Functions v2), falling back to process.env. */
function envValue(key: string): string | undefined {
  try {
    const v = typeof Netlify !== 'undefined' ? Netlify?.env.get(key) : undefined;
    if (v !== undefined && v !== '') return v;
  } catch {
    /* not running on Netlify */
  }
  return process.env[key];
}

export const BLOBS_REGION = 'eu-central-1';

export default async (req: Request, context: { ip?: string }) => {
  const kv = new BlobsKV(getStore({ name: 'study2-data', consistency: 'strong', region: BLOBS_REGION }));
  return handleApi(req, {
    kv,
    env: { RESEARCHER_PASSWORD: envValue('RESEARCHER_PASSWORD'), SESSION_SECRET: envValue('SESSION_SECRET') },
    ip: context?.ip ?? req.headers.get('x-nf-client-connection-ip') ?? 'unknown',
    secureCookies: true,
  });
};

export const config = { path: '/api/*' };
