// Stops this checkout's site (port 5173) and Functions API (port 7071) so the dev servers can start again.
// With --all (used by dev:reload) it also stops this checkout's Azurite, so the old dev:all terminal exits.
// Processes started from another existing folder are left alone and reported instead. Those whose folder was
// deleted, such as a removed worktree, are stopped too, since nothing else can stop them.
// With KOPI_DEV_FORCE=1 (used by the GitHub Copilot app task), the site and API are stopped whichever
// folder started them, so another checkout or worktree can't block the restart.
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ports = { 5173: 'site', 7071: 'Functions API' };
// Azurite started elsewhere is fine to reuse, so it never blocks a restart.
const optionalPorts = process.argv.includes('--all') ? { 10000: 'Azurite' } : {};
const force = process.env.KOPI_DEV_FORCE === '1';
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
// lsof may report a deleted folder by its old path or with a " (deleted)" suffix; neither exists.
const deleted = (path) => typeof path === 'string' && !existsSync(path);

if (process.platform === 'win32') {
  console.log('dev:stop needs lsof; stop the dev servers with Ctrl+C instead.');
  process.exit(0);
}

const stopped = [];
let blocked = false;
for (const [port, name] of [...Object.entries(ports), ...Object.entries(optionalPorts)]) {
  for (const pid of listeners(port)) {
    const cwd = cwdOf(pid);
    const orphaned = deleted(cwd);
    const elsewhere = !inCheckout(cwd) && !orphaned;
    if (elsewhere && port in optionalPorts) continue;
    if (elsewhere && !force) {
      console.error(`Port ${port} is used by process ${pid} from ${cwd ?? 'an unknown folder'}, not this checkout. Stop it first.`);
      blocked = true;
      continue;
    }
    process.kill(pid, 'SIGTERM');
    stopped.push({ port, name, pid, orphaned, from: elsewhere ? cwd ?? 'an unknown folder' : null });
  }
}

// Wait for the ports to be released before anything starts again.
for (let attempt = 0; attempt < 50 && stopped.some(({ port }) => listeners(port).length); attempt += 1) {
  await sleep(100);
}
for (const { port, name, pid, orphaned, from } of stopped) {
  if (listeners(port).length) {
    process.kill(pid, 'SIGKILL');
  }
  const origin = orphaned ? ' left running from a deleted folder' : from ? ` started from ${from}` : '';
  console.log(`Stopped the ${name} on port ${port}${origin}.`);
}
if (!stopped.length && !blocked) console.log('No Kopi dev servers were running.');
process.exit(blocked ? 1 : 0);
