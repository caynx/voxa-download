/**
 * Starts the API/WebSocket server and the Vite dev server together.
 */
const server = Bun.spawn(['bun', '--watch', 'server/index.ts'], {
  stdout: 'inherit',
  stderr: 'inherit',
  stdin: 'ignore',
});

const vite = Bun.spawn(['bunx', 'vite', '--host', '127.0.0.1'], {
  stdout: 'inherit',
  stderr: 'inherit',
  stdin: 'ignore',
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.kill();
  vite.kill();
  setTimeout(() => process.exit(0), 150);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await Promise.race([server.exited, vite.exited]);
shutdown();

export {};
