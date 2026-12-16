import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const apiEnv = join(root, 'apps/local-erp/.env');
if (existsSync(apiEnv)) process.loadEnvFile(apiEnv);
const api = spawn(process.execPath, [join(root, 'apps/local-erp/server.mjs')], {
  cwd: root, env: { ...process.env, PORT: '4000' }, stdio: 'inherit'
});
const { ERP_DATABASE_URL, ...webEnv } = process.env;
const web = spawn(process.execPath, [join(root, 'apps/web/node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3000'], {
  cwd: join(root, 'apps/web'), env: webEnv, stdio: 'inherit'
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (api.exitCode === null) api.kill();
  if (web.exitCode === null) web.kill();
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
api.on('exit', (code) => { if (!stopping) stop(code || 1); });
web.on('exit', (code) => { if (!stopping) stop(code || 1); });
