import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateOperationalData, migrateSettings } from '../src/storage-migrations.js';

function container(id, documents = []) {
  const saved = new Map(documents.map((document) => [document.id, document]));
  return {
    id, saved,
    items: {
      query: (query) => ({ fetchAll: async () => {
        const parameters = Object.fromEntries(query.parameters?.map(({ name, value }) => [name, value]) ?? []);
        const resources = [...saved.values()].filter((item) => {
          if (parameters['@ids']) return parameters['@ids'].includes(item.id) || item.type === parameters['@pushType'];
          if (parameters['@types']) return parameters['@types'].includes(item.type);
          if (parameters['@prefix']) return item.id.startsWith(parameters['@prefix']);
          assert.equal(query, 'SELECT * FROM c');
          return true;
        });
        return { resources };
      } }),
      async create(document) {
        assert.ok(!saved.has(document.id));
        saved.set(document.id, { ...document, _etag: 'new' });
      },
    },
  };
}

test('copies only legacy settings and verifies an identical partial or complete copy', async () => {
  const phones = { id: 'allowed-phones', phones: [] };
  const shop = { id: 'shop-status', open: false };
  const grinder = { id: 'settings:grinder', activeGrinderId: 'original' };
  const push = { id: 'admin-push-example', type: 'admin-push' };
  const legacy = [phones, shop, grinder, push, { id: 'current-beans' }, { id: 'order-counter' },
    { id: 'active-order:example' }, { id: 'customer-stats:example' }, { id: 'coffee', type: 'bean' }]
    .map((item) => ({ ...item, _etag: 'old', _rid: 'old' }));
  const menu = container('menu', legacy);
  const settings = container('settings', [{ ...phones, _etag: 'existing' }]);

  assert.equal(await migrateSettings(menu, settings), 4);
  assert.deepEqual([...settings.saved.values()], [
    { ...phones, _etag: 'existing' }, { ...shop, _etag: 'new' }, { ...grinder, _etag: 'new' }, { ...push, _etag: 'new' },
  ]);
  assert.equal(await migrateSettings(menu, settings), 4);
  assert.deepEqual([...menu.saved.values()], legacy);
});

test('refuses to write when the destination contains divergent or deleted settings', async () => {
  const menu = container('menu', [{ id: 'allowed-phones', phones: [] }, { id: 'shop-status', open: true }]);
  for (const existing of [
    { id: 'shop-status', open: false },
    { id: 'admin-push-removed', type: 'admin-push' },
  ]) {
    const settings = container('settings', [existing]);
    await assert.rejects(migrateSettings(menu, settings), /nothing was overwritten/);
    assert.deepEqual([...settings.saved.values()], [existing]);
  }
});

test('copies customer and shop stats and active-order locks without moving the backfill marker', async () => {
  const projection = { id: 'customer-stats:example:2025', type: 'customer-stats', summary: { cups: 2 } };
  const recap = { id: 'shop-stats:2025', type: 'shop-stats', throughDate: '2025-12-25' };
  const lock = { id: 'active-order:example', orderId: 'order', at: '2026-01-01T00:00:00Z' };
  const marker = { id: 'backfill:customer-stats:v1', type: 'backfill', status: 'completed' };
  const counter = { id: 'order-counter', last: 12 };
  const phones = { id: 'allowed-phones', phones: [] };
  const legacy = [projection, recap, lock, marker, counter, phones];
  const menu = container('menu', legacy);
  const settings = container('settings', [phones]);
  const stats = container('customer-stats', [{ ...projection, _etag: 'existing' }]);

  assert.deepEqual(await migrateOperationalData(menu, settings, stats), { statsCount: 2, lockCount: 1 });
  assert.deepEqual([...stats.saved.values()], [{ ...projection, _etag: 'existing' }, { ...recap, _etag: 'new' }]);
  assert.deepEqual([...settings.saved.values()], [phones, { ...lock, _etag: 'new' }]);
  assert.deepEqual(await migrateOperationalData(menu, settings, stats), { statsCount: 2, lockCount: 1 });
  assert.deepEqual([...menu.saved.values()], legacy);
});

test('refuses stale or conflicting destination locks without changing settings', async () => {
  const lock = { id: 'active-order:example', orderId: 'original' };
  const unrelated = { id: 'active-order:other', orderId: 'other' };
  const menu = container('menu', [lock]);
  const stats = container('customer-stats');
  for (const existing of [{ ...lock, orderId: 'different' }, unrelated]) {
    const settings = container('settings', [existing]);
    await assert.rejects(migrateOperationalData(menu, settings, stats), /order locks.*nothing was overwritten/);
    assert.deepEqual([...settings.saved.values()], [existing]);
  }
});
