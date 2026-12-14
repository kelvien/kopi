import test from 'node:test';
import assert from 'node:assert/strict';
import {
  completeOrder, listOrders, maxNoteLength, prepDurationMs, setHalfCaffGrindSize, setOrderGrindSize, setOrderNote, updateOrderStatus,
} from '../src/admin.js';
import { publicOrder } from '../src/orders.js';
import { memoryRepositories } from './memory-repositories.js';

const id = '01234567-89ab-4cde-8f01-23456789abcd';
const order = {
  id,
  coffee: 'latte',
  caffeine: 2,
  creamer: null,
  customer: { name: 'Customer', phone: '+12345678900' },
  status: 'received',
  createdAt: '2026-12-11T00:00:00.000Z',
  _etag: 'internal',
};

function memoryRepository() {
  const documents = new Map([[id, { ...order }]]);
  return {
    documents,
    async listRecent() { return [...documents.values()]; },
    async updateStatus(orderId, status, updatedAt, from) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      if (from === undefined ? existing.status === 'cancelled' : existing.status !== from) {
        throw Object.assign(new Error('Precondition failed.'), { code: 412 });
      }
      Object.assign(existing, { status, updatedAt });
      existing.statusHistory = [...(existing.statusHistory ?? []), { status, at: updatedAt }];
      return existing;
    },
    async read(orderId) { return documents.get(orderId); },
    async setGrindSize(orderId, path, size, experimentalPath, experimental) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      const set = (targetPath, value) => {
        const keys = targetPath.slice(1).split('/');
        const parent = keys.slice(0, -1).reduce((current, key) => current[key], existing);
        parent[keys.at(-1)] = value;
      };
      set(path, size);
      if (experimental !== undefined) set(experimentalPath, experimental);
      return existing;
    },
    async setHalfCaffBlend(orderId, blend) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      existing.halfCaffBlend = blend;
      return existing;
    },
    async setNote(orderId, note) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      existing.note = note;
      return existing;
    },
  };
}

test('lists orders with customer details but without database metadata', async () => {
  const result = await listOrders(memoryRepository());
  assert.equal(result.jsonBody.orders[0].name, 'Customer');
  assert.equal(result.jsonBody.orders[0].phone, '+12345678900');
  assert.equal(result.jsonBody.orders[0]._etag, undefined);
});

test('updates to an allowed status and rejects invalid requests', async () => {
  const repository = memoryRepository();
  const updated = await updateOrderStatus(id.toUpperCase(), { status: 'ready' }, repository);
  assert.equal(updated.status, 200);
  assert.equal(updated.jsonBody.order.status, 'ready');
  assert.ok(updated.jsonBody.order.updatedAt);
  assert.equal((await updateOrderStatus(id, { status: 'done' }, repository)).status, 400);
  assert.equal((await updateOrderStatus('bad', { status: 'ready' }, repository)).status, 404);
  assert.equal((await updateOrderStatus(id.replace('0123', '9999'), { status: 'ready' }, repository)).status, 404);
  assert.equal(repository.documents.get(id).status, 'ready');
});

test('a stale status change cannot revive a cancelled order, but an explicit reopen can', async () => {
  const repository = memoryRepository();
  repository.documents.get(id).status = 'cancelled';
  for (const body of [{ status: 'ready' }, { status: 'ready', from: 'preparing' }, { status: 'received', from: 'ready' }]) {
    assert.equal((await updateOrderStatus(id, body, repository)).status, 409);
  }
  assert.equal(repository.documents.get(id).status, 'cancelled');
  assert.equal((await updateOrderStatus(id, { status: 'ready', from: 'bogus' }, repository)).status, 400);

  const reopened = await updateOrderStatus(id, { status: 'received', from: 'cancelled' }, repository);
  assert.equal(reopened.status, 200);
  assert.equal(reopened.jsonBody.order.status, 'received');
  assert.equal((await updateOrderStatus(id, { status: 'preparing', from: 'received' }, repository)).status, 200);
});

test('admins complete picked-up receipts, including legacy orders, without changing status or notes', async () => {
  for (const completion of [{ isCompleted: false }, {}]) {
    const { orders } = memoryRepositories();
    const pickedUp = {
      ...order,
      ...completion,
      status: 'picked-up',
      statusHistory: [{ status: 'picked-up', at: order.createdAt }],
      note: 'Admin note',
      customerNote: 'Customer note',
    };
    await orders.create(pickedUp);
    assert.equal((await listOrders(orders)).jsonBody.orders[0].isCompleted, false);

    const now = new Date('2026-12-13T20:00:00Z');
    const result = await completeOrder(id.toUpperCase(), orders, now);
    assert.equal(result.status, 200);
    assert.equal(result.jsonBody.order.isCompleted, true);
    assert.equal(result.jsonBody.order.status, 'picked-up');
    assert.equal(result.jsonBody.order.customerNote, 'Customer note');
    assert.equal(result.jsonBody.order.note, 'Admin note');
    assert.deepEqual(await orders.read(id), {
      ...pickedUp,
      isCompleted: true,
      updatedAt: now.toISOString(),
      statusHistory: [...pickedUp.statusHistory, { status: 'completed', at: now.toISOString(), by: 'admin' }],
    });
    assert.equal((await listOrders(orders)).jsonBody.orders[0].isCompleted, true);
  }
});

test('admin completion rejects unfinished, cancelled, missing, and already completed orders', async () => {
  for (const state of [
    { status: 'received' }, { status: 'preparing' }, { status: 'ready' },
    { status: 'cancelled' }, { status: 'picked-up', isCompleted: true },
  ]) {
    const { orders } = memoryRepositories();
    const existing = { ...order, ...state };
    await orders.create(existing);
    assert.equal((await completeOrder(id, orders)).status, 409);
    assert.deepEqual(await orders.read(id), existing);
  }
  const { orders } = memoryRepositories();
  for (const missing of ['bad', null, id]) {
    assert.equal((await completeOrder(missing, orders)).status, 404);
  }
  await assert.rejects(completeOrder(id, {
    completeOrder: async () => { throw new Error('Database unavailable'); },
  }), /Database unavailable/);
});

test('offers every saved status change for notification, and a failed notification still saves the status', async () => {
  const repository = memoryRepository();
  const notified = [];
  const notify = async (updated) => { notified.push(updated.status); };
  await updateOrderStatus(id, { status: 'preparing' }, repository, notify);
  await updateOrderStatus(id, { status: 'ready' }, repository, notify);
  await updateOrderStatus(id, { status: 'picked-up' }, repository, notify);
  assert.deepEqual(notified, ['preparing', 'ready', 'picked-up']);

  const failing = async () => { throw new Error('push failed'); };
  const result = await updateOrderStatus(id, { status: 'ready' }, repository, failing);
  assert.equal(result.status, 200);
  assert.equal(repository.documents.get(id).status, 'ready');
});

test('prep time uses the latest preparing before the latest ready', () => {
  const at = (minute) => `2026-12-11T10:${String(minute).padStart(2, '0')}:00.000Z`;
  const statusHistory = [
    { status: 'received', at: at(0) },
    { status: 'preparing', at: at(1) },
    { status: 'received', at: at(2) },
    { status: 'preparing', at: at(3) },
    { status: 'ready', at: at(7) },
    { status: 'picked-up', at: at(9) },
  ];
  assert.equal(prepDurationMs({ status: 'picked-up', statusHistory }), 4 * 60000);
  assert.equal(prepDurationMs({ status: 'preparing', statusHistory }), null);
  assert.equal(prepDurationMs({ status: 'ready', statusHistory: statusHistory.slice(0, 2).concat([{ status: 'ready', at: at(5) }]) }), 4 * 60000);
  assert.equal(prepDurationMs({ status: 'ready', statusHistory: [{ status: 'ready', at: at(1) }] }), null);
  assert.equal(prepDurationMs({ status: 'ready' }), null);
});

test('status updates are recorded with their time', async () => {
  const repository = memoryRepository();
  await updateOrderStatus(id, { status: 'preparing' }, repository);
  await updateOrderStatus(id, { status: 'ready' }, repository);
  const history = repository.documents.get(id).statusHistory;
  assert.deepEqual(history.map((entry) => entry.status), ['preparing', 'ready']);
  assert.ok(history.every((entry) => !Number.isNaN(Date.parse(entry.at))));
});

test('lists orders first in, first out', async () => {
  const newer = { ...order, id: '11111111-1111-4111-8111-111111111111', createdAt: '2026-12-11T00:05:00.000Z' };
  const result = await listOrders({ listRecent: async () => [newer, order] });
  assert.deepEqual(result.jsonBody.orders.map((entry) => entry.id), [order.id, newer.id]);
});

test('lists the beans each order used, including orders saved before bean types', async () => {
  const beans = {
    caffeinated: { id: 'peru', name: 'Peru', url: null },
    decaf: { id: 'swiss', name: 'Swiss Decaf', url: null },
  };
  const halfCaffBlend = { id: 'half-caff--peru--swiss', caffeinatedBeanId: 'peru', decafBeanId: 'swiss', grindSize: 9 };
  const earlier = { decaf: { id: 'swiss', name: 'Swiss Decaf', url: null, grindSize: 16 } };
  const legacy = { name: 'Peru', fullCaffGrindSize: 12, halfCaffGrindSize: 14, decafGrindSize: 16 };
  const result = await listOrders({ listRecent: async () => [
    { ...order, caffeine: 1, beans, halfCaffBlend },
    { ...order, id: '11111111-1111-4111-8111-111111111111', caffeine: 1, bean: { ...legacy, decafBean: { id: 'd', name: 'Decaf' } } },
    { ...order, id: '22222222-2222-4222-8222-222222222222' },
    { ...order, id: '33333333-3333-4333-8333-333333333333', caffeine: 0, beans: earlier },
  ] });
  assert.deepEqual(result.jsonBody.orders.map((entry) => entry.beans), [
    [
      { type: 'caffeinated', id: 'peru', name: 'Peru', experimental: false, grindSize: null },
      { type: 'decaf', id: 'swiss', name: 'Swiss Decaf', experimental: false, grindSize: null },
    ],
    [
      { type: 'caffeinated', id: null, name: 'Peru', experimental: false, grindSize: 14 },
      { type: 'decaf', id: 'd', name: 'Decaf', experimental: false, grindSize: null },
    ],
    [],
    [{ type: 'decaf', id: 'swiss', name: 'Swiss Decaf', experimental: false, grindSize: 16 }],
  ]);
  assert.deepEqual(result.jsonBody.orders.map((entry) => entry.halfCaffGrindSize), [9, 14, null, null]);
});

test('admins can add, change, and clear an order note that customers never see', async () => {
  const repository = memoryRepository();
  const saved = await setOrderNote(id, { note: '  Extra hot  ' }, repository);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.order.note, 'Extra hot');
  assert.equal((await listOrders(repository)).jsonBody.orders[0].note, 'Extra hot');
  assert.equal('note' in publicOrder(repository.documents.get(id)), false);

  assert.equal((await setOrderNote(id, { note: '   ' }, repository)).jsonBody.order.note, null);
  assert.equal(repository.documents.get(id).note, null);
  assert.equal((await setOrderNote(id, { note: null }, repository)).status, 200);

  assert.equal((await setOrderNote(id, { note: 'x'.repeat(maxNoteLength + 1) }, repository)).status, 400);
  assert.equal((await setOrderNote(id, { note: 5 }, repository)).status, 400);
  assert.equal((await setOrderNote(id, {}, repository)).status, 400);
  assert.equal((await setOrderNote('bad', { note: 'x' }, repository)).status, 404);
  assert.equal((await setOrderNote(id.replace('0123', '9999'), { note: 'x' }, repository)).status, 404);
});

test('admins set one half-caff grind size on half-caff orders only', async () => {
  const repository = memoryRepository();
  Object.assign(repository.documents.get(id), {
    caffeine: 1,
    status: 'picked-up',
    isCompleted: true,
    beans: { caffeinated: { id: 'peru', name: 'Peru' }, decaf: { id: 'swiss', name: 'Swiss' } },
  });
  repository.documents.get(id).halfCaffBlend = { id: 'half-caff--peru--swiss', caffeinatedBeanId: 'peru', decafBeanId: 'swiss', grindSize: 13 };
  const saved = await setHalfCaffGrindSize(id, { halfCaffGrindSize: ' 9 ' }, repository);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.order.halfCaffGrindSize, 9);
  assert.equal(saved.jsonBody.order.halfCaffExperimental, false);
  assert.equal(saved.jsonBody.order.status, 'picked-up');
  // Only this order's snapshot changes; the rest of the blend snapshot is kept.
  assert.deepEqual(repository.documents.get(id).halfCaffBlend, {
    id: 'half-caff--peru--swiss', caffeinatedBeanId: 'peru', decafBeanId: 'swiss', grindSize: 9,
  });
  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 'fine' }, repository)).jsonBody.order.halfCaffGrindSize, 'fine');
  const experimental = await setHalfCaffGrindSize(id, { halfCaffGrindSize: '', experimental: true }, repository);
  assert.equal(experimental.jsonBody.order.halfCaffGrindSize, null);
  assert.equal(experimental.jsonBody.order.halfCaffExperimental, true);

  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 'x'.repeat(41) }, repository)).status, 400);
  assert.equal((await setHalfCaffGrindSize(id, {}, repository)).status, 400);
  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 9, experimental: 'yes' }, repository)).status, 400);
  assert.equal((await setHalfCaffGrindSize('bad', { halfCaffGrindSize: 9 }, repository)).status, 404);
  assert.equal((await setHalfCaffGrindSize(id.replace('0123', '9999'), { halfCaffGrindSize: 9 }, repository)).status, 404);
  repository.documents.get(id).caffeine = 2;
  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 9 }, repository)).status, 400);
});

test('admins change and clear decaf and full-caff order snapshots without changing menu beans or status', async () => {
  for (const [caffeine, type] of [[0, 'decaf'], [2, 'caffeinated']]) {
    const repository = memoryRepository();
    const menuBean = { id: 'bean', name: 'Coffee', url: 'https://example.com', grindSize: 12 };
    const existing = repository.documents.get(id);
    const recordedShot = { grindSize: 12, result: 'good', at: order.createdAt };
    Object.assign(existing, {
      caffeine,
      beans: { [type]: { ...menuBean } },
      grindTrial: { ...recordedShot, experimental: true },
      status: 'picked-up',
      isCompleted: true,
      statusHistory: [{ status: 'received', at: order.createdAt }],
    });
    const original = structuredClone(existing);

    const saved = await setOrderGrindSize(id.toUpperCase(), { grindSize: ' 9.5 ' }, repository);
    assert.equal(saved.status, 200);
    assert.equal(saved.jsonBody.order.beans[0].grindSize, 9.5);
    assert.deepEqual(saved.jsonBody.order.shotFeedback, recordedShot);
    const marked = await setOrderGrindSize(id, { grindSize: 9.5, experimental: true }, repository);
    assert.equal(marked.jsonBody.order.beans[0].experimental, true);
    assert.equal(marked.jsonBody.order.status, 'picked-up');
    assert.equal((await setOrderGrindSize(id, { grindSize: 9.5, experimental: false }, repository)).jsonBody.order.beans[0].experimental, false);
    assert.deepEqual(existing, { ...original, beans: { [type]: { ...menuBean, grindSize: 9.5, experimental: false } } });
    assert.equal(menuBean.grindSize, 12);
    assert.equal((await setOrderGrindSize(id, { grindSize: ' fine ' }, repository)).jsonBody.order.beans[0].grindSize, 'fine');
    assert.equal((await setOrderGrindSize(id, { grindSize: '' }, repository)).jsonBody.order.beans[0].grindSize, null);
    assert.equal((await setOrderGrindSize(id, { grindSize: null }, repository)).jsonBody.order.beans[0].grindSize, null);
  }
});

test('single-bean grind edits support legacy snapshots and clearing older named grind sizes', async () => {
  for (const [caffeine, key] of [[0, 'decafGrindSize'], [2, 'fullCaffGrindSize']]) {
    const repository = memoryRepository();
    const existing = repository.documents.get(id);
    Object.assign(existing, { caffeine, bean: { id: 'legacy', name: 'Legacy', [key]: 16 } });
    assert.equal((await setOrderGrindSize(id, { grindSize: 14 }, repository)).jsonBody.order.beans[0].grindSize, 14);
    assert.equal(existing.bean[key], 14);
    assert.equal((await setOrderGrindSize(id, { grindSize: null }, repository)).jsonBody.order.beans[0].grindSize, null);

    const type = caffeine === 0 ? 'decaf' : 'caffeinated';
    existing.beans = { [type]: { id: 'earlier', name: 'Earlier', [key]: 16 } };
    assert.equal((await setOrderGrindSize(id, { grindSize: 11 }, repository)).jsonBody.order.beans[0].grindSize, 11);
    assert.equal((await setOrderGrindSize(id, { grindSize: null }, repository)).jsonBody.order.beans[0].grindSize, null);
  }
});

test('single-bean grind edits reject invalid sizes, missing snapshots, and half-caff orders', async () => {
  const repository = memoryRepository();
  for (const value of [undefined, true, {}, [], 'x'.repeat(41), '   ', Infinity]) {
    assert.equal((await setOrderGrindSize(id, { grindSize: value }, repository)).status, 400);
  }
  assert.equal((await setOrderGrindSize(id, null, repository)).status, 400);
  assert.equal((await setOrderGrindSize('bad', { grindSize: 9 }, repository)).status, 404);
  assert.equal((await setOrderGrindSize(id.replace('0123', '9999'), { grindSize: 9 }, repository)).status, 404);
  assert.equal((await setOrderGrindSize(id, { grindSize: 9 }, repository)).status, 400);
  assert.equal((await setOrderGrindSize(id, { grindSize: 9, experimental: 'yes' }, repository)).status, 400);
  const existing = repository.documents.get(id);
  Object.assign(existing, {
    caffeine: 1,
    beans: { caffeinated: { id: 'peru', name: 'Peru' }, decaf: { id: 'swiss', name: 'Swiss' } },
    halfCaffBlend: { grindSize: 13 },
  });
  const original = structuredClone(existing);
  assert.equal((await setOrderGrindSize(id, { grindSize: 9 }, repository)).status, 400);
  assert.deepEqual(existing, original);
});
