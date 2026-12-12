import { readFile } from 'node:fs/promises';
import { CosmosClient } from '@azure/cosmos';
import { getEmulatorOptions } from '../src/cosmos-emulator.js';
import { localMenuDocuments } from '../src/local-repositories.js';

const settings = new URL('../local.settings.json', import.meta.url);
const { Values: config } = JSON.parse(await readFile(settings, 'utf8'));
const options = getEmulatorOptions({
  ...config,
  AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
  WEBSITE_INSTANCE_ID: process.env.WEBSITE_INSTANCE_ID,
});
if (!options) throw new Error('Set KOPI_COSMOS_EMULATOR to true in api/local.settings.json.');

const client = new CosmosClient(options);
const { database } = await client.databases.createIfNotExists({ id: config.COSMOS_DATABASE });
const partitionKey = { paths: ['/id'], version: 2 };
await database.containers.createIfNotExists({
  id: config.COSMOS_CONTAINER, partitionKey, defaultTtl: 2_592_000,
});
const { container: menu } = await database.containers.createIfNotExists({
  id: config.COSMOS_MENU_CONTAINER, partitionKey,
});
for (const document of localMenuDocuments()) {
  try {
    await menu.items.create(document);
  } catch (error) {
    if (error.code !== 409) throw error;
  }
}
console.log(`Seeded Cosmos emulator database "${database.id}" at ${options.endpoint}.`);
