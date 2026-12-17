import { configuredContainer, connectCosmos } from '../src/cosmos.js';
import { getEmulatorOptions } from '../src/cosmos-emulator.js';
import { migrateSettings, SettingsMigrationConflict } from '../src/migrate-settings.js';

const emulator = getEmulatorOptions(process.env);
const database = connectCosmos(process.env, emulator);
const menu = configuredContainer(database, 'COSMOS_MENU_CONTAINER');
const settings = configuredContainer(database, 'COSMOS_SETTINGS_CONTAINER');

try {
  if (emulator) {
    await database.containers.createIfNotExists({
      id: settings.id, partitionKey: { paths: ['/id'], version: 2 },
    });
  }
  const count = await migrateSettings(menu, settings);
  console.log(`Copied and verified ${count} settings documents. Source documents were left unchanged.`);
} catch (error) {
  // SDK diagnostics can contain allow-list or push subscription data.
  const message = error instanceof SettingsMigrationConflict ? error.message
    : `Cosmos settings migration failed (code ${typeof error.code === 'number' ? error.code : 'internal'}).`;
  console.error(message);
  process.exitCode = 1;
}
