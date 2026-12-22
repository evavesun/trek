// Isolated local demo. Never consume a production .env or an existing user DB.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';

for (const file of ['server/.env', '.env', 'server/.env.local']) {
  if (existsSync(file)) throw new Error('Use a clean checkout for team demo mode: ' + file);
}
if (existsSync('server/data/travel.db') || process.env.TREK_DB_FILE || process.env.RESTORE_FROM_BACKUP) {
  throw new Error('This checkout already has a database. Use a fresh clone for the demo.');
}
const cloud = process.env.CODESPACE_NAME;
const host = cloud && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
  ? cloud + '-5173.' + process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN : '';
const origin = host ? 'https://' + host : 'http://localhost:5173';
const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'dev'], {
  shell: process.platform === 'win32', stdio: 'inherit',
  env: {
    ...process.env, NODE_ENV: 'development', DEMO_MODE: 'true', DEFAULT_LANGUAGE: 'zh-TW',
    DEMO_ADMIN_PASS: randomBytes(24).toString('hex'), APP_URL: origin, ALLOWED_ORIGINS: origin,
    TREK_DB_FILE: resolve('server/data/team-demo.db'),
    HOST: '127.0.0.1', PORT: '3001', TREK_DEV_PORT: '5173', TREK_DEV_API: 'http://127.0.0.1:3001',
    COOKIE_SECURE: host ? 'true' : 'false', __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: host,
  },
});
child.once('exit', (code) => { process.exitCode = code ?? 1; });
