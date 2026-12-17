// Local setup fills in missing config, web push (VAPID) keys, and the dev admin
// passcode, then resets local Cosmos orders, menu, settings, and customer stats.
import { execFileSync } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import webpush from 'web-push';

const root = new URL('../../', import.meta.url);
const envFile = new URL('.env', root);
const settingsFile = new URL('api/local.settings.json', root);
const devPasscode = '12345678';
const pushKeyName = 'NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY';

async function copyIfMissing(target, example) {
  if (existsSync(target)) return;
  await copyFile(new URL(example, root), target);
  console.log(`Created ${target.pathname.slice(root.pathname.length)} from ${example}.`);
}

await copyIfMissing(envFile, '.env.example');
await copyIfMissing(settingsFile, 'api/local.settings.example.json');

const settings = JSON.parse(await readFile(settingsFile, 'utf8'));
const values = settings.Values;
values.COSMOS_SETTINGS_CONTAINER ??= 'settings';
values.COSMOS_CUSTOMER_STATS_CONTAINER ??= 'customer-stats';
if (!values.WEB_PUSH_PUBLIC_KEY?.trim() || !values.WEB_PUSH_PRIVATE_KEY?.trim()) {
  const keys = webpush.generateVAPIDKeys();
  values.WEB_PUSH_PUBLIC_KEY = keys.publicKey;
  values.WEB_PUSH_PRIVATE_KEY = keys.privateKey;
  console.log('Generated web push (VAPID) keys.');
}
if (!values.WEB_PUSH_SUBJECT?.trim()) values.WEB_PUSH_SUBJECT = 'mailto:you@example.com';
if (!values.ADMIN_PASSCODES?.trim()) {
  values.ADMIN_PASSCODES = devPasscode;
  console.log(`Set the local admin promo code to ${devPasscode}.`);
}
await writeFile(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);

// The site must use the same public key as the API.
const env = await readFile(envFile, 'utf8');
const line = `${pushKeyName}=${values.WEB_PUSH_PUBLIC_KEY}`;
const pattern = new RegExp(`^${pushKeyName}=.*$`, 'm');
const nextEnv = pattern.test(env) ? env.replace(pattern, line) : `${env.replace(/\n?$/, '\n')}${line}\n`;
if (nextEnv !== env) {
  await writeFile(envFile, nextEnv);
  console.log(`Set ${pushKeyName} in .env.`);
}

try {
  execFileSync('docker', ['start', 'kopi-cosmos-emulator'], { stdio: 'ignore' });
} catch {
  console.warn('Could not start the kopi-cosmos-emulator container; create it as described in the README.');
}
process.stdout.write('Waiting for the Cosmos emulator');
const deadline = Date.now() + 120_000;
for (;;) {
  try {
    if ((await fetch('http://127.0.0.1:8080/ready')).ok) break;
  } catch {
    // Not accepting connections yet.
  }
  if (Date.now() > deadline) {
    console.error('\nThe Cosmos emulator did not become ready. Check `docker logs kopi-cosmos-emulator`.');
    process.exit(1);
  }
  process.stdout.write('.');
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
console.log(' ready.');

const { devAdminPhone } = await import('./seed-cosmos-emulator.js');
console.log(`Done. For admin access, enter ${devAdminPhone} on /start/ with promo code ${values.ADMIN_PASSCODES.split(',')[0]}. Restart the API and site to pick up changes.`);
