import { readFile } from 'node:fs/promises';
import { CosmosClient } from '@azure/cosmos';
import { getEmulatorOptions } from '../src/cosmos-emulator.js';
import { allowedPhonesId } from '../src/allowed-phones.js';
import {
  beanType, blendId, blendType, currentBeanId, orderBeans, orderHalfCaffBlend,
} from '../src/beans.js';

const sampleBean = {
  id: 'local-test-bean',
  type: beanType,
  name: 'Local Test Roast',
  caffeine: 'caffeinated',
  grindSize: 12,
};
const sampleDecafBean = {
  id: 'local-test-decaf',
  type: beanType,
  name: 'Local Test Decaf',
  caffeine: 'decaf',
  grindSize: 16,
};
const sampleBlend = {
  id: blendId(sampleBean.id, sampleDecafBean.id),
  type: blendType,
  caffeinatedBeanId: sampleBean.id,
  decafBeanId: sampleDecafBean.id,
  grindSize: 13,
};
const sampleMenu = [
  { id: allowedPhonesId, phones: [{ phone: '+12345678901', name: 'Dev' }] },
  { id: currentBeanId, caffeinatedBeanId: sampleBean.id, decafBeanId: sampleDecafBean.id },
  sampleBean,
  sampleDecafBean,
  sampleBlend,
];

// Sample orders in each status, placed minutes before the seed runs.
const devCustomer = { phone: '+12345678901', name: 'Dev' };
const sampleOrders = [
  { n: 1, coffee: 'latte', caffeine: 2, creamer: null, history: [['received', 50], ['preparing', 45], ['ready', 41], ['picked-up', 38]] },
  { n: 2, coffee: 'cortado', caffeine: 0, creamer: null, history: [['received', 30], ['cancelled', 28]] },
  {
    n: 3,
    coffee: 'latte',
    caffeine: 1,
    creamer: { flavor: 'gingerbread', amount: 50 },
    history: [['received', 12], ['preparing', 9], ['ready', 6]],
    note: 'Extra hot',
  },
  { n: 4, coffee: 'cortado', caffeine: 2, creamer: { flavor: 'brown-sugar', amount: 25 }, history: [['received', 5], ['preparing', 3]] },
  { n: 5, coffee: 'latte', caffeine: 0, creamer: { flavor: 'cinnamon-coffee-cake', amount: 75 }, history: [['received', 1]] },
];

const sampleCurrent = { caffeinated: sampleBean, decaf: sampleDecafBean };

function sampleOrder({ n, coffee, caffeine, creamer, history, note }, now) {
  const statusHistory = history.map(([status, minutesAgo]) => ({
    status,
    at: new Date(now - minutesAgo * 60_000).toISOString(),
  }));
  const last = statusHistory.at(-1);
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    coffee,
    caffeine,
    creamer,
    customer: devCustomer,
    beans: orderBeans(sampleCurrent, caffeine),
    ...(caffeine === 1 && { halfCaffBlend: orderHalfCaffBlend(sampleCurrent, sampleBlend) }),
    status: last.status,
    createdAt: statusHistory[0].at,
    ...(statusHistory.length > 1 && { updatedAt: last.at }),
    statusHistory,
    ...(note && { note }),
  };
}

async function clearContainer(container) {
  const { resources: ids } = await container.items.query('SELECT VALUE c.id FROM c').fetchAll();
  for (const id of ids) {
    try {
      await container.item(id, id).delete();
    } catch (error) {
      if (error.code !== 404) throw error;
    }
  }
}

const settings = new URL('../local.settings.json', import.meta.url);
const { Values: config } = JSON.parse(await readFile(settings, 'utf8'));
const options = getEmulatorOptions({
  ...config,
  AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
  WEBSITE_INSTANCE_ID: process.env.WEBSITE_INSTANCE_ID,
});
if (!options) throw new Error('Set KOPI_COSMOS_EMULATOR to true in api/local.settings.json.');
if (config.COSMOS_CONTAINER === config.COSMOS_MENU_CONTAINER) {
  throw new Error('Set distinct containers for orders and menu in api/local.settings.json.');
}

const client = new CosmosClient(options);
const { database } = await client.databases.createIfNotExists({ id: config.COSMOS_DATABASE });
const partitionKey = { paths: ['/id'], version: 2 };
const { container: orders } = await database.containers.createIfNotExists({
  id: config.COSMOS_CONTAINER, partitionKey, defaultTtl: 2_592_000,
});
const { container: menu } = await database.containers.createIfNotExists({
  id: config.COSMOS_MENU_CONTAINER, partitionKey,
});
console.log(`Clearing "${orders.id}" and "${menu.id}" in local Cosmos emulator database "${database.id}".`);
await clearContainer(orders);
await clearContainer(menu);
for (const document of sampleMenu) await menu.items.create(document);
const now = Date.now();
for (const order of sampleOrders) await orders.items.create(sampleOrder(order, now));
console.log(`Seeded Cosmos emulator database "${database.id}" at ${options.endpoint}.`);
