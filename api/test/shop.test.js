import test from 'node:test';
import assert from 'node:assert/strict';
import { getMenu } from '../src/menu-admin.js';
import { createOrder } from '../src/orders.js';
import { getShopStatus, setShopOpen, shopClosedMessage } from '../src/shop.js';
import { memoryRepositories, samplePhone } from './memory-repositories.js';

const request = {
  requestId: '01234567-89ab-4cde-8f01-23456789abcd',
  coffee: 'latte',
  caffeine: 2,
  phone: samplePhone,
  creamer: null,
};
const findCustomer = async (phone) => ({ phone, name: 'Customer' });

test('shop availability defaults open, persists changes, and rejects invalid values', async () => {
  const { menu } = memoryRepositories();
  assert.deepEqual((await getShopStatus(menu)).jsonBody, { open: true });
  assert.equal((await getMenu(menu)).jsonBody.shopOpen, true);
  assert.equal((await setShopOpen({ open: 'false' }, menu)).status, 400);
  assert.equal((await setShopOpen({ open: false }, menu)).status, 200);
  assert.deepEqual((await getShopStatus(menu)).jsonBody, { open: false });
  assert.equal((await getMenu(menu)).jsonBody.shopOpen, false);
  assert.equal((await setShopOpen({ open: true }, menu)).status, 200);
  assert.deepEqual((await getShopStatus(menu)).jsonBody, { open: true });
});

test('closed shop rejects new orders without taking a slot but still accepts a retry of an existing order', async () => {
  const { menu, orders } = memoryRepositories();
  const place = (body = request) => createOrder(body, orders, findCustomer, undefined, undefined, menu);

  assert.equal((await place()).status, 201);
  assert.equal((await setShopOpen({ open: false }, menu)).status, 200);
  assert.equal((await place()).status, 200);

  const otherPhone = '+12025550124';
  const closed = await place({
    ...request, requestId: '11234567-89ab-4cde-8f01-23456789abcd', phone: otherPhone,
  });
  assert.equal(closed.status, 409);
  assert.equal(closed.jsonBody.error, shopClosedMessage);
  assert.equal(await orders.read('11234567-89ab-4cde-8f01-23456789abcd'), undefined);
  assert.equal(await menu.read(`active-order:${otherPhone}`), undefined);
});

test('shop availability reports conditional-write conflicts and propagates storage failures', async () => {
  const { menu } = memoryRepositories();
  await setShopOpen({ open: false }, menu);
  const existing = await menu.read('shop-status');
  const stale = { ...menu, read: async (id) => (id === 'shop-status' ? existing : menu.read(id)) };
  await setShopOpen({ open: true }, menu);
  assert.equal((await setShopOpen({ open: false }, { ...stale, replace: async () => {
    throw Object.assign(new Error('Changed'), { code: 412 });
  } })).status, 409);
  await assert.rejects(setShopOpen({ open: false }, {
    ...menu, replace: async () => { throw new Error('Cosmos unavailable'); },
  }), /Cosmos unavailable/);
});

test('a shop-status read failure after claiming a slot releases the slot', async () => {
  const { menu, orders } = memoryRepositories();
  let statusReads = 0;
  const failingMenu = {
    ...menu,
    read: async (id) => {
      if (id === 'shop-status' && ++statusReads === 2) throw new Error('Cosmos unavailable');
      return menu.read(id);
    },
  };
  await assert.rejects(createOrder(request, orders, findCustomer, undefined, undefined, failingMenu), /Cosmos unavailable/);
  assert.equal(await menu.read(`active-order:${samplePhone}`), undefined);
});
