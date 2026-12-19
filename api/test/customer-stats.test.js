import assert from 'node:assert/strict';
import test from 'node:test';
import { creamerType } from '../src/creamers.js';
import { customerStatsId, statsEntry, upsertStatsEntry } from '../src/customer-stats.js';
import { finalizeYearStats, latestRecapYear } from '../src/finalize-year-stats.js';
import { summarizeCustomerYear, summarizeShopYear } from '../src/year-stats.js';

const phone = '+12345678901';
const firstId = '11111111-1111-4111-8111-111111111111';
const secondId = '22222222-2222-4222-8222-222222222222';
const order = (overrides = {}) => ({
  id: firstId, customer: { phone }, coffee: 'latte', caffeine: 2, creamer: null,
  status: 'picked-up', createdAt: '2026-01-01T02:00:00Z', ...overrides,
});

function menuContainer() {
  const records = new Map();
  let writes = 0;
  const save = (document) => {
    records.set(document.id, structuredClone({ ...document, _etag: String(++writes) }));
  };
  const fail = (code) => Object.assign(new Error(`Cosmos ${code}`), { code });
  return {
    records,
    get writes() { return writes; },
    items: {
      create: async (document) => {
        if (records.has(document.id)) throw fail(409);
        save(document);
      },
      query: ({ parameters }) => ({
        async *getAsyncIterator() {
          const type = parameters.find(({ name }) => name === '@type').value;
          const year = parameters.find(({ name }) => name === '@year').value;
          const resources = [...records.values()].filter((record) => record.type === type && record.year === year);
          yield { resources: structuredClone(resources) };
        },
      }),
    },
    item: (id, partition) => {
      assert.equal(partition, id);
      return {
        read: async () => {
          if (!records.has(id)) throw fail(404);
          return { resource: structuredClone(records.get(id)) };
        },
        replace: async (document, { accessCondition }) => {
          assert.equal(accessCondition.type, 'IfMatch');
          if (accessCondition.condition !== records.get(id)?._etag) throw fail(412);
          save(document);
        },
      };
    },
  };
}

test('entry uses order snapshots, latest matching transitions and legacy menu fallback', () => {
  const flavors = new Map([['vanilla', 'New menu label']]);
  const source = order({
    beans: { caffeinated: { name: 'House' }, decaf: { name: 'Decaf' } },
    creamer: { flavor: 'vanilla', name: 'Original Vanilla', amount: 50 },
    statusHistory: [
      { status: 'preparing', at: 'a' }, { status: 'ready', at: 'b' },
      { status: 'preparing', at: 'c' }, { status: 'ready', at: 'd' },
      { status: 'picked-up', at: 'e' }, { status: 'completed', at: 'f' },
    ],
  });
  assert.deepEqual(statsEntry(source, flavors), {
    outcome: 'picked-up', coffee: 'latte', caffeine: 2,
    creamer: { flavor: 'Original Vanilla', amount: 50 }, beans: ['House', 'Decaf'],
    createdAt: source.createdAt, preparingAt: 'c', readyAt: 'd', pickedUpAt: 'e',
  });
  const legacy = order({ creamer: { flavor: 'vanilla', amount: 75 }, bean: { name: 'Legacy' } });
  assert.equal(statsEntry(legacy, flavors).creamer.flavor, 'New menu label');
  assert.equal(statsEntry(legacy).creamer.flavor, 'vanilla');
  assert.deepEqual(statsEntry(legacy).beans, ['Legacy']);
  assert.equal(statsEntry(order({ status: 'ready' })), null);
  const cancellation = statsEntry(order({ status: 'cancelled', statusHistory: [{ status: 'cancelled', at: 'g' }] }));
  assert.equal(cancellation.cancelledAt, 'g');
  assert.equal(cancellation.readyAt, null);
  assert.ok(!Object.hasOwn(cancellation, 'pickedUpAt'));
});

test('projection handles New York year, concurrent create/replace, replay and reopening', async () => {
  const menu = menuContainer();
  const vanilla = order({ creamer: { flavor: 'vanilla', amount: 25 } });
  const another = order({ id: secondId, status: 'cancelled' });
  assert.equal(await upsertStatsEntry(menu, { id: 'order-counter' }), false);
  assert.equal(await upsertStatsEntry(menu, order({ status: 'ready' })), false);
  await Promise.all([
    upsertStatsEntry(menu, vanilla, { flavorNames: new Map([['vanilla', 'Vanilla']]) }),
    upsertStatsEntry(menu, another),
  ]);
  const id = customerStatsId(phone, 2025);
  assert.equal(menu.records.size, 1);
  assert.equal(menu.records.get(id).orders[firstId].creamer.flavor, 'Vanilla');
  assert.equal(menu.records.get(id).orders[secondId].outcome, 'cancelled');
  assert.equal(await upsertStatsEntry(menu, vanilla, { flavorNames: new Map([['vanilla', 'Renamed']]) }), false);
  assert.equal(menu.writes, 2);
  menu.records.get(id).summary = { cups: 1 };
  await Promise.all([
    upsertStatsEntry(menu, { ...vanilla, status: 'ready' }),
    upsertStatsEntry(menu, { ...another, status: 'picked-up' }),
  ]);
  assert.deepEqual(menu.records.get(id).summary, { cups: 1 });
  assert.deepEqual(Object.keys(menu.records.get(id).orders), [secondId]);
  assert.equal(menu.records.get(id).orders[secondId].outcome, 'picked-up');
});

test('a reopen racing with the first pickup write leaves no stale pickup', async () => {
  const menu = menuContainer();
  const pickedUp = order({ _etag: 'pickup' });
  const reopened = order({ status: 'ready', _etag: 'reopen' });
  const readOrder = async () => {
    if (menu.writes) return reopened;
    assert.equal(await upsertStatsEntry(menu, reopened), false);
    return pickedUp;
  };
  await upsertStatsEntry(menu, pickedUp, { readOrder });
  assert.deepEqual(menu.records.get(customerStatsId(phone, 2025)).orders, {});
});

test('recap counts local dates through DST, ignores cancellations for preferences, and compares years', () => {
  const entry = (createdAt, overrides = {}) => ({
    outcome: 'picked-up', coffee: 'latte', caffeine: 2, creamer: { flavor: 'Vanilla', amount: 50 },
    beans: ['House'], createdAt, readyAt: null, ...overrides,
  });
  const orders = {
    a: entry('2025-03-08T14:00:00Z', { readyAt: '2025-03-08T14:04:00Z' }),
    b: entry('2025-03-09T13:00:00Z', { readyAt: '2025-03-09T13:02:00Z' }),
    c: entry('2025-03-10T13:00:00Z', { beans: ['House', 'Decaf'], readyAt: '2025-03-10T12:59:00Z' }),
    d: entry('2025-06-01T02:00:00Z', { coffee: 'cortado', caffeine: 0, beans: ['Decaf'], creamer: null }),
    e: entry('2025-07-01T13:00:00Z', { outcome: 'cancelled' }),
    f: entry('2025-07-08T14:00:00Z', { coffee: 'cortado', caffeine: 0, beans: ['Decaf'], creamer: null }),
  };
  const summary = summarizeCustomerYear({ year: 2025, orders }, { year: 2024, orders: { a: entry('2024-01-01T12:00:00Z') } });
  const { seasons, yearOverYear, ...metrics } = summary;
  assert.deepEqual(metrics, {
    cups: 5, cancellations: 1, signatureDrink: 'latte',
    drinks: [{ value: 'latte', count: 3 }, { value: 'cortado', count: 2 }],
    caffeineMix: [{ value: 2, count: 3 }, { value: 0, count: 2 }],
    favoriteCreamerFlavor: 'Vanilla', favoriteSweetness: 50, usualHour: 9, usualWeekday: 'Saturday',
    busiestMonth: 3, longestDailyStreak: 3, longestWeeklyStreak: 2, longestGapDays: 82,
    firstCoffee: { createdAt: orders.a.createdAt, coffee: 'latte' },
    lastCoffee: { createdAt: orders.f.createdAt, coffee: 'cortado' },
    beansTried: ['Decaf', 'House'], favoriteBean: 'Decaf', averageWaitMs: 180_000, fastestWaitMs: 120_000,
  });
  assert.equal(seasons.spring.cups, 4);
  assert.deepEqual(seasons.summer.caffeineMix, [{ value: 0, count: 1 }]);
  assert.equal(yearOverYear.cupChange, 4);
  assert.equal(yearOverYear.previous.signatureDrink, 'latte');
});

test('shop ranking excludes cancellation-only customers and includes cutoff ties', () => {
  const customers = [5, 5, ...Array(8).fill(1), 0].map((cups) => ({
    cups, cancellations: Number(cups === 0), drinks: cups ? [{ value: 'latte', count: cups }] : [],
  }));
  assert.deepEqual(summarizeShopYear(customers), {
    customers: 11, pickupCustomers: 10, cups: 18, cancellations: 1,
    mostPopularDrink: 'latte', drinks: [{ value: 'latte', count: 18 }],
    ranking: [
      { cups: 5, customers: 2, rank: 1, percentile: 100, topTenPercent: true },
      { cups: 1, customers: 8, rank: 3, percentile: 80, topTenPercent: false },
    ],
  });
});

test('the current year becomes eligible for recaps on December 26 in New York', () => {
  assert.equal(latestRecapYear(new Date('2026-12-26T04:59:59Z')), 2025);
  assert.equal(latestRecapYear(new Date('2026-12-26T05:00:00Z')), 2026);
  assert.equal(latestRecapYear(new Date('2027-01-03T12:00:00Z')), 2026);
});

test('finalization needs no backfill marker and publishes the same December cutoff for both years', async () => {
  const menu = menuContainer();
  const shopId = 'shop-stats:2026';
  const id = customerStatsId(phone, 2026);
  const dates = [
    order({
      createdAt: '2026-12-26T04:59:59Z',
      statusHistory: [{ status: 'picked-up', at: '2026-12-26T05:02:00Z' }],
    }),
    order({ id: secondId, createdAt: '2026-12-26T05:00:00Z', coffee: 'cortado' }),
    order({ id: '33333333-3333-4333-8333-333333333333', createdAt: '2026-12-27T13:00:00Z', status: 'cancelled' }),
    order({ createdAt: '2025-12-25T18:00:00Z' }),
    order({ id: secondId, createdAt: '2025-12-26T18:00:00Z' }),
  ];
  for (const source of dates) await upsertStatsEntry(menu, source);

  assert.equal(await finalizeYearStats(menu, 2026, { skipCompleted: true }), 1);
  const { summary, orders } = menu.records.get(id);
  assert.equal(Object.keys(orders).length, 3);
  assert.equal(summary.throughDate, '2026-12-25');
  assert.equal(summary.cups, 1);
  assert.equal(summary.cancellations, 0);
  assert.equal(summary.lastCoffee.createdAt, dates[0].createdAt);
  assert.equal(summary.yearOverYear.previous.cups, 1);
  assert.equal(summary.yearOverYear.cupChange, 0);
  const shop = menu.records.get(shopId);
  assert.equal(shop.throughDate, summary.throughDate);
  assert.equal(shop.cups, 1);
  assert.equal(shop.cancellations, 0);
  assert.equal(shop.mostPopularDrink, 'latte');

  await upsertStatsEntry(menu, { ...dates[0], coffee: 'cortado' });
  const before = menu.writes;
  assert.equal(await finalizeYearStats(menu, 2026, { skipCompleted: true }), null);
  assert.equal(menu.writes, before);
  assert.equal(menu.records.get(shopId).mostPopularDrink, 'latte');
  await finalizeYearStats(menu, 2026);
  assert.equal(menu.records.get(shopId).mostPopularDrink, 'cortado');
});

test('the monthly timer rebuilds projections and the yearly timer finalizes, reading flavor labels from menu', async (t) => {
  const { app } = await import('@azure/functions');
  const { CosmosClient } = await import('@azure/cosmos');
  const previousEnv = process.env;
  process.env = {
    ...previousEnv,
    AZURE_FUNCTIONS_ENVIRONMENT: 'Development', WEBSITE_INSTANCE_ID: '', KOPI_COSMOS_EMULATOR: 'true',
    COSMOS_ENDPOINT: '', COSMOS: 'test-trigger-connection', COSMOS_DATABASE: 'kopi-test',
    COSMOS_CONTAINER: 'orders', COSMOS_MENU_CONTAINER: 'menu', COSMOS_CUSTOMER_STATS_CONTAINER: 'customer-stats',
    WEB_PUSH_PUBLIC_KEY: '',
  };
  t.after(() => { process.env = previousEnv; });

  const handlers = new Map();
  const cosmosTriggers = [];
  t.mock.method(app, 'cosmosDB', (name) => cosmosTriggers.push(name));
  t.mock.method(app, 'timer', (name, { handler }) => handlers.set(name, handler));
  t.mock.method(app, 'http', () => {});

  const year = latestRecapYear();
  const source = order({ createdAt: `${year}-12-25T18:00:00Z`, creamer: { flavor: 'vanilla', amount: 25 } });
  const stats = menuContainer();
  const containers = {
    orders: {
      item: () => ({ read: async () => ({ resource: source }) }),
      items: { query: () => ({ async* getAsyncIterator() { yield { resources: [source] }; } }) },
    },
    menu: { items: { query: () => ({
      fetchAll: async () => ({ resources: [{ id: 'vanilla', type: creamerType, flavor: 'Vanilla', manufacturer: 'Test' }] }),
    }) } },
    'customer-stats': stats,
  };
  t.mock.method(CosmosClient.prototype, 'database', () => ({
    container: (name) => {
      assert.ok(Object.hasOwn(containers, name), `Unexpected Cosmos container: ${name}`);
      return containers[name];
    },
  }));
  await import('../src/functions.js');

  assert.deepEqual(cosmosTriggers, []);
  await handlers.get('rebuildCustomerStats')({}, { log() {} });
  const id = customerStatsId(phone, year);
  assert.equal(stats.records.get(id).orders[source.id].creamer.flavor, 'Vanilla');
  assert.equal(stats.records.get(id).summary, undefined);
  await handlers.get('finalizeYearInReview')({}, { log() {} });
  assert.equal(stats.records.get(id).summary.cups, 1);
  assert.equal(stats.records.get(`shop-stats:${year}`).cups, 1);
});
