import test from 'node:test';
import assert from 'node:assert/strict';
import { getMenu } from '../src/menu-admin.js';
import { createOrder } from '../src/orders.js';
import { getShopStatus, updateShopSettings, shopClosedMessage } from '../src/shop.js';
import { memoryRepositories, samplePhone } from './memory-repositories.js';

const request = {
  requestId: '01234567-89ab-4cde-8f01-23456789abcd',
  coffee: 'latte',
  caffeine: 2,
  phone: samplePhone,
  creamer: null,
};
const findCustomer = async (phone) => ({ phone, name: 'Customer' });
const weekdayHours = { enabled: true, days: [1, 2, 3, 4, 5], opensAt: '09:00', closesAt: '17:00' };

test('shop availability defaults open, persists changes, and rejects invalid values', async () => {
  const { menu } = memoryRepositories();
  assert.deepEqual((await getShopStatus(menu)).jsonBody, { open: true });
  assert.equal((await getMenu(menu, menu)).jsonBody.shop.open, true);
  assert.equal((await updateShopSettings({ open: 'false' }, menu)).status, 400);
  assert.equal((await updateShopSettings({ open: false }, menu)).status, 200);
  assert.deepEqual((await getShopStatus(menu)).jsonBody, { open: false });
  assert.equal((await getMenu(menu, menu)).jsonBody.shop.open, false);
  assert.equal((await updateShopSettings({ open: true }, menu)).status, 200);
  assert.deepEqual((await getShopStatus(menu)).jsonBody, { open: true });
});

test('scheduled hours follow Eastern time, weekday selection, and daylight saving time', async () => {
  const { menu } = memoryRepositories();
  assert.equal((await updateShopSettings({ schedule: weekdayHours }, menu)).status, 200);
  assert.deepEqual((await getMenu(menu, menu)).jsonBody.shop, {
    open: true, schedule: weekdayHours, timeZone: 'America/New_York',
  });
  const openAt = async (iso) => (await getShopStatus(menu, new Date(iso))).jsonBody.open;
  assert.equal(await openAt('2026-01-05T13:59:59Z'), false);
  assert.equal(await openAt('2026-01-05T14:00:00Z'), true);
  assert.equal(await openAt('2026-01-05T22:00:00Z'), false);
  assert.equal(await openAt('2026-07-06T13:00:00Z'), true);
  assert.equal(await openAt('2026-07-11T13:00:00Z'), false);
  await updateShopSettings({ open: false }, menu);
  assert.equal(await openAt('2026-07-06T13:00:00Z'), false);
  await updateShopSettings({ open: true }, menu);
  assert.equal(await openAt('2026-07-06T13:00:00Z'), true);
  assert.equal(await openAt('2026-07-11T13:00:00Z'), false);
  await updateShopSettings({ schedule: { ...weekdayHours, enabled: false } }, menu);
  assert.equal(await openAt('2026-07-11T13:00:00Z'), true);
});

test('only scheduled closures advertise the actual next opening in shop time', async () => {
  const { menu } = memoryRepositories();
  await updateShopSettings({ schedule: weekdayHours }, menu);
  const statusAt = async (iso) => (await getShopStatus(menu, new Date(iso))).jsonBody;
  assert.deepEqual(await statusAt('2026-07-06T12:15:00Z'), {
    open: false, message: 'Check again today at 9:00 AM Eastern Time.',
    reopeningTime: '9:00 AM Eastern Time today',
  });
  assert.deepEqual(await statusAt('2026-07-06T21:00:00Z'), {
    open: false, message: 'Check again tomorrow at 9:00 AM Eastern Time.',
    reopeningTime: '9:00 AM Eastern Time tomorrow',
  });
  assert.deepEqual(await statusAt('2026-07-10T21:00:00Z'), {
    open: false, message: 'Check again on Monday at 9:00 AM Eastern Time.',
    reopeningTime: '9:00 AM Eastern Time on Monday',
  });
  await updateShopSettings({ open: false }, menu);
  assert.deepEqual(await statusAt('2026-07-10T21:00:00Z'), { open: false });
  await updateShopSettings({ schedule: { ...weekdayHours, enabled: false } }, menu);
  assert.deepEqual(await statusAt('2026-07-10T21:00:00Z'), { open: false });
});

test('reopening notice skips nonexistent times and checks repeated hours', async () => {
  const { menu } = memoryRepositories();
  const sunday = { enabled: true, days: [0], opensAt: '02:30', closesAt: '04:00' };
  await updateShopSettings({ schedule: sunday }, menu);
  const statusAt = async (iso) => (await getShopStatus(menu, new Date(iso))).jsonBody;
  assert.deepEqual(await statusAt('2026-03-08T06:59:00Z'), {
    open: false, message: 'Check again today at 3:00 AM Eastern Time.',
    reopeningTime: '3:00 AM Eastern Time today',
  });
  await updateShopSettings({ schedule: { ...sunday, opensAt: '01:30', closesAt: '01:45' } }, menu);
  assert.deepEqual(await statusAt('2026-11-01T05:50:00Z'), {
    open: false, message: 'Check again today at 1:30 AM Eastern Time.',
    reopeningTime: '1:30 AM Eastern Time today',
  });
});

test('overnight hours belong to the opening day, including across the end of the week', async () => {
  const { menu } = memoryRepositories();
  const schedule = { enabled: true, days: [6], opensAt: '22:00', closesAt: '02:00' };
  await updateShopSettings({ schedule }, menu);
  for (const invalid of [{ days: [] }, { days: [6, 6] }, { closesAt: '24:00' }, { closesAt: '22:00' }]) {
    assert.equal((await updateShopSettings({ schedule: { ...schedule, ...invalid } }, menu)).status, 400);
  }
  const openAt = async (iso) => (await getShopStatus(menu, new Date(iso))).jsonBody.open;
  assert.equal(await openAt('2026-01-11T03:00:00Z'), true); // Saturday 10 PM in New York
  assert.equal(await openAt('2026-01-11T06:59:59Z'), true);
  assert.equal(await openAt('2026-01-11T07:00:00Z'), false);
  assert.equal(await openAt('2026-01-12T06:00:00Z'), false);
});

test('closing time during order submission releases the slot', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-05T21:59:59Z') });
  const { menu, orders } = memoryRepositories();
  await updateShopSettings({ schedule: weekdayHours }, menu);
  const loadBeans = async () => {
    t.mock.timers.tick(1000);
    return { beans: {} };
  };
  const closed = await createOrder(request, orders, findCustomer, loadBeans, undefined, { locks: menu, settings: menu });
  assert.equal(closed.status, 409);
  assert.equal(closed.jsonBody.error, shopClosedMessage);
  assert.equal(await menu.read(`active-order:${samplePhone}`), undefined);
  assert.equal(await orders.read(request.requestId), undefined);
});

test('a manually closed shop rejects new orders but allows retries of saved orders', async () => {
  const { menu, orders } = memoryRepositories();
  const place = (body = request) => createOrder(body, orders, findCustomer, undefined, undefined, { locks: menu, settings: menu });

  assert.equal((await place()).status, 201);
  assert.equal((await updateShopSettings({ open: false, schedule: weekdayHours }, menu)).status, 200);
  assert.equal((await place()).status, 200);

  const otherPhone = '+12025550124';
  const otherOrder = {
    ...request, requestId: '11234567-89ab-4cde-8f01-23456789abcd', phone: otherPhone,
  };
  for (const acceptClosedShop of [undefined, false, true]) {
    const closed = await place({ ...otherOrder, acceptClosedShop });
    assert.equal(closed.status, 409);
    assert.equal(closed.jsonBody.error, shopClosedMessage);
    assert.equal(await orders.read(otherOrder.requestId), undefined);
    assert.equal(await menu.read(`active-order:${otherPhone}`), undefined);
  }
  assert.equal((await place({ ...otherOrder, acceptClosedShop: 'true' })).status, 400);
});

test('outside scheduled hours orders require acknowledgement and still use the customer lock', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-05T22:00:00Z') });
  const { menu, orders } = memoryRepositories();
  await updateShopSettings({ schedule: weekdayHours }, menu);
  assert.equal((await getShopStatus(menu)).jsonBody.open, false);
  const place = (body) => createOrder(body, orders, findCustomer, undefined, undefined, { locks: menu, settings: menu });
  assert.deepEqual(await place(request), { status: 409, jsonBody: { error: shopClosedMessage } });
  assert.equal((await place({ ...request, acceptClosedShop: true })).status, 201);
  assert.equal((await orders.read(request.requestId)).status, 'received');
  assert.equal((await place(request)).status, 200);
  const duplicate = await place({ ...request, requestId: '21234567-89ab-4cde-8f01-23456789abcd', acceptClosedShop: true });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.jsonBody.error, /already have an order in progress/);
});

test('manually closing during an acknowledged order rejects it and releases the slot', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-05T22:00:00Z') });
  const { menu, orders } = memoryRepositories();
  await updateShopSettings({ schedule: weekdayHours }, menu);
  const loadBeans = async () => {
    await updateShopSettings({ open: false }, menu);
    return { beans: {} };
  };
  const result = await createOrder({ ...request, acceptClosedShop: true }, orders, findCustomer, loadBeans, undefined,
    { locks: menu, settings: menu });
  assert.deepEqual(result, { status: 409, jsonBody: { error: shopClosedMessage } });
  assert.equal(await menu.read(`active-order:${samplePhone}`), undefined);
  assert.equal(await orders.read(request.requestId), undefined);
});

test('shop availability reports conditional-write conflicts and propagates storage failures', async () => {
  const { menu } = memoryRepositories();
  await updateShopSettings({ open: false }, menu);
  const existing = await menu.read('shop-status');
  const stale = { ...menu, read: async (id) => (id === 'shop-status' ? existing : menu.read(id)) };
  await updateShopSettings({ open: true }, menu);
  assert.equal((await updateShopSettings({ open: false }, { ...stale, replace: async () => {
    throw Object.assign(new Error('Changed'), { code: 412 });
  } })).status, 409);
  await assert.rejects(updateShopSettings({ open: false }, {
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
  await assert.rejects(createOrder(request, orders, findCustomer, undefined, undefined,
    { locks: menu, settings: failingMenu }), /Cosmos unavailable/);
  assert.equal(await menu.read(`active-order:${samplePhone}`), undefined);
});
