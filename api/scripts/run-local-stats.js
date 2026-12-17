import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const [script, ...args] = process.argv.slice(2);
if (script !== 'rebuild-customer-stats' && script !== 'finalize-year-stats') {
  throw new Error('Expected rebuild-customer-stats or finalize-year-stats.');
}

const { Values: settings } = JSON.parse(await readFile(new URL('../local.settings.json', import.meta.url), 'utf8'));
if (settings?.KOPI_COSMOS_EMULATOR !== 'true' || settings.COSMOS_ENDPOINT) {
  throw new Error('These tasks require KOPI_COSMOS_EMULATOR=true and an empty COSMOS_ENDPOINT in api/local.settings.json.');
}

const env = {
  ...process.env,
  AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
  KOPI_COSMOS_EMULATOR: 'true',
  COSMOS_ENDPOINT: '',
};
for (const key of ['COSMOS_DATABASE', 'COSMOS_CONTAINER', 'COSMOS_MENU_CONTAINER', 'COSMOS_CUSTOMER_STATS_CONTAINER']) {
  if (typeof settings[key] !== 'string' || !settings[key].trim()) {
    throw new Error(`Missing ${key} in api/local.settings.json.`);
  }
  env[key] = settings[key];
}

const path = fileURLToPath(new URL(`./${script}.js`, import.meta.url));
const { error, signal, status } = spawnSync(process.execPath, [path, ...args], { env, stdio: 'inherit' });
if (error) throw error;
if (signal) throw new Error(`${script} stopped with signal ${signal}.`);
process.exitCode = status;
