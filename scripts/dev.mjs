import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
  env: process.env,
});
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
  stdio: 'inherit',
  env: process.env,
});

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  server.kill('SIGTERM');
  vite.kill('SIGTERM');
  setTimeout(() => process.exit(code), 50);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
server.on('exit', (code) => {
  if (!shuttingDown && code) shutdown(code);
});
vite.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 0);
});
