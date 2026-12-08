import { defineConfig, loadEnv } from 'vite';
import { readFileSync } from 'node:fs';
import { devApi } from './server/dev-plugin';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig(({ mode }) => {
  // Server-only variables (no VITE_ prefix) are passed to the local dev API, never to the client bundle.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  return {
    base: '/',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [devApi(env)],
    server: { port: 5173, strictPort: false },
    preview: { port: 4173 },
    test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
});
