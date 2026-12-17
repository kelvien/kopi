import { configuredContainer, connectCosmos } from '../src/cosmos.js';
import { getEmulatorOptions } from '../src/cosmos-emulator.js';
import { migrateOperationalData, StorageMigrationConflict } from '../src/storage-migrations.js';

const emulator = getEmulatorOptions(process.env);
const database = connectCosmos(process.env, emulator);
const menu = configuredContainer(database, 'COSMOS_MENU_CONTAINER');
const settings = configuredContainer(database, 'COSMOS_SETTINGS_CONTAINER');
const stats = configuredContainer(database, 'COSMOS_CUSTOMER_STATS_CONTAINER');

try {
  if (emulator) {
    await database.containers.createIfNotExists({
      id: stats.id, partitionKey: { paths: ['/id'], version: 2 },
    });
  }
  const { statsCount, lockCount } = await migrateOperationalData(menu, settings, stats);
  console.log(`Copied and verified ${statsCount} stats documents and ${lockCount} order locks. Source documents were left unchanged.`);
} catch (error) {
  // SDK diagnostics can contain customer data.
  const message = error instanceof StorageMigrationConflict ? error.message
    : `Cosmos operational data migration failed (code ${typeof error.code === 'number' ? error.code : 'internal'}).`;
  console.error(message);
  process.exitCode = 1;
}
