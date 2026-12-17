import { configuredContainer, connectCosmos } from '../src/cosmos.js';
import { customerStatsBackfillId, loadFlavorNames, readDocument, upsertStatsEntry } from '../src/customer-stats.js';

if (process.argv.length !== 2) throw new Error('Usage: node scripts/backfill-customer-stats.js');
const database = connectCosmos();
const orders = configuredContainer(database, 'COSMOS_CONTAINER');
const menu = configuredContainer(database, 'COSMOS_MENU_CONTAINER');
if (orders.id === menu.id) throw new Error('Orders and menu must be separate containers.');
const flavorNames = await loadFlavorNames(menu);

let scanned = 0;
let updated = 0;
const pages = orders.items.query('SELECT c.id, c.customer, c.createdAt FROM c', { maxItemCount: 100 });
for await (const { resources } of pages.getAsyncIterator()) {
  for (const order of resources) {
    scanned += 1;
    if (await upsertStatsEntry(menu, order, { flavorNames, readOrder: (id) => readDocument(orders, id) })) {
      updated += 1;
    }
  }
}
await menu.items.upsert({
  id: customerStatsBackfillId,
  type: 'backfill',
  status: 'completed',
  completedAt: new Date().toISOString(),
  documentsScanned: scanned,
  entriesUpdated: updated,
});
console.log(`Scanned ${scanned} source documents and updated ${updated} customer entries.`);
