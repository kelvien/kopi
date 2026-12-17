import { readFile } from 'node:fs/promises';
import { CosmosClient } from '@azure/cosmos';
import { getEmulatorOptions } from '../src/cosmos-emulator.js';
import { allowedPhonesId } from '../src/allowed-phones.js';
import { orderGrind, shotResultFromScore } from '../src/admin.js';
import {
  beanType, blendId, blendType, currentBeanId, orderBeans, orderHalfCaffBlend,
} from '../src/beans.js';
import { businessDate, formatOrderNumber, orderCounterId } from '../src/orders.js';
import { creamerType } from '../src/creamers.js';
import { grinderSettingsId, originalGrinder } from '../src/grinders.js';

const demoGrinder = { id: 'demo-grinder', name: 'Demo grinder' };
const grinderSettings = {
  id: grinderSettingsId,
  profiles: [originalGrinder, demoGrinder],
  activeGrinderId: originalGrinder.id,
};

const sampleBean = {
  id: 'local-test-bean',
  type: beanType,
  name: 'Local Test Roast',
  caffeine: 'caffeinated',
  subtext: ['Medium roast', 'Nutty', 'Chocolatey'],
  initialGrindSize: 12,
  initialGrinds: { [demoGrinder.id]: 18 },
};
const sampleDecafBean = {
  id: 'local-test-decaf',
  type: beanType,
  name: 'Local Test Decaf',
  caffeine: 'decaf',
  subtext: ['Dark roast', 'Caramel'],
  initialGrindSize: 16,
  initialGrinds: { [demoGrinder.id]: 21 },
};
const sampleBlend = {
  id: blendId(sampleBean.id, sampleDecafBean.id),
  type: blendType,
  caffeinatedBeanId: sampleBean.id,
  decafBeanId: sampleDecafBean.id,
  initialGrindSize: 13,
  initialGrinds: { [demoGrinder.id]: 19 },
};
export const devAdminPhone = '+12345678900';
const devCustomer = { phone: '+12345678901', name: 'Developer' };
const sampleSettings = [
  { id: allowedPhonesId, phones: [
    { phone: devAdminPhone, name: 'Admin', isAdmin: true },
    { ...devCustomer, isAdmin: false },
  ] },
  grinderSettings,
];
const sampleMenu = [
  { id: currentBeanId, caffeinatedBeanIds: [sampleBean.id], decafBeanIds: [sampleDecafBean.id] },
  sampleBean,
  sampleDecafBean,
  sampleBlend,
  { id: 'creamer--gingerbread--sample', type: creamerType, flavor: 'Gingerbread', manufacturer: 'Sample', available: true },
  { id: 'creamer--brown-sugar--sample', type: creamerType, flavor: 'Brown sugar', manufacturer: 'Sample', available: false },
];

const sampleOrders = [
  {
    n: 1,
    coffee: 'latte',
    caffeine: 1,
    creamer: null,
    history: [['received', 45], ['preparing', 44], ['ready', 41], ['picked-up', 40], ['completed', 39]],
    grindSize: 14,
    shotScore: 0,
  },
  {
    n: 2,
    coffee: 'latte',
    caffeine: 1,
    creamer: { flavor: 'creamer--gingerbread--sample', name: 'Gingerbread', manufacturer: 'Sample', amount: 50 },
    history: [['received', 5]],
    note: 'Extra hot',
  },
  {
    n: 3,
    coffee: 'cortado',
    caffeine: 1,
    creamer: null,
    history: [['received', 35], ['preparing', 34], ['ready', 31], ['picked-up', 30], ['completed', 29]],
    grindSize: 18,
    shotScore: 0,
    grinder: demoGrinder,
  },
  {
    n: 4,
    coffee: 'cortado',
    caffeine: 1,
    creamer: null,
    history: [['received', 25], ['preparing', 24], ['ready', 21], ['picked-up', 20]],
    grindSize: 21,
    shotScore: -3,
    grinder: demoGrinder,
  },
];

// orderBeans takes every current bean of each type; the half-caff blend snapshot takes the chosen pair.
const sampleCurrent = { caffeinated: [sampleBean], decaf: [sampleDecafBean] };
const samplePair = { caffeinated: sampleBean, decaf: sampleDecafBean };

function sampleOrder({ n, coffee, caffeine, creamer, history, note, grindSize = null, shotScore, grinder }, now) {
  const statusHistory = history.map(([status, minutesAgo]) => ({
    status,
    at: new Date(now - minutesAgo * 60_000).toISOString(),
    ...(status === 'completed' && { by: 'admin' }),
  }));
  const last = statusHistory.at(-1);
  const beans = orderBeans(sampleCurrent, caffeine);
  const halfCaffBlend = caffeine === 1 ? orderHalfCaffBlend(samplePair, sampleBlend) : null;
  const order = {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    number: formatOrderNumber(n),
    coffee,
    caffeine,
    creamer,
    customer: devCustomer,
    beans,
    ...(halfCaffBlend && { halfCaffBlend }),
    status: last.status === 'completed' ? 'picked-up' : last.status,
    isCompleted: last.status === 'completed',
    ...(grinder && { grinder }),
    createdAt: statusHistory[0].at,
    ...(statusHistory.length > 1 && { updatedAt: last.at }),
    statusHistory,
    ...(note && { note }),
  };
  if (grindSize !== null) {
    const { key } = orderGrind(order);
    const ready = statusHistory.find(({ status }) => status === 'ready');
    order.grindRecord = {
      key, grindSize, grinderId: (grinder ?? originalGrinder).id,
      ...(ready && {
        result: shotScore === undefined ? null : shotResultFromScore(shotScore),
        ...(shotScore !== undefined && { shotScore }),
        at: ready.at,
      }),
    };
  }
  return order;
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
const names = [config.COSMOS_CONTAINER, config.COSMOS_MENU_CONTAINER, config.COSMOS_SETTINGS_CONTAINER,
  config.COSMOS_CUSTOMER_STATS_CONTAINER];
if (names.some((name) => !name) || new Set(names).size !== names.length) {
  throw new Error('Set distinct containers for orders, menu, settings, and customer stats in api/local.settings.json.');
}

const client = new CosmosClient(options);
const { database } = await client.databases.createIfNotExists({ id: config.COSMOS_DATABASE });
const partitionKey = { paths: ['/id'], version: 2 };
const { container: orders, resource: ordersDefinition } = await database.containers.createIfNotExists({
  id: config.COSMOS_CONTAINER, partitionKey, defaultTtl: -1,
});
// createIfNotExists leaves an existing container's settings, such as an earlier 30-day TTL, unchanged.
if (ordersDefinition.defaultTtl !== -1) {
  await orders.replace({ ...ordersDefinition, defaultTtl: -1 });
}
const { container: menu } = await database.containers.createIfNotExists({
  id: config.COSMOS_MENU_CONTAINER, partitionKey,
});
const { container: shopSettings } = await database.containers.createIfNotExists({
  id: config.COSMOS_SETTINGS_CONTAINER, partitionKey,
});
const { container: stats } = await database.containers.createIfNotExists({
  id: config.COSMOS_CUSTOMER_STATS_CONTAINER, partitionKey,
});
console.log(`Clearing ${names.join(', ')} in local Cosmos emulator database "${database.id}".`);
for (const container of [orders, menu, shopSettings, stats]) await clearContainer(container);
for (const document of sampleMenu) await menu.items.create(document);
for (const document of sampleSettings) await shopSettings.items.create(document);
const now = Date.now();
for (const order of sampleOrders) await orders.items.create(sampleOrder(order, now));
// The next real order today continues after the sample numbers.
await shopSettings.items.create({ id: orderCounterId, date: businessDate(new Date(now)), last: sampleOrders.length });
console.log(`Seeded Cosmos emulator database "${database.id}" at ${options.endpoint}.`);
