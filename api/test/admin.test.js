import test from 'node:test';
import assert from 'node:assert/strict';
import {
  completeOrder, getGrindHistory, listOrders, maxNoteLength, prepDurationMs, setHalfCaffGrindSize, setOrderGrindSize, setOrderNote,
  updateOrderDetails, updateOrderStatus,
} from '../src/admin.js';
import { originalGrinder, readGrinders, setGrinderProfile } from '../src/grinders.js';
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
      if ((from === undefined ? existing.status === 'cancelled' : existing.status !== from)
        || existing.isCompleted === true) {
        throw Object.assign(new Error('Precondition failed.'), { code: 412 });
      }
      Object.assign(existing, { status, updatedAt });
      existing.statusHistory = [...(existing.statusHistory ?? []), { status, at: updatedAt }];
      return existing;
    },
    async read(orderId) { return documents.get(orderId); },
    async setGrindRecord(orderId, grindRecord, _etag, grinder) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      Object.assign(existing, { grindRecord, ...(grinder && { grinder }) });
      return existing;
    },
    async setNote(orderId, note) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      existing.note = note;
      return existing;
    },
    async updateOrderDetails(orderId, details, from, etag) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      if (existing.status !== from || existing.isCompleted === true || existing._etag !== etag) {
        throw Object.assign(new Error('Precondition failed.'), { code: 412 });
      }
      Object.assign(existing, details);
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

test('changing a preparing order saves the drink details before notifying the customer', async () => {
  const repository = memoryRepository();
  const existing = repository.documents.get(id);
  Object.assign(existing, {
    status: 'preparing',
    beans: { caffeinated: { id: 'old-bean', name: 'Old roast' } },
    grindRecord: { key: '[2,"old-bean"]', grindSize: 12, at: '2026-12-11T00:01:00.000Z' },
  });
  const selection = { beans: { caffeinated: { id: 'new-bean', name: 'New roast', initialGrindSize: 15 } } };
  const notified = [];
  const saved = await updateOrderDetails(id.toUpperCase(), {
    from: 'preparing',
    coffee: 'cortado',
    caffeine: 2,
    beanIds: { caffeinated: 'new-bean' },
    creamer: { flavor: 'vanilla', amount: 75 },
  }, repository, async (caffeine, beanIds) => {
    assert.equal(caffeine, 2);
    assert.deepEqual(beanIds, { caffeinated: 'new-bean' });
    return selection;
  }, async (flavor) => ({ flavor, name: 'Vanilla', manufacturer: 'House' }), {
    now: new Date('2026-12-13T20:00:00Z'),
    async notifyCustomer(updated) {
      assert.equal((await repository.read(id)).coffee, 'cortado');
      notified.push(updated.id);
    },
  });

  assert.equal(saved.status, 200);
  assert.deepEqual(notified, [id]);
  assert.equal(saved.jsonBody.order.status, 'preparing');
  assert.equal(saved.jsonBody.order.coffee, 'cortado');
  assert.equal(saved.jsonBody.order.creamer.name, 'Vanilla');
  assert.equal(saved.jsonBody.order.creamer.amount, 75);
  assert.equal(existing.updatedAt, '2026-12-13T20:00:00.000Z');
  assert.equal(existing.grindRecord, null);
  assert.deepEqual(existing.beans, selection.beans);
});

test('a bean-only edit alerts the customer, but saving the same drink again does not', async () => {
  const repository = memoryRepository();
  repository.documents.get(id).beans = { caffeinated: { id: 'old-bean', name: 'House roast' } };
  const body = { from: 'received', coffee: 'latte', caffeine: 2, beanIds: { caffeinated: 'new-bean' }, creamer: null };
  const loadBeans = async () => ({ beans: { caffeinated: { id: 'new-bean', name: 'House roast' } } });
  const notified = [];
  const save = () => updateOrderDetails(id, body, repository, loadBeans, async () => null, {
    notifyCustomer: async (updated) => { notified.push(updated.beans.caffeinated.id); },
  });

  assert.equal((await save()).status, 200);
  assert.equal((await save()).status, 200);
  assert.deepEqual(notified, ['new-bean']);
});

test('admins can change ready and uncompleted picked-up orders without moving them back in the queue', async () => {
  for (const status of ['ready', 'picked-up']) {
    const repository = memoryRepository();
    const existing = repository.documents.get(id);
    const statusHistory = [{ status, at: order.createdAt }];
    const beans = { caffeinated: { id: 'house', name: 'House roast' } };
    const grindRecord = { key: '[2,"house"]', grindSize: 12, at: order.createdAt };
    Object.assign(existing, { status, statusHistory, beans, grindRecord });
    const notified = [];
    const saved = await updateOrderDetails(
      id, { from: status, coffee: 'cortado', caffeine: 2, beanIds: { caffeinated: 'house' }, creamer: null },
      repository, async () => ({ beans }), async () => null,
      { notifyCustomer: async (updated) => { notified.push(updated.status); } },
    );

    assert.equal(saved.status, 200);
    assert.equal(saved.jsonBody.order.coffee, 'cortado');
    assert.equal(saved.jsonBody.order.status, status);
    assert.equal(saved.jsonBody.order.isCompleted, false);
    assert.deepEqual(existing.statusHistory, statusHistory);
    assert.deepEqual(existing.grindRecord, grindRecord);
    assert.deepEqual(notified, [status]);
  }
});

test('admin drink edits reject cancelled or completed orders and invalid selections', async () => {
  const body = {
    from: 'received',
    coffee: 'latte',
    caffeine: 2,
    beanIds: { caffeinated: 'bean' },
    creamer: null,
  };
  for (const state of [{ status: 'cancelled' }, { status: 'picked-up', isCompleted: true }]) {
    const repository = memoryRepository();
    const existing = { ...order, ...state };
    repository.documents.set(id, { ...existing });
    assert.equal((await updateOrderDetails(
      id, { ...body, coffee: 'cortado', from: state.status }, repository, async () => ({ beans: {} }), async () => null,
      { notifyCustomer: () => assert.fail('Locked orders must not notify the customer.') },
    )).status, 409);
    assert.deepEqual(await repository.read(id), existing);
  }

  const repository = memoryRepository();
  assert.equal((await updateOrderDetails(id, { ...body, from: 'preparing' }, repository, async () => ({ beans: {} }), async () => null)).status, 409);
  assert.equal((await updateOrderDetails(id, { ...body, coffee: 'tea' }, repository, async () => ({ beans: {} }), async () => null)).status, 400);
  assert.equal((await updateOrderDetails(id, { ...body, caffeine: '2' }, repository, async () => ({ beans: {} }), async () => null)).status, 400);
  assert.equal((await updateOrderDetails(id, { ...body, beanIds: { decaf: 'bean' } }, repository, async () => ({ beans: {} }), async () => null)).status, 400);
  assert.equal((await updateOrderDetails(id, body, repository, async () => null, async () => null)).status, 409);
  assert.equal((await updateOrderDetails('bad', body, repository, async () => ({ beans: {} }), async () => null)).status, 404);

  const noBeans = await updateOrderDetails(
    id, { ...body, beanIds: {} }, repository, async () => ({ beans: {} }), async () => null,
  );
  assert.equal(noBeans.status, 200);

  const conflict = memoryRepository();
  conflict.updateOrderDetails = async () => { throw Object.assign(new Error('Precondition failed.'), { code: 412 }); };
  assert.equal((await updateOrderDetails(
    id, { ...body, coffee: 'cortado' }, conflict, async () => ({ beans: {} }), async () => null,
    { notifyCustomer: () => assert.fail('Conflicting edits must not notify the customer.') },
  )).status, 409);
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
      { type: 'caffeinated', id: 'peru', name: 'Peru', grindSize: null },
      { type: 'decaf', id: 'swiss', name: 'Swiss Decaf', grindSize: null },
    ],
    [
      { type: 'caffeinated', id: null, name: 'Peru', grindSize: 14 },
      { type: 'decaf', id: 'd', name: 'Decaf', grindSize: null },
    ],
    [],
    [{ type: 'decaf', id: 'swiss', name: 'Swiss Decaf', grindSize: 16 }],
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
    status: 'preparing',
    beans: { caffeinated: { id: 'peru', name: 'Peru' }, decaf: { id: 'swiss', name: 'Swiss' } },
  });
  const blend = { id: 'half-caff--peru--swiss', caffeinatedBeanId: 'peru', decafBeanId: 'swiss', initialGrindSize: 13 };
  repository.documents.get(id).halfCaffBlend = { ...blend };
  const saved = await setHalfCaffGrindSize(id, { halfCaffGrindSize: ' 9 ' }, repository);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.order.halfCaffGrindSize, 9);
  assert.equal(saved.jsonBody.order.status, 'preparing');
  assert.deepEqual(repository.documents.get(id).halfCaffBlend, blend);
  assert.equal(repository.documents.get(id).grindRecord.grindSize, 9);
  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 'fine' }, repository)).jsonBody.order.halfCaffGrindSize, 'fine');
  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: '' }, repository)).jsonBody.order.halfCaffGrindSize, null);

  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 'x'.repeat(41) }, repository)).status, 400);
  assert.equal((await setHalfCaffGrindSize(id, {}, repository)).status, 400);
  assert.equal((await setHalfCaffGrindSize('bad', { halfCaffGrindSize: 9 }, repository)).status, 404);
  assert.equal((await setHalfCaffGrindSize(id.replace('0123', '9999'), { halfCaffGrindSize: 9 }, repository)).status, 404);
  repository.documents.get(id).caffeine = 2;
  assert.equal((await setHalfCaffGrindSize(id, { halfCaffGrindSize: 9 }, repository)).status, 400);
});

test('admins change and clear decaf and full-caff grind records without changing bean snapshots or status', async () => {
  for (const [caffeine, type] of [[0, 'decaf'], [2, 'caffeinated']]) {
    const repository = memoryRepository();
    const existing = repository.documents.get(id);
    Object.assign(existing, {
      caffeine,
      beans: { [type]: { id: 'bean', name: 'Coffee', initialGrindSize: 12, experimental: true } },
      statusHistory: [{ status: 'received', at: order.createdAt }],
    });
    const original = structuredClone(existing);

    const saved = await setOrderGrindSize(id.toUpperCase(), { grindSize: ' 9.5 ' }, repository);
    assert.equal(saved.status, 200);
    assert.equal(saved.jsonBody.order.beans[0].grindSize, 9.5);
    assert.equal(existing.grindRecord.grindSize, 9.5);
    assert.equal(saved.jsonBody.order.status, 'received');
    assert.equal('experimental' in saved.jsonBody.order.beans[0], false);
    assert.deepEqual(existing.beans, original.beans);
    assert.deepEqual(existing.statusHistory, original.statusHistory);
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
    assert.equal(existing.grindRecord.grindSize, 14);
    assert.equal(existing.bean[key], 16);
    assert.equal((await setOrderGrindSize(id, { grindSize: null }, repository)).jsonBody.order.beans[0].grindSize, null);

    const type = caffeine === 0 ? 'decaf' : 'caffeinated';
    existing.beans = { [type]: { id: 'earlier', name: 'Earlier', [key]: 16 } };
    assert.equal((await setOrderGrindSize(id, { grindSize: 11 }, repository)).jsonBody.order.beans[0].grindSize, 11);
    assert.equal((await setOrderGrindSize(id, { grindSize: null }, repository)).jsonBody.order.beans[0].grindSize, null);
  }
});

test('both grind endpoints reject edits to cancelled orders', async () => {
  for (const [caffeine, save, body] of [
    [2, setOrderGrindSize, { grindSize: 14 }],
    [1, setHalfCaffGrindSize, { halfCaffGrindSize: 14 }],
  ]) {
    const { orders } = memoryRepositories();
    const existing = {
      ...order, status: 'cancelled', caffeine, beans: { caffeinated: { id: 'peru', name: 'Peru' } },
      grindRecord: { grindSize: 13, result: 'good', at: order.createdAt },
    };
    await orders.create(existing);
    assert.equal((await save(id, body, orders)).status, 409);
    assert.deepEqual(await orders.read(id), existing);
  }
});

test('ready and completed grind corrections preserve the shot and order while moving profile history', async () => {
  for (const [status, isCompleted] of [['ready', false], ['picked-up', false], ['picked-up', true]]) {
    for (const [caffeine, save, body, key] of [
      [0, setOrderGrindSize, { grindSize: 'fine' }, '[0,"swiss"]'],
      [2, setOrderGrindSize, { grindSize: 'fine' }, '[2,"peru"]'],
      [1, setHalfCaffGrindSize, { halfCaffGrindSize: 'fine' }, '[1,"peru","swiss"]'],
    ]) {
      const { orders, menu } = memoryRepositories();
      const created = await setGrinderProfile({ name: 'Correct grinder' }, menu, true);
      const grinderId = created.jsonBody.activeGrinderId;
      await setGrinderProfile({ grinderId: originalGrinder.id }, menu, false);
      const beans = { caffeinated: { id: 'peru', name: 'Peru' }, decaf: { id: 'swiss', name: 'Swiss' } };
      const existing = {
        ...order, status, isCompleted, caffeine, beans, grinder: originalGrinder,
        statusHistory: [{ status: 'ready', at: order.createdAt }],
        grindRecord: { key, grinderId: originalGrinder.id, grindSize: 13, result: 'good', shotScore: 0, shotSeconds: 27, at: order.createdAt },
      };
      await orders.create(existing);
      const profileOnly = await save(id, {
        ...(caffeine === 1 ? { halfCaffGrindSize: 13 } : { grindSize: 13 }), grinderId,
      }, orders, menu);
      assert.equal(profileOnly.status, 200);
      assert.deepEqual(profileOnly.jsonBody.order.shotFeedback, {
        grindSize: 13, result: 'good', shotScore: 0, shotSeconds: 27, at: order.createdAt,
      });
      assert.equal(profileOnly.jsonBody.order.grinder.id, grinderId);
      const saved = await save(id, { ...body, grinderId }, orders, menu);
      assert.equal(saved.status, 200);
      const updated = await orders.read(id);
      assert.deepEqual(updated, {
        ...existing, _etag: updated._etag, grinder: { id: grinderId, name: 'Correct grinder' },
        grindRecord: { ...existing.grindRecord, grindSize: 'fine', grinderId },
      });
      assert.deepEqual(saved.jsonBody.order.shotFeedback, {
        grindSize: 'fine', result: 'good', shotScore: 0, shotSeconds: 27, at: order.createdAt,
      });
      assert.deepEqual(await orders.listGrindRecords(key, 10, undefined, originalGrinder.id), []);
      assert.deepEqual(await orders.listGrindRecords(key, 10, undefined, grinderId), [updated.grindRecord]);
      assert.equal((await readGrinders(menu)).activeGrinderId, originalGrinder.id);
      const history = (await getGrindHistory(id, orders, { menu, settings: menu })).jsonBody;
      assert.equal(history.grinder.id, grinderId);
      assert.equal(history.profiles.length, 2);
      assert.equal(history.recent[0].grindSize, 'fine');

      const invalid = await save(id, { ...body, grinderId: 'missing' }, orders, menu);
      assert.equal(invalid.status, 400);
      assert.deepEqual(await orders.read(id), updated);
    }
  }
});

test('finished legacy shot corrections retain their rating and timestamp, and clearing removes them from history', async () => {
  const { orders } = memoryRepositories();
  const key = '[2,"peru"]';
  const grindTrial = { key, grindSize: 13, result: 'too-fast', at: order.createdAt };
  await orders.create({
    ...order, status: 'picked-up', isCompleted: true,
    bean: { id: 'peru', name: 'Peru', fullCaffGrindSize: 13 }, grindTrial,
  });
  assert.equal((await setOrderGrindSize(id, { grindSize: 14 }, orders)).status, 200);
  assert.deepEqual((await orders.read(id)).grindRecord, { ...grindTrial, grindSize: 14, grinderId: 'original' });
  assert.equal((await setOrderGrindSize(id, { grindSize: null }, orders)).status, 200);
  assert.deepEqual(await orders.listGrindRecords(key, 10, undefined, 'original'), []);
});

test('finished grind corrections reject concurrent changes without overwriting the record', async () => {
  const { orders } = memoryRepositories();
  await orders.create({
    ...order, status: 'ready', beans: { caffeinated: { id: 'peru', name: 'Peru' } },
  });
  const stale = await orders.read(id);
  const repository = { ...orders, read: async () => stale };
  assert.equal((await setOrderGrindSize(id, { grindSize: 14 }, orders)).status, 200);
  assert.equal((await setOrderGrindSize(id, { grindSize: 15 }, repository)).status, 409);
  assert.equal((await orders.read(id)).grindRecord.grindSize, 14);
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
