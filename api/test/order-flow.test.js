import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhone, findCustomer } from '../src/allowed-phones.js';
import {
  completeOrder, getGrindHistory, listOrders, setHalfCaffGrindSize, setOrderGrindSize, setOrderShotDetails, updateOrderStatus,
} from '../src/admin.js';
import { loadOrderBeans } from '../src/beans.js';
import { originalGrinder, setGrinderProfile } from '../src/grinders.js';
import { setBeanGrindSize, setHalfCaffBlend } from '../src/menu-admin.js';
import {
  cancelOwnOrder, completeOwnOrder, createOrder, dismissOwnCancellation, listActiveOrders, updateOwnCustomerNote,
} from '../src/orders.js';
import { memoryRepositories, samplePhone } from './memory-repositories.js';

test('checks the phone, then places, retries, and manages an order', async () => {
  const { menu, orders } = memoryRepositories();
  const phone = samplePhone;
  assert.equal((await checkPhone({ phone }, menu)).status, 200);
  assert.equal((await checkPhone({ phone: '+12025550124' }, menu)).status, 403);

  const body = {
    requestId: '00000000-0000-4000-8000-000000000001',
    phone,
    coffee: 'latte',
    caffeine: 2,
    creamer: null,
  };
  const placeOrder = () => createOrder(body, orders, (value) => findCustomer(value, menu), (caffeine) => loadOrderBeans(menu, caffeine),
    undefined, { locks: menu, settings: menu });
  assert.equal((await placeOrder()).status, 201);
  assert.equal((await placeOrder()).status, 200);

  await updateOrderStatus(body.requestId, { status: 'ready' }, orders);
  const { jsonBody } = await listOrders(orders);
  assert.equal(jsonBody.orders.length, 1);
  assert.equal(jsonBody.orders[0].status, 'ready');
  assert.deepEqual(jsonBody.orders[0].beans.map((bean) => bean.name), ['Local Test Roast']);

  const queue = () => listActiveOrders({ phone }, orders, (value) => findCustomer(value, menu));
  assert.equal((await queue()).jsonBody.orders[0].status, 'ready');
  assert.equal((await queue()).jsonBody.orders[0].name, 'Test Customer');
  await updateOrderStatus(body.requestId, { status: 'picked-up' }, orders);
  assert.deepEqual((await queue()).jsonBody.orders, []);
});

test('grind history returns the last good shot and recent grinds for the exact bean or blend', async () => {
  const { orders } = memoryRepositories();
  const create = async (index, caffeine, decafId = 'swiss', grindRecord) => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    const createdAt = '2020-01-01T10:00:00.000Z';
    const beans = {
      ...(caffeine !== 0 && { caffeinated: { id: 'house', name: 'House' } }),
      ...(caffeine !== 2 && { decaf: { id: decafId, name: 'Decaf' } }),
    };
    await orders.create({
      id, caffeine, beans, createdAt, status: 'received',
      ...(grindRecord && { grindRecord }),
    });
    return id;
  };
  const caffKey = JSON.stringify([2, 'house']);
  const blendKey = JSON.stringify([1, 'house', 'swiss']);
  const record = (key, grindSize, result, minute) => ({
    key, grindSize, result, at: `2020-01-01T10:0${minute}:00.000Z`,
  });
  await create(1, 2, undefined, record(caffKey, 12, 'good', 1));
  await create(2, 1, 'swiss', record(blendKey, 16, 'good', 1));
  await create(3, 1, 'other-decaf', record(JSON.stringify([1, 'house', 'other-decaf']), 99, 'good', 9));
  await create(4, 0, 'swiss', record(JSON.stringify([0, 'swiss']), 98, 'good', 9));
  for (let minute = 2; minute <= 5; minute++) {
    await create(10 + minute, 1, 'swiss', record(blendKey, 16 + minute, minute === 5 ? null : 'too-fast', minute));
  }
  await create(19, 1, 'swiss', record(blendKey, 15, 'too-slow', 7));
  await create(18, 1, 'swiss', record(blendKey, 14, 'good', 6));
  const next = await create(20, 1, 'swiss', { ...record(blendKey, 97, 'good', 9), experimental: true });
  const { recent, lastGood } = (await getGrindHistory(next, orders)).jsonBody;
  assert.deepEqual(lastGood, { grindSize: 14, result: 'good', shotSeconds: null, at: '2020-01-01T10:06:00.000Z' });
  assert.equal(recent.length, 8);
  assert.deepEqual(recent.slice(0, 2), [
    { grindSize: 97, result: 'good', shotSeconds: null, at: '2020-01-01T10:09:00.000Z' },
    { grindSize: 15, result: 'too-slow', shotSeconds: null, at: '2020-01-01T10:07:00.000Z' },
  ]);
  assert.equal(recent.some(({ grindSize }) => grindSize === 98 || grindSize === 99), false);
  const singleBean = await create(21, 2);
  assert.equal((await getGrindHistory(singleBean, orders)).jsonBody.lastGood.grindSize, 12);
  const unmatched = await create(22, 1, 'new-decaf');
  const emptyHistory = (await getGrindHistory(unmatched, orders)).jsonBody;
  assert.equal(emptyHistory.lastGood, null);
  assert.deepEqual(emptyHistory.recent, []);
  assert.equal((await getGrindHistory('invalid-id', orders)).status, 404);
});

test('switching grinders restores profile-specific defaults and shots without relabeling work in progress', async () => {
  const { orders, menu } = memoryRepositories();
  const pair = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf' };
  await setHalfCaffBlend({ ...pair, initialGrindSize: 13 }, menu);
  const orderId = async (index, caffeine, legacyRecord) => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    await orders.create({
      id, caffeine, status: 'received', statusHistory: [],
      ...await loadOrderBeans(menu, caffeine), ...(legacyRecord && { grindTrial: legacyRecord }),
    });
    return id;
  };
  const blendKey = JSON.stringify([1, pair.caffeinatedBeanId, pair.decafBeanId]);
  const old = await orderId(1, 1, { key: blendKey, grindSize: 14, result: 'good', at: '2026-01-01T00:00:00.000Z' });
  const pending = await orderId(2, 1);
  const single = await orderId(3, 2);
  const next = await orderId(4, 1);
  const history = async (id) => (await getGrindHistory(id, orders, { menu, settings: menu })).jsonBody;
  assert.equal((await history(next)).lastGood.grindSize, 14);

  const newProfile = await setGrinderProfile({ name: ' Espresso grinder ' }, menu, true);
  assert.equal(newProfile.status, 201);
  const grinderId = newProfile.jsonBody.activeGrinderId;
  assert.equal((await setGrinderProfile({ name: 'espresso grinder' }, menu, true)).status, 409);
  assert.equal((await history(next)).grinder.name, 'Espresso grinder');
  assert.equal((await history(next)).initialGrindSize, null);
  assert.equal((await history(single)).initialGrindSize, null);
  assert.deepEqual((await history(next)).recent, []);
  await setHalfCaffBlend({ ...pair, grinderId, initialGrindSize: 21 }, menu, menu);
  await setBeanGrindSize(pair.caffeinatedBeanId, { caffeine: 'caffeinated', grinderId, initialGrindSize: 22 }, menu, menu);
  assert.equal((await history(next)).initialGrindSize, 21);
  assert.equal((await history(single)).initialGrindSize, 22);
  assert.equal((await setHalfCaffGrindSize(pending, { halfCaffGrindSize: 23, grinderId }, orders, menu)).status, 200);
  await updateOrderStatus(pending, { status: 'preparing', from: 'received' }, orders);

  assert.equal((await setGrinderProfile({ grinderId: originalGrinder.id }, menu, false)).status, 200);
  assert.equal((await history(next)).initialGrindSize, 13);
  assert.equal((await history(single)).initialGrindSize, 12);
  assert.equal((await history(next)).lastGood.grindSize, 14);
  assert.equal((await history(pending)).grinder.id, grinderId);
  assert.equal((await setHalfCaffGrindSize(pending, { halfCaffGrindSize: 23, grinderId: originalGrinder.id }, orders, menu)).status, 409);
  const ready = { status: 'ready', from: 'preparing', shotResult: 'good', preparedGrindSize: 23 };
  assert.equal((await updateOrderStatus(pending, { ...ready, preparedGrinderId: originalGrinder.id }, orders)).status, 409);
  assert.equal((await updateOrderStatus(pending, { ...ready, preparedGrinderId: grinderId }, orders)).status, 200);
  assert.equal((await orders.read(pending)).grindRecord.grinderId, grinderId);
  assert.deepEqual((await history(next)).recent.map(({ grindSize }) => grindSize), [14]);

  await setGrinderProfile({ grinderId }, menu, false);
  assert.equal((await history(next)).lastGood.grindSize, 23);
  assert.deepEqual((await history(next)).recent.map(({ grindSize }) => grindSize), [23]);
  assert.equal((await history(next)).initialGrindSize, 21);
  assert.equal((await orders.read(old)).grindTrial.grindSize, 14);
});

test('completed orders cannot be cancelled or moved back to an earlier status', async () => {
  const { orders, menu } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const nextId = '00000000-0000-4000-8000-000000000002';
  const find = (phone) => findCustomer(phone, menu);
  const place = (requestId) => createOrder(
    { requestId, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null },
    orders, find, undefined, undefined, { locks: menu, settings: menu },
  );
  const change = (body) => updateOrderStatus(id, body, orders);

  assert.equal((await place(id)).status, 201);
  assert.equal((await change({ status: 'picked-up' })).status, 200);
  assert.equal((await completeOrder(id, orders)).status, 200);
  const snapshot = structuredClone(await orders.read(id));

  for (const body of [
    { status: 'cancelled' },
    { status: 'cancelled', from: 'picked-up' },
    { status: 'cancelled', from: 'picked-up', fromCompleted: true },
    { status: 'ready', from: 'picked-up' },
    { status: 'ready', from: 'picked-up', fromCompleted: true },
    { status: 'picked-up', from: 'picked-up', fromCompleted: true },
    { status: 'ready' },
  ]) {
    const response = await change(body);
    assert.equal(response.status, 409);
    assert.match(response.jsonBody.error, /Completed orders cannot be changed or cancelled/);
  }
  assert.deepEqual(await orders.read(id), snapshot);
  assert.equal((await place(nextId)).status, 201);
});

test('recent grind results merge current and legacy records and are limited to the latest ten', async () => {
  const { orders } = memoryRepositories();
  const key = JSON.stringify([0, 'swiss']);
  for (let index = 1; index <= 12; index++) {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    await orders.create({
      id, caffeine: 0, status: 'picked-up',
      beans: { decaf: { id: 'swiss', name: 'Decaf', grindSize: 30 } },
      [index % 2 ? 'grindTrial' : 'grindRecord']: {
        key, grindSize: index, result: 'too-slow',
        at: `2020-01-01T10:${String(index).padStart(2, '0')}:00.000Z`,
      },
    });
  }
  const currentId = '00000000-0000-4000-8000-000000000012';
  const { lastGood, recent } = (await getGrindHistory(currentId, orders)).jsonBody;
  assert.equal(lastGood, null);
  assert.deepEqual(recent.map(({ grindSize }) => grindSize), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  assert.equal(recent.every(({ result }) => result === 'too-slow'), true);
  await orders.create({
    id: '00000000-0000-4000-8000-000000000013',
    grindTrial: { key, grindSize: 2, result: 'good', at: '2020-01-01T10:00:00.000Z' },
  });
  const withOlderGood = (await getGrindHistory(currentId, orders)).jsonBody;
  assert.equal(withOlderGood.lastGood.grindSize, 2);
  assert.deepEqual(withOlderGood.recent, recent);
});

test('Ready snapshots rated and unrated grinds without a flag and preserves existing feedback when rerating is skipped', async () => {
  const { orders } = memoryRepositories();
  const create = async (index, status) => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    await orders.create({
      id, caffeine: 0, status, statusHistory: [],
      beans: { decaf: { id: 'swiss', name: 'Decaf', grindSize: 13 } },
    });
    return id;
  };
  const id = await create(1, 'preparing');
  const ready = (options = {}, repository = orders) => updateOrderStatus(id, {
    status: 'ready', from: 'preparing', ...options,
  }, repository);
  assert.equal((await ready({ shotResult: 'invalid' })).status, 400);
  assert.equal((await ready({ preparedGrindSize: 14 })).status, 409);
  assert.equal((await ready({ shotResult: 'good', preparedGrindSize: 14 })).status, 409);
  assert.equal((await ready({ shotResult: 'good', preparedGrindSize: 13 }, {
    ...orders,
    updateStatus: async () => { throw Object.assign(new Error('The grind changed.'), { code: 412 }); },
  })).status, 409);
  assert.equal((await orders.read(id)).status, 'preparing');
  assert.equal((await orders.read(id)).grindRecord, undefined);
  const rated = await ready({ shotResult: 'good', preparedGrindSize: 13, finalizedGrind: true });
  assert.equal(rated.status, 200);
  const snapshot = rated.jsonBody.order.shotFeedback;
  assert.deepEqual(snapshot, { grindSize: 13, result: 'good', shotSeconds: null, at: rated.jsonBody.order.updatedAt });
  assert.equal((await ready({ shotResult: 'too-slow', preparedGrindSize: 13 })).status, 409);
  await updateOrderStatus(id, { status: 'preparing', from: 'ready' }, orders);
  assert.deepEqual((await ready({ finalizedGrind: true, preparedGrindSize: 13 })).jsonBody.order.shotFeedback, snapshot);

  const unrated = await create(2, 'preparing');
  assert.equal((await updateOrderStatus(unrated, { status: 'ready', from: 'preparing' }, orders)).jsonBody.order.shotFeedback, null);
  const next = await create(3, 'received');
  const { lastGood, recent } = (await getGrindHistory(next, orders)).jsonBody;
  assert.deepEqual(lastGood, snapshot);
  assert.deepEqual(recent.map(({ grindSize, result }) => [grindSize, result]).sort(), [[13, null], [13, 'good']]);
});

test('Ready records an optional shot time with or without a rating and rejects invalid times', async () => {
  const { orders } = memoryRepositories();
  const create = async (index) => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    await orders.create({
      id, caffeine: 0, status: 'preparing', statusHistory: [],
      beans: { decaf: { id: 'swiss', name: 'Decaf', grindSize: 13 } },
    });
    return id;
  };
  const ready = (id, options) => updateOrderStatus(id, { status: 'ready', from: 'preparing', preparedGrindSize: 13, ...options }, orders);
  const id = await create(1);
  for (const shotSeconds of ['25', 0, -3, 601, Number.NaN, null]) {
    assert.equal((await ready(id, { shotResult: 'too-fast', shotSeconds })).status, 400);
  }
  assert.equal((await orders.read(id)).status, 'preparing');
  const timed = await ready(id, { shotResult: 'too-fast', shotSeconds: 18.26 });
  assert.equal(timed.status, 200);
  assert.deepEqual(timed.jsonBody.order.shotFeedback, { grindSize: 13, result: 'too-fast', shotSeconds: 18.3, at: timed.jsonBody.order.updatedAt });

  const timeOnly = await ready(await create(2), { shotSeconds: 31 });
  assert.deepEqual(timeOnly.jsonBody.order.shotFeedback, { grindSize: 13, result: null, shotSeconds: 31, at: timeOnly.jsonBody.order.updatedAt });
  const { recent } = (await getGrindHistory(await create(3), orders)).jsonBody;
  assert.deepEqual(recent.map(({ result, shotSeconds }) => [result, shotSeconds]).sort(), [[null, 31], ['too-fast', 18.3]]);

  const noGrind = '00000000-0000-4000-8000-000000000004';
  await orders.create({ id: noGrind, caffeine: 0, status: 'preparing', statusHistory: [], beans: { decaf: { id: 'swiss', name: 'Decaf' } } });
  assert.equal((await updateOrderStatus(noGrind, { status: 'ready', from: 'preparing', shotSeconds: 25 }, orders)).status, 400);
});

test('Ready records the optional shot-quality slider and derives its result', async () => {
  const { orders } = memoryRepositories();
  const create = async (index) => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    await orders.create({
      id, caffeine: 0, status: 'preparing', statusHistory: [],
      beans: { decaf: { id: 'swiss', name: 'Decaf', grindSize: 13 } },
    });
    return id;
  };
  const ready = (id, options) => updateOrderStatus(id, {
    status: 'ready', from: 'preparing', preparedGrindSize: 13, ...options,
  }, orders);
  const fastId = await create(1);
  for (const shotScore of [-6, 6, 1.5, '2', null]) {
    assert.equal((await ready(fastId, { shotScore })).status, 400);
  }
  assert.equal((await ready(fastId, { shotScore: -3 })).status, 200);
  assert.equal((await orders.read(fastId)).grindRecord.shotScore, -3);
  assert.equal((await ready(fastId, { shotScore: 0, shotResult: 'too-fast' })).status, 400);

  const goodId = await create(2);
  const good = await ready(goodId, { shotScore: 0 });
  assert.deepEqual(good.jsonBody.order.shotFeedback, {
    grindSize: 13, result: 'good', shotSeconds: null, shotScore: 0, at: good.jsonBody.order.updatedAt,
  });
  const slowId = await create(3);
  const slow = await ready(slowId, { shotScore: 5 });
  assert.equal(slow.jsonBody.order.shotFeedback.result, 'too-slow');
  assert.equal(slow.jsonBody.order.shotFeedback.shotScore, 5);
  const { recent } = (await getGrindHistory(await create(4), orders)).jsonBody;
  assert.deepEqual(recent.map(({ result, shotScore }) => [result, shotScore]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), [
    ['good', 0], ['too-fast', -3], ['too-slow', 5],
  ]);
});

test('editing a completed shot rating preserves the shot and completion details and updates history', async () => {
  const { orders } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const next = '00000000-0000-4000-8000-000000000002';
  const createdAt = '2020-01-01T10:00:00.000Z';
  const at = '2020-01-01T10:02:00.000Z';
  const updatedAt = '2020-01-01T10:05:00.000Z';
  const beans = { decaf: { id: 'swiss', name: 'Decaf', grindSize: 13 } };
  const grindRecord = { key: JSON.stringify([0, 'swiss']), grindSize: 13, result: 'too-fast', shotSeconds: 26, at };
  const statusHistory = [{ status: 'ready', at }, { status: 'completed', at: updatedAt, by: 'customer' }];
  const completed = { id, caffeine: 0, status: 'picked-up', isCompleted: true, beans, createdAt, updatedAt, statusHistory };
  await orders.create({ ...completed, grindTrial: grindRecord });
  await orders.create({ id: next, caffeine: 0, status: 'preparing', beans, createdAt });
  for (const shotScore of [undefined, null, '-3', 1.5, 6, -6]) {
    assert.equal((await setOrderShotDetails(id, { shotScore }, orders)).status, 400);
  }
  assert.equal((await setOrderShotDetails(next, { grindSize: 12, shotScore: 0 }, orders)).status, 409);

  const edited = await setOrderShotDetails(id, { shotScore: 0 }, orders);
  assert.equal(edited.status, 200);
  const { order } = edited.jsonBody;
  assert.equal(order.canEditShotRating, true);
  assert.equal(order.isCompleted, true);
  assert.deepEqual(order.shotFeedback, { grindSize: 13, result: 'good', shotScore: 0, shotSeconds: 26, at });
  const { _etag, ...saved } = await orders.read(id);
  assert.deepEqual(saved, {
    ...completed, grindTrial: grindRecord, grindRecord: { ...grindRecord, shotScore: 0, result: 'good' },
  });
  const { lastGood, recent } = (await getGrindHistory(next, orders)).jsonBody;
  assert.deepEqual(lastGood, order.shotFeedback);
  assert.deepEqual(recent, [order.shotFeedback]);
});

test('picked-up orders allow shot rating edits before receipt completion', async () => {
  const { orders } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const at = '2020-01-01T10:02:00.000Z';
  const order = {
    id,
    caffeine: 0,
    status: 'picked-up',
    isCompleted: false,
    beans: { decaf: { id: 'swiss', name: 'Decaf', grindSize: 13 } },
    createdAt: at,
    statusHistory: [{ status: 'ready', at }],
    grindRecord: { key: JSON.stringify([0, 'swiss']), grindSize: 13, result: 'too-fast', at },
  };
  await orders.create(order);

  const { jsonBody: { orders: [listed] } } = await listOrders(orders);
  assert.equal(listed.canEditShotRating, true);
  assert.equal(listed.recordedGrindSize, 13);

  const edited = await setOrderShotDetails(id, { shotScore: 0 }, orders);
  assert.equal(edited.status, 200);
  assert.equal(edited.jsonBody.order.isCompleted, false);
  assert.deepEqual(edited.jsonBody.order.shotFeedback, {
    grindSize: 13, result: 'good', shotScore: 0, shotSeconds: null, at,
  });
  assert.equal((await orders.read(id)).status, 'picked-up');
});

test('Ready orders allow shot rating edits without changing their status', async () => {
  const { orders } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const at = '2020-01-01T10:02:00.000Z';
  await orders.create({
    id,
    caffeine: 0,
    status: 'ready',
    isCompleted: false,
    beans: { decaf: { id: 'swiss', name: 'Decaf', grindSize: 13 } },
    createdAt: at,
    statusHistory: [{ status: 'ready', at }],
    grindRecord: { key: JSON.stringify([0, 'swiss']), grindSize: 13, result: 'too-fast', at },
  });

  const { jsonBody: { orders: [listed] } } = await listOrders(orders);
  assert.equal(listed.canEditShotRating, true);
  assert.equal(listed.recordedGrindSize, 13);

  const edited = await setOrderShotDetails(id, { shotScore: 0 }, orders);
  assert.equal(edited.status, 200);
  assert.equal(edited.jsonBody.order.status, 'ready');
  assert.deepEqual(edited.jsonBody.order.shotFeedback, {
    grindSize: 13, result: 'good', shotScore: 0, shotSeconds: null, at,
  });
  assert.equal((await orders.read(id)).status, 'ready');
});

test('completed shot details require a recorded grind, and a concurrent edit wins', async () => {
  const { orders } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const next = '00000000-0000-4000-8000-000000000002';
  const at = '2020-01-01T10:02:00.000Z';
  const completed = {
    caffeine: 0, status: 'picked-up', isCompleted: true, createdAt: at,
    statusHistory: [{ status: 'completed', at, by: 'admin' }],
  };
  const grindRecord = { key: JSON.stringify([0, 'swiss']), grindSize: 13, result: null, at };
  await orders.create({ id, ...completed, grindRecord });
  await orders.create({ id: next, ...completed });
  const { orders: [recorded, missing] } = (await listOrders(orders)).jsonBody;
  assert.equal(recorded.canEditShotRating, true);
  assert.equal(recorded.recordedGrindSize, 13);
  assert.equal(recorded.shotFeedback, null);
  assert.equal(missing.canEditShotRating, false);
  assert.equal(missing.recordedGrindSize, null);
  assert.equal((await setOrderShotDetails(next, { grindSize: 14 }, orders)).status, 400);

  const corrected = await setOrderShotDetails(id, { grindSize: 'Fine' }, orders);
  assert.equal(corrected.status, 200);
  assert.equal(corrected.jsonBody.order.shotFeedback, null);
  assert.deepEqual((await orders.read(id)).grindRecord, { ...grindRecord, grindSize: 'Fine' });

  const otherRating = { ...grindRecord, grindSize: 'Fine', shotScore: 2, result: 'too-slow' };
  const concurrent = await setOrderShotDetails(id, { grindSize: 11, shotScore: -3 }, {
    ...orders,
    async setGrindRecord(orderId, record, etag) {
      await orders.setGrindRecord(orderId, otherRating, etag);
      return orders.setGrindRecord(orderId, record, etag);
    },
  });
  assert.equal(concurrent.status, 409);
  assert.deepEqual((await orders.read(id)).grindRecord, otherRating);
});

test('corrects a completed half-caff grind, profile, and rating together without changing its menu default', async () => {
  const { orders, menu } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const next = '00000000-0000-4000-8000-000000000002';
  const at = '2020-01-01T10:02:00.000Z';
  const pair = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf' };
  const { jsonBody: { activeGrinderId: grinderId } } = await setGrinderProfile({ name: 'Espresso grinder' }, menu, true);
  await setHalfCaffBlend({ ...pair, grinderId, initialGrindSize: 13 }, menu, menu);
  const snapshot = await loadOrderBeans(menu, 1);
  const grindRecord = {
    key: JSON.stringify([1, pair.caffeinatedBeanId, pair.decafBeanId]), grinderId: originalGrinder.id,
    grindSize: 16, result: 'too-fast', shotScore: -3, shotSeconds: 24, at,
  };
  const order = {
    ...snapshot, id, caffeine: 1, status: 'picked-up', isCompleted: true, grindRecord, grinder: originalGrinder,
    createdAt: at, updatedAt: at, statusHistory: [{ status: 'completed', at, by: 'admin' }],
  };
  await orders.create(order);
  await orders.create({ ...snapshot, id: next, caffeine: 1, status: 'received' });

  for (const grindSize of [null, ' ', 'x'.repeat(41), [], Infinity]) {
    assert.equal((await setOrderShotDetails(id, { grindSize, shotScore: 0 }, orders)).status, 400);
  }
  assert.equal((await setOrderShotDetails(id, { grindSize: 0, shotScore: 6 }, orders)).status, 400);
  assert.equal((await setOrderShotDetails(id, { grindSize: 0, shotScore: 0, grinderId: 'missing' }, orders, menu)).status, 400);
  assert.deepEqual(await orders.read(id), order);

  const corrected = await setOrderShotDetails(id, { grindSize: '0', shotScore: 0, grinderId }, orders, menu);
  assert.equal(corrected.status, 200);
  assert.equal(corrected.jsonBody.order.halfCaffGrindSize, 0);
  assert.equal(corrected.jsonBody.order.recordedGrindSize, 0);
  const { _etag, ...saved } = await orders.read(id);
  assert.deepEqual(saved, {
    ...order,
    grinder: { id: grinderId, name: 'Espresso grinder' },
    grindRecord: { ...grindRecord, grinderId, grindSize: 0, result: 'good', shotScore: 0 },
  });
  assert.deepEqual(await orders.listGrindRecords(grindRecord.key, 10, undefined, originalGrinder.id), []);
  const { lastGood, recent, initialGrindSize } = (await getGrindHistory(next, orders, { menu, settings: menu })).jsonBody;
  assert.deepEqual(lastGood, { grindSize: 0, result: 'good', shotScore: 0, shotSeconds: 24, at });
  assert.deepEqual(recent, [lastGood]);
  assert.equal(initialGrindSize, 13);
});

test('a reopened order preserves feedback for an unchanged grind and clears it when the grind is edited', async () => {
  const { orders } = memoryRepositories();
  const id = '00000000-0000-4000-8000-000000000001';
  const next = '00000000-0000-4000-8000-000000000002';
  const beans = { decaf: { id: 'swiss', name: 'Decaf', grindSize: 12 } };
  const priorShot = { grindSize: 12, result: 'good', shotScore: 0, shotSeconds: 27, at: '2020-01-01T10:00:00.000Z' };
  await orders.create({
    id, caffeine: 0, status: 'preparing', statusHistory: [], beans,
    grindTrial: { key: JSON.stringify([0, 'swiss']), ...priorShot },
  });
  await orders.create({ id: next, caffeine: 0, status: 'received', beans });

  const ready = (options = {}) => updateOrderStatus(id, { status: 'ready', from: 'preparing', ...options }, orders);
  assert.deepEqual((await getGrindHistory(next, orders)).jsonBody.lastGood, priorShot);
  assert.deepEqual((await ready()).jsonBody.order.shotFeedback, priorShot);
  assert.equal((await orders.read(id)).grindRecord.grindSize, 12);
  assert.deepEqual((await getGrindHistory(next, orders)).jsonBody.lastGood, priorShot);

  assert.deepEqual((await setOrderGrindSize(id, { grindSize: 12 }, orders)).jsonBody.order.shotFeedback, priorShot);
  assert.equal((await updateOrderStatus(id, { status: 'preparing', from: 'ready' }, orders)).status, 200);
  assert.deepEqual((await setOrderGrindSize(id, { grindSize: 12 }, orders)).jsonBody.order.shotFeedback, priorShot);
  const edited = await setOrderGrindSize(id, { grindSize: 13 }, orders);
  assert.equal(edited.jsonBody.order.shotFeedback, null);
  assert.equal(edited.jsonBody.order.beans[0].grindSize, 13);
  assert.deepEqual((await getGrindHistory(next, orders)).jsonBody.recent, []);

  const readyAgain = await ready();
  assert.equal(readyAgain.status, 200);
  const { recent, lastGood } = (await getGrindHistory(next, orders)).jsonBody;
  assert.deepEqual(recent, [{ grindSize: 13, result: null, shotSeconds: null, at: readyAgain.jsonBody.order.updatedAt }]);
  assert.equal(lastGood, null);
});

test('customers cancel their own order before pickup, then can order again', async () => {
  const { menu, orders } = memoryRepositories();
  const allowed = (value) => findCustomer(value, menu);
  const place = (requestId) => createOrder(
    { requestId, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null },
    orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), async () => 'K-001', { locks: menu, settings: menu },
  );
  const first = '00000000-0000-4000-8000-000000000001';
  assert.equal((await place(first)).status, 201);
  await updateOrderStatus(first, { status: 'ready' }, orders);

  const cancel = (body) => cancelOwnOrder(body, orders, allowed, new Date('2026-12-13T18:00:00.000Z'));
  assert.equal((await cancel({ phone: 'nope', number: 'K-001' })).status, 400);
  assert.equal((await cancel({ phone: samplePhone, number: first })).status, 400);
  assert.equal((await cancel({ phone: '+12025550124', number: 'K-001' })).status, 403);
  assert.equal((await cancel({ phone: samplePhone, number: 'K-002' })).status, 409);
  assert.equal((await orders.read(first)).status, 'ready');

  assert.deepEqual((await cancel({ phone: samplePhone, number: 'K-001' })).jsonBody, { cancelled: true, number: 'K-001' });
  const cancelled = await orders.read(first);
  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual(cancelled.statusHistory.map((entry) => entry.status), ['received', 'ready', 'cancelled']);
  assert.equal(cancelled.statusHistory.at(-1).by, 'customer');
  assert.equal((await cancel({ phone: samplePhone, number: 'K-001' })).status, 409);

  // A stale admin change can't revive it; an explicit reopen still can.
  assert.equal((await updateOrderStatus(first, { status: 'picked-up', from: 'ready' }, orders)).status, 409);
  assert.equal((await updateOrderStatus(first, { status: 'picked-up' }, orders)).status, 409);
  assert.equal((await orders.read(first)).status, 'cancelled');

  // The order lock frees up, so the customer can order again.
  const second = '00000000-0000-4000-8000-000000000002';
  assert.equal((await place(second)).status, 201);
});

test('an order picked up before the cancellation lands stays picked up', async () => {
  const { menu, orders } = memoryRepositories();
  const allowed = (value) => findCustomer(value, menu);
  const id = '00000000-0000-4000-8000-000000000003';
  await createOrder({ requestId: id, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null },
    orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), undefined, { locks: menu, settings: menu });
  // The pickup happens between finding the order and the conditional write.
  const racing = {
    ...orders,
    listActiveForPhone: async (phone) => {
      const found = await orders.listActiveForPhone(phone);
      await updateOrderStatus(id, { status: 'picked-up' }, orders);
      return found;
    },
  };
  assert.equal((await cancelOwnOrder({ phone: samplePhone, number: null }, racing, allowed)).status, 409);
  assert.equal((await orders.read(id)).status, 'picked-up');
});

test('customers can view, edit, and complete their picked-up order receipt', async () => {
  const { menu, orders } = memoryRepositories();
  const allowed = (value) => findCustomer(value, menu);
  const id = '00000000-0000-4000-8000-000000000004';
  const body = { requestId: id, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null };
  const place = () => createOrder(
    body, orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), async () => 'K-004', { locks: menu, settings: menu },
  );
  assert.equal((await place()).status, 201);
  const { orders: [received] } = (await listOrders(orders)).jsonBody;
  assert.equal(received.initialGrindSize, 12);
  assert.equal(received.beans[0].grindSize, null);
  const chosen = await setOrderGrindSize(id, { grindSize: 14 }, orders);
  assert.equal(chosen.status, 200);
  assert.equal(chosen.jsonBody.order.initialGrindSize, 12);
  const draft = await orders.read(id);
  assert.equal(draft.grindRecord.grindSize, 14);
  assert.equal(draft.beans.caffeinated.grindSize, undefined);
  await updateOrderStatus(id, { status: 'preparing' }, orders);
  const ready = await updateOrderStatus(id, { status: 'ready', from: 'preparing', shotResult: 'too-fast', preparedGrindSize: 14 }, orders);
  assert.deepEqual(ready.jsonBody.order.shotFeedback, { grindSize: 14, result: 'too-fast', shotSeconds: null, at: ready.jsonBody.order.updatedAt });
  const activeQueue = await listActiveOrders({ phone: samplePhone }, orders, allowed);
  for (const response of [activeQueue, await place()]) {
    assert.doesNotMatch(JSON.stringify(response.jsonBody), /grindSize|shotFeedback|grindRecord|grindTrial|too-fast/i);
  }
  assert.equal((await menu.read('local-test-bean')).grindSize, 12);
  await updateOrderStatus(id, { status: 'picked-up' }, orders);

  const queue = await listActiveOrders({ phone: samplePhone }, orders, allowed);
  assert.deepEqual(queue.jsonBody.orders, []);
  assert.equal(queue.jsonBody.customerOrder.status, 'picked-up');
  assert.equal(queue.jsonBody.customerOrder.number, 'K-004');
  assert.deepEqual(queue.jsonBody.customerOrder.beans, ['Local Test Roast']);
  assert.deepEqual(queue.jsonBody.customerOrder.statusHistory.map(({ status }) => status), [
    'received', 'preparing', 'ready', 'picked-up',
  ]);
  for (const privateValue of [id, samplePhone, 'Test Customer', 'initialGrindSize', 'grindSize', 'grinder', 'shotFeedback', 'shotScore', 'grindRecord', 'grindTrial', 'too-fast']) {
    assert.equal(JSON.stringify(queue).includes(privateValue), false);
  }

  const note = await updateOwnCustomerNote(
    { phone: samplePhone, number: 'K-004', customerNote: 'A perfect morning coffee.' }, orders, allowed,
  );
  assert.equal(note.jsonBody.order.customerNote, 'A perfect morning coffee.');
  assert.equal((await updateOwnCustomerNote(
    { phone: '+12025550124', number: 'K-004', customerNote: 'Not this order.' }, orders, allowed,
  )).status, 403);
  assert.equal((await completeOwnOrder(
    { phone: samplePhone, number: 'K-003' }, orders, allowed,
  )).status, 409);

  assert.equal((await completeOwnOrder({ phone: samplePhone, number: 'K-004' }, orders, allowed)).status, 200);
  const completed = await orders.read(id);
  assert.equal(completed.isCompleted, true);
  assert.equal(completed.status, 'picked-up');
  assert.equal(completed.statusHistory.at(-1).status, 'completed');
  const adminReceipt = (await listOrders(orders)).jsonBody.orders[0];
  assert.equal(adminReceipt.isCompleted, true);
  assert.equal(adminReceipt.customerNote, 'A perfect morning coffee.');
  assert.deepEqual((await listActiveOrders({ phone: samplePhone }, orders, allowed)).jsonBody, {
    orders: [], customerOrder: null,
  });

  const nextId = '00000000-0000-4000-8000-000000000005';
  assert.equal((await createOrder(
    { ...body, requestId: nextId }, orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), undefined, { locks: menu, settings: menu },
  )).status, 201);
});

test('admin completion frees the customer to reorder and wins a race with customer completion only once', async () => {
  const { menu, orders } = memoryRepositories();
  const allowed = (value) => findCustomer(value, menu);
  const id = '00000000-0000-4000-8000-000000000006';
  const nextId = '00000000-0000-4000-8000-000000000007';
  const place = (requestId) => createOrder(
    { requestId, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null },
    orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), async () => 'K-006', { locks: menu, settings: menu },
  );
  assert.equal((await place(id)).status, 201);
  await updateOrderStatus(id, { status: 'picked-up' }, orders);
  assert.equal((await place(nextId)).status, 409);

  const now = new Date('2026-12-13T20:00:00Z');
  const racing = {
    ...orders,
    async completeOrder(...args) {
      assert.equal((await completeOrder(id, orders, now)).status, 200);
      return orders.completeOrder(...args);
    },
  };
  const receipt = { phone: samplePhone, number: 'K-006' };
  assert.equal((await completeOwnOrder(receipt, racing, allowed)).status, 409);
  const completed = await orders.read(id);
  assert.equal(completed.isCompleted, true);
  assert.equal(completed.status, 'picked-up');
  assert.deepEqual(completed.statusHistory.filter(({ status }) => status === 'completed'), [
    { status: 'completed', at: now.toISOString(), by: 'admin' },
  ]);
  assert.equal((await completeOrder(id, orders)).status, 409);
  assert.equal((await updateOwnCustomerNote(
    { ...receipt, customerNote: 'A stale edit' }, orders, allowed,
  )).status, 409);
  assert.deepEqual((await listActiveOrders({ phone: samplePhone }, orders, allowed)).jsonBody, {
    orders: [], customerOrder: null,
  });
  assert.equal((await place(nextId)).status, 201);
});

test('an admin cancellation with a reason tells the customer, who can then order again', async () => {
  const { menu, orders } = memoryRepositories();
  const allowed = (value) => findCustomer(value, menu);
  const id = '00000000-0000-4000-8000-000000000096';
  const place = (requestId = id) => createOrder(
    { requestId, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null },
    orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), undefined, { locks: menu, settings: menu },
  );
  assert.equal((await place()).status, 201);
  const notice = async () => (await listActiveOrders({ phone: samplePhone }, orders, allowed)).jsonBody.cancelledOrder;
  const dismiss = (number) => dismissOwnCancellation({ phone: samplePhone, number }, orders, allowed);

  for (const body of [
    { status: 'ready', reason: 'Out of milk' },
    { status: 'cancelled', reason: 42 },
    { status: 'cancelled', reason: 'x'.repeat(201) },
  ]) {
    assert.equal((await updateOrderStatus(id, body, orders)).status, 400);
  }
  const notified = [];
  const cancelled = await updateOrderStatus(
    id, { status: 'cancelled', from: 'received', reason: '  Out of oat milk  ' }, orders, async (order) => notified.push(order),
  );
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.jsonBody.order.cancelReason, 'Out of oat milk');
  assert.equal(notified.length, 1);
  assert.deepEqual((await orders.read(id)).statusHistory.at(-1), {
    status: 'cancelled', at: cancelled.jsonBody.order.updatedAt, by: 'admin', reason: 'Out of oat milk',
  });

  const queue = (await listActiveOrders({ phone: samplePhone }, orders, allowed)).jsonBody;
  const { number } = cancelled.jsonBody.order;
  assert.equal(queue.customerOrder, null);
  assert.deepEqual(queue.cancelledOrder, {
    number, coffee: 'latte', caffeine: 2, creamer: null,
    cancelledAt: cancelled.jsonBody.order.updatedAt, reason: 'Out of oat milk',
  });
  assert.equal(JSON.stringify(queue).includes(samplePhone), false);

  // The notice stays until the customer dismisses it; the dismissal is saved on the order.
  assert.equal((await dismiss('bad')).status, 400);
  assert.equal((await dismissOwnCancellation({ phone: '+12025550124', number }, orders, allowed)).status, 403);
  assert.equal((await dismiss('K-999')).status, 200);
  assert.ok(await notice());
  assert.equal((await dismiss(number)).status, 200);
  assert.equal(await notice(), undefined);
  assert.equal((await dismiss(number)).status, 200);

  // Reopening, or a cancellation by the customer, doesn't show the notice; a new admin cancellation does.
  assert.equal((await updateOrderStatus(id, { status: 'received', from: 'cancelled' }, orders)).status, 200);
  assert.equal(await notice(), undefined);
  assert.equal((await cancelOwnOrder({ phone: samplePhone, number }, orders, allowed)).status, 200);
  assert.equal(await notice(), undefined);
  assert.equal((await updateOrderStatus(id, { status: 'received', from: 'cancelled' }, orders)).status, 200);
  await updateOrderStatus(id, { status: 'cancelled', from: 'received' }, orders);
  assert.equal((await notice()).reason, null);

  // A newer order replaces the notice.
  assert.equal((await place('00000000-0000-4000-8000-000000000097')).status, 201);
  assert.equal(await notice(), undefined);
});
