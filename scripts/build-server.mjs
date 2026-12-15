/**
 * Builds the API for production: `npm run build:server`, then `npm run start:server`.
 *
 * Bundles server/ and shared/ into one plain-JavaScript file, dist-server/index.js, so production
 * runs on `node` alone (tsx is a dev tool and isn't installed there). npm packages stay external and
 * come from a production install (`npm ci --omit=dev`). The migrations are copied next to the bundle,
 * where server/db/client.ts looks for them.
 */
import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

const out = 'dist-server';

rmSync(out, { recursive: true, force: true });
await build({
  entryPoints: ['server/index.ts'],
  outfile: `${out}/index.js`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  logLevel: 'warning',
});
cpSync('server/db/migrations', `${out}/migrations`, { recursive: true });
console.log(`Built ${out}/index.js`);
