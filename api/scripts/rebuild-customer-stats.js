import { configuredContainer, connectCosmos } from '../src/cosmos.js';
import { rebuildCustomerStats } from '../src/customer-stats.js';

if (process.argv.length !== 2) throw new Error('Usage: node scripts/rebuild-customer-stats.js');
const database = connectCosmos();
const orders = configuredContainer(database, 'COSMOS_CONTAINER');
const menu = configuredContainer(database, 'COSMOS_MENU_CONTAINER');
const stats = configuredContainer(database, 'COSMOS_CUSTOMER_STATS_CONTAINER');
if (orders.id === menu.id) throw new Error('Orders and menu must be separate containers.');
const { scanned, updated } = await rebuildCustomerStats(orders, menu, stats);
console.log(`Scanned ${scanned} source documents and updated ${updated} customer entries.`);
