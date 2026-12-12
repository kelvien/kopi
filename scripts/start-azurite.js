// Starts Azurite for Functions host storage, or reuses one that's already listening, since any Azurite works.
import { spawn } from 'node:child_process';
import { connect } from 'node:net';

const inUse = await new Promise((resolve) => {
  const socket = connect(10000, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
if (inUse) {
  console.log('Azurite is already running on port 10000; using it.');
} else {
  const child = spawn('npx', ['--yes', 'azurite', '--silent', '--location', '.azurite'], { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}
