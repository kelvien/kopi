import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateSettings } from '../src/migrate-settings.js';

function container(id, documents = []) {
  const saved = new Map(documents.map((document) => [document.id, document]));
  return {
    id, saved,
    items: {
      query: (query) => ({ fetchAll: async () => {
        const [ids, pushType] = query.parameters?.map(({ value }) => value) ?? [];
        return { resources: [...saved.values()].filter((item) => !ids || ids.includes(item.id) || item.type === pushType) };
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
