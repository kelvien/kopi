// Stops this checkout's site (port 5173) and Functions API (port 7071) so the dev servers can start again.
// With --all (used by dev:reload) it also stops this checkout's Azurite, so the old dev:all terminal exits.
// Processes started from another folder are left alone and reported instead.
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ports = { 5173: 'site', 7071: 'Functions API' };
// Azurite started elsewhere is fine to reuse, so it never blocks a restart.
const optionalPorts = process.argv.includes('--all') ? { 10000: 'Azurite' } : {};
const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));

// lsof is in /usr/sbin, which isn't always on the PATH of editor tasks.
const lsofPath = ['/usr/sbin/lsof', '/usr/bin/lsof'].find((path) => existsSync(path)) ?? 'lsof';

function lsof(args) {
  try {
    return execFileSync(lsofPath, args, { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const listeners = (port) => lsof(['-t', `-iTCP:${port}`, '-sTCP:LISTEN']).split('\n').filter(Boolean).map(Number);
const cwdOf = (pid) => lsof(['-a', '-p', String(pid), '-d', 'cwd', '-Fn']).split('\n').find((line) => line.startsWith('n'))?.slice(1);
const inCheckout = (path) => path === root || path?.startsWith(`${root}/`);

if (process.platform === 'win32') {
  console.log('dev:stop needs lsof; stop the dev servers with Ctrl+C instead.');
  process.exit(0);
}

const stopped = [];
let blocked = false;
for (const [port, name] of [...Object.entries(ports), ...Object.entries(optionalPorts)]) {
  for (const pid of listeners(port)) {
    const cwd = cwdOf(pid);
    if (!inCheckout(cwd) && port in optionalPorts) continue;
    if (!inCheckout(cwd)) {
      console.error(`Port ${port} is used by process ${pid} from ${cwd ?? 'an unknown folder'}, not this checkout. Stop it first.`);
      blocked = true;
      continue;
    }
    process.kill(pid, 'SIGTERM');
    stopped.push({ port, name, pid });
  }
}

// Wait for the ports to be released before anything starts again.
for (let attempt = 0; attempt < 50 && stopped.some(({ port }) => listeners(port).length); attempt += 1) {
  await sleep(100);
}
for (const { port, name, pid } of stopped) {
  if (listeners(port).length) {
    process.kill(pid, 'SIGKILL');
  }
  console.log(`Stopped the ${name} on port ${port}.`);
}
if (!stopped.length && !blocked) console.log('No Kopi dev servers were running.');
process.exit(blocked ? 1 : 0);
