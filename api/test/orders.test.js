import test from 'node:test';
import assert from 'node:assert/strict';
import {
  businessDate, completeOwnOrder, createOrder as placeOrder, listActiveOrders, maxCustomerNoteLength,
  nextOrderNumber, orderLockId, orderLockStaleMs, publicCustomerOrder, updateOwnCustomerNote, validateOrder,
} from '../src/orders.js';
import { memoryRepositories } from './memory-repositories.js';

const request = {
  requestId: '01234567-89ab-4cde-8f01-23456789abcd',
  coffee: 'latte',
  caffeine: 2,
  creamer: null,
  phone: '+12345678900',
};

function memoryRepository() {
  const documents = new Map();
  return {
    documents,
    locks: memoryRepositories().menu,
    async create(order) {
      if (documents.has(order.id)) throw Object.assign(new Error('Conflict'), { code: 409 });
      documents.set(order.id, order);
    },
    async read(id) { return documents.get(id); },
    async hasActiveOrder(phone) {
      return [...documents.values()].some((order) => (
        order.customer.phone === phone
        && (['received', 'preparing', 'ready'].includes(order.status)
          || (order.status === 'picked-up' && order.isCompleted !== true))
      ));
    },
    async findCustomerOrder(phone, number) {
      return [...documents.values()].find((order) => order.customer.phone === phone
        && (['received', 'preparing', 'ready'].includes(order.status)
          || (order.status === 'picked-up' && order.isCompleted !== true))
        && (number === undefined || (order.number ?? null) === number));
    },
    async setCustomerNote(id, phone, customerNote, updatedAt) {
      const order = documents.get(id);
      if (!order || order.customer.phone !== phone || order.status !== 'picked-up' || order.isCompleted === true) return undefined;
      Object.assign(order, { customerNote, updatedAt });
      return order;
    },
    async completeOrder(id, completedAt, by, phone) {
      const order = documents.get(id);
      if (!order) return undefined;
      if ((by === 'customer' && order.customer.phone !== phone) || order.status !== 'picked-up' || order.isCompleted === true) {
        throw Object.assign(new Error('Precondition failed.'), { code: 412 });
      }
      Object.assign(order, {
        isCompleted: true,
        updatedAt: completedAt,
        statusHistory: [...order.statusHistory, { status: 'completed', at: completedAt, by }],
      });
      return order;
    },
  };
}

const allowAll = async (phone) => ({ name: 'Customer', phone });
// Each test repository carries its own lock store, like the menu container in production.
const createOrder = (body, repository, findCustomer, loadBeans, nextNumber, now) => placeOrder(
  body, repository, findCustomer, loadBeans, nextNumber,
  { locks: repository.locks ?? memoryRepositories().menu, settings: memoryRepositories().menu }, now,
);

test('stores customer details but never returns them in the order confirmation', async () => {
  const repository = memoryRepository();
  const result = await createOrder({ ...request, name: 'Imposter', status: 'ready', secret: 'ignored' }, repository, allowAll);
  assert.equal(result.status, 201);
  assert.equal(repository.documents.get(request.requestId).customer.name, 'Customer');
  assert.equal(repository.documents.get(request.requestId).status, 'received');
  assert.equal(repository.documents.get(request.requestId).customerNote, null);
  assert.equal(repository.documents.get(request.requestId).isCompleted, false);
  assert.deepEqual(repository.documents.get(request.requestId).statusHistory.map((entry) => entry.status), ['received']);
  assert.deepEqual(Object.keys(result.jsonBody.order).sort(), [
    'caffeine', 'coffee', 'creamer', 'createdAt', 'id', 'number', 'status',
  ]);
  assert.ok(!JSON.stringify(result).includes(request.phone));
  assert.ok(!JSON.stringify(result).includes('Customer'));
});

test('accepts and normalizes creamer without retaining extra fields', () => {
  const result = validateOrder({
    ...request, creamer: { flavor: 'gingerbread', amount: 25, phone: 'private' },
  });
  assert.deepEqual(result.value.creamer, { flavor: 'gingerbread', amount: 25 });
});

test('rejects invalid input without writing', async () => {
  const repository = memoryRepository();
  for (const invalid of [
    null, [], {}, { ...request, requestId: 'bad' }, { ...request, coffee: 'mocha' },
    { ...request, caffeine: 50 },
    { ...request, phone: '5551234' }, { ...request, phone: '+1234567890' },
    { ...request, phone: '+123456789001' }, { ...request, creamer: undefined },
    { ...request, beanIds: null }, { ...request, beanIds: { caffeinated: 12 } },
    { ...request, beanIds: { decaf: 'swiss' } },
    { ...request, creamer: { flavor: 'invalid', amount: 50 } },
    { ...request, creamer: { flavor: 'gingerbread', amount: 30 } },
  ]) {
    assert.equal((await createOrder(invalid, repository, allowAll)).status, 400);
  }
  assert.equal(repository.documents.size, 0);
});

test('retries are idempotent and mismatched retries do not expose the original order', async () => {
  const repository = memoryRepository();
  const first = await createOrder(request, repository, allowAll);
  const retry = await createOrder({ ...request, requestId: request.requestId.toUpperCase() }, repository, allowAll);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.jsonBody, first.jsonBody);
  const conflict = await createOrder({ ...request, coffee: 'cortado' }, repository, allowAll);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.jsonBody.order, undefined);
  assert.equal(repository.documents.size, 1);
});

test('retries remain idempotent when the associated name changes', async () => {
  const repository = memoryRepository();
  const first = await createOrder(request, repository, allowAll);
  const retry = await createOrder(request, repository, async (phone) => ({ phone, name: 'New name' }));
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.jsonBody, first.jsonBody);
  assert.equal(repository.documents.get(request.requestId).customer.name, 'Customer');
});

test('database failures propagate instead of reporting an accepted order', async () => {
  await assert.rejects(createOrder(request, {
    async read() {},
    async hasActiveOrder() { return false; },
    async create() { throw new Error('Database unavailable'); },
  }, allowAll), /Database unavailable/);
});

test('rejects phone numbers outside the allow-list without writing', async () => {
  const repository = memoryRepository();
  const result = await createOrder(request, repository, async () => null);
  assert.equal(result.status, 403);
  assert.equal(repository.documents.size, 0);
});

test('saves the beans and half-caff blend for the caffeine level on new orders without returning them', async () => {
  const repository = memoryRepository();
  const beans = { caffeinated: { id: 'peru', name: 'Peru', url: null, grindSize: 12 } };
  const levels = [];
  const result = await createOrder(request, repository, allowAll, async (caffeine) => { levels.push(caffeine); return { beans }; });
  assert.deepEqual(levels, [2]);
  const saved = repository.documents.get(request.requestId);
  assert.deepEqual(saved.beans, beans);
  assert.equal('halfCaffBlend' in saved, false);
  assert.equal(result.jsonBody.order.beans, undefined);

  const halfCaffBlend = { id: 'half-caff--peru--swiss', caffeinatedBeanId: 'peru', decafBeanId: 'swiss', grindSize: 13 };
  const halfCaff = { ...request, requestId: '11111111-1111-4111-8111-111111111111', caffeine: 1, phone: '+19998887777' };
  const halfResult = await createOrder(halfCaff, repository, allowAll, async () => ({ beans, halfCaffBlend }));
  assert.deepEqual(repository.documents.get(halfCaff.requestId).halfCaffBlend, halfCaffBlend);
  assert.equal(halfResult.jsonBody.order.halfCaffBlend, undefined);
});

test('validates, loads, and binds selected beans to idempotent order retries', async () => {
  const repository = memoryRepository();
  const selection = { caffeinated: 'peru' };
  const beans = { caffeinated: { id: 'peru', name: 'Peru' } };
  const loadBeans = async (caffeine, beanIds) => {
    assert.equal(caffeine, 2);
    assert.deepEqual(beanIds, selection);
    return { beans };
  };
  const body = { ...request, beanIds: selection };
  const first = await createOrder(body, repository, allowAll, loadBeans);
  assert.equal(first.status, 201);
  assert.deepEqual(repository.documents.get(request.requestId).beans, beans);
  assert.equal((await createOrder(body, repository, allowAll, loadBeans)).status, 200);
  const changedSelection = await createOrder({ ...body, beanIds: { caffeinated: 'kenya' } }, repository, allowAll, loadBeans);
  assert.equal(changedSelection.status, 409);
});

test('rejects a caffeine level that today\'s beans do not cover', async () => {
  const repository = memoryRepository();
  const result = await createOrder(request, repository, allowAll, async () => null);
  assert.equal(result.status, 400);
  assert.equal(repository.documents.size, 0);
});

test('checks queue access on every request before reading any orders', async () => {
  const repository = { async listActive() { assert.fail('Must not read orders without an allowed phone.'); } };
  for (const body of [null, {}, { phone: 'bad' }]) {
    assert.equal((await listActiveOrders(body, repository, allowAll)).status, 400);
  }
  assert.equal((await listActiveOrders({ phone: request.phone }, repository, async () => null)).status, 403);
});

test('queue returns every active order in FIFO order with drink details, masking only other customers\' names', async () => {
  const base = {
    id: request.requestId,
    coffee: 'latte',
    caffeine: 2,
    creamer: { flavor: 'gingerbread', amount: 50, private: 'hidden' },
    customer: { name: 'Test Customer', phone: request.phone },
    note: 'Private note',
    beans: { caffeinated: { grindSize: 12 } },
    pushSubscription: { endpoint: 'https://private.example.test' },
    photo: { id: 'private-photo' },
    statusHistory: [],
  };
  const source = Array.from({ length: 205 }, (_, i) => ({
    ...base,
    createdAt: new Date(Date.UTC(2026, 11, 12, 0, i)).toISOString(),
    status: ['received', 'preparing', 'ready'][i % 3],
    ...(i > 0 && { customer: { name: 'Other Customer', phone: '+19998887777' } }),
  })).reverse();
  source.push({ ...base, status: 'cancelled' }, { ...base, status: 'picked-up' });
  const repository = {
    listActive: async () => source,
    findCustomerOrder: async (phone) => source.find((order) => order.customer?.phone === phone),
  };
  const result = await listActiveOrders({ phone: '+1 (234) 567-8900' }, repository, allowAll);
  assert.equal(result.status, 200);
  assert.equal(result.jsonBody.orders.length, 205);
  assert.deepEqual(result.jsonBody.orders[0], {
    name: 'Test Customer', coffee: 'latte', caffeine: 2, creamer: { flavor: 'gingerbread', amount: 50 },
    status: 'received', createdAt: '2026-12-12T00:00:00.000Z', number: null, mine: true,
  });
  assert.deepEqual(result.jsonBody.customerOrder, {
    number: null, coffee: 'latte', caffeine: 2, creamer: { flavor: 'gingerbread', amount: 50 },
    status: 'received', createdAt: '2026-12-12T00:00:00.000Z', beans: [], statusHistory: [], customerNote: null,
  });
  assert.deepEqual(result.jsonBody.orders[1].name, '***********mer');
  assert.equal(result.jsonBody.orders[1].mine, false);
  assert.equal(result.jsonBody.orders.at(-1).createdAt, '2026-12-12T03:24:00.000Z');
  const serialized = JSON.stringify(result);
  for (const privateValue of [request.phone, '+19998887777', request.requestId, 'Other Customer', 'Private note', 'private.example', 'private-photo', 'grindSize']) {
    assert.ok(!serialized.includes(privateValue), `Queue leaked ${privateValue}`);
  }
});

test('queue hides the last two characters of short names and keeps the suffix for longer names', async () => {
  const names = ['', 'A', 'Al', ' Sam ', 'A\u{1F600}CD', 'Jamie', 'Somebody 😀😁😂'];
  const order = (name, phone) => ({
    customer: { name, phone }, coffee: 'cortado', caffeine: 0, creamer: null, status: 'ready', createdAt: '2026-12-12T01:00:00Z',
  });
  const repository = {
    listActive: async () => [order('Alex', request.phone), ...names.map((name) => order(name, '+19998887777'))],
    findCustomerOrder: async () => undefined,
  };
  const result = await listActiveOrders({ phone: request.phone }, repository, allowAll);
  assert.deepEqual(result.jsonBody.orders.map((o) => o.name), [
    'Alex', '', '*', '**', 'S**', 'A\u{1F600}**', '**mie', '*********😀😁😂',
  ]);
  await assert.rejects(listActiveOrders({ phone: request.phone }, {
    async listActive() { throw new Error('Database unavailable'); },
  }, allowAll), /Database unavailable/);
});

test('queue is empty for customers without an order in progress', async () => {
  const others = [{ customer: { name: 'Someone Else', phone: '+19998887777' }, coffee: 'latte', caffeine: 2, creamer: null, status: 'received', createdAt: '2026-12-12T01:00:00Z' }];
  const repository = { listActive: async () => others, findCustomerOrder: async () => undefined };
  assert.deepEqual((await listActiveOrders({ phone: request.phone }, repository, allowAll)).jsonBody, { orders: [], customerOrder: null });
  assert.equal((await listActiveOrders({ phone: '+19998887777' }, repository, allowAll)).jsonBody.orders.length, 1);
});

test('daily order numbers count up from K-001 and reset at midnight in New York', async () => {
  const { menu } = memoryRepositories();
  const lateEvening = new Date('2026-12-13T04:59:00Z'); // 11:59 PM on Dec 12 in New York
  const afterMidnight = new Date('2026-12-13T05:00:00Z');
  assert.equal(businessDate(lateEvening), '2026-12-12');
  assert.equal(businessDate(afterMidnight), '2026-12-13');
  assert.equal(await nextOrderNumber(menu, lateEvening), 'K-001');
  assert.equal(await nextOrderNumber(menu, lateEvening), 'K-002');
  assert.equal(await nextOrderNumber(menu, afterMidnight), 'K-001');
  const numbers = await Promise.all(Array.from({ length: 10 }, () => nextOrderNumber(menu, afterMidnight)));
  assert.deepEqual(numbers.sort(), Array.from({ length: 10 }, (_, i) => `K-${String(i + 2).padStart(3, '0')}`));
});

test('blocks a new order while the customer has one in progress, but still answers retries', async () => {
  const repository = memoryRepository();
  let next = 0;
  const nextNumber = async () => `K-00${++next}`;
  const first = await createOrder(request, repository, allowAll, undefined, nextNumber);
  assert.equal(first.jsonBody.order.number, 'K-001');
  const retry = await createOrder(request, repository, allowAll, undefined, nextNumber);
  assert.equal(retry.status, 200);
  assert.equal(retry.jsonBody.order.number, 'K-001');

  const another = { ...request, requestId: '22222222-2222-4222-8222-222222222222' };
  for (const status of ['received', 'preparing', 'ready']) {
    repository.documents.get(request.requestId).status = status;
    const blocked = await createOrder(another, repository, allowAll, undefined, nextNumber);
    assert.equal(blocked.status, 409);
    assert.match(blocked.jsonBody.error, /already have an order in progress/);
  }
  assert.equal(next, 1, 'Blocked orders must not use up a number');
  const otherCustomer = { ...another, requestId: '44444444-4444-4444-8444-444444444444', phone: '+19998887777' };
  assert.equal((await createOrder(otherCustomer, repository, allowAll, undefined, nextNumber)).status, 201);
  for (const [status, id] of [['picked-up', another.requestId], ['cancelled', '33333333-3333-4333-8333-333333333333']]) {
    repository.documents.get(request.requestId).status = status;
    repository.documents.get(request.requestId).isCompleted = status === 'picked-up';
    assert.equal((await createOrder({ ...another, requestId: id }, repository, allowAll, undefined, nextNumber)).status, 201);
    repository.documents.get(id).status = 'picked-up';
    repository.documents.get(id).isCompleted = true;
  }
});

// Makes reads yield so concurrent requests interleave between their check and their write.
function slowRepository() {
  const repository = memoryRepository();
  const { read, create } = repository;
  const pause = () => new Promise((resolve) => { setTimeout(resolve, 5); });
  repository.read = async (id) => { await pause(); return read(id); };
  repository.create = async (order) => { await pause(); return create(order); };
  repository.hasActiveOrder = async (phone) => {
    await pause();
    return [...repository.documents.values()].some((order) => (
      order.customer.phone === phone
      && (['received', 'preparing', 'ready'].includes(order.status)
        || (order.status === 'picked-up' && order.isCompleted !== true))
    ));
  };
  return repository;
}

const requestIds = Array.from({ length: 8 }, (_, i) => `5555555${i}-5555-4555-8555-555555555555`);

test('simultaneous orders with different request IDs create only one order for the customer', async () => {
  const repository = slowRepository();
  const results = await Promise.all(requestIds.map((requestId) => createOrder({ ...request, requestId }, repository, allowAll)));
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(results.filter((result) => result.status === 409).length, requestIds.length - 1);
  assert.equal(repository.documents.size, 1);
});

test('simultaneous retries of one request all return the same order, and other requests stay blocked', async () => {
  const repository = slowRepository();
  const [a, b, c] = await Promise.all([
    createOrder(request, repository, allowAll),
    createOrder(request, repository, allowAll),
    createOrder({ ...request, requestId: requestIds[0] }, repository, allowAll),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal(a.jsonBody.order.id, b.jsonBody.order.id);
  assert.equal(c.status, 409);
  assert.equal(repository.documents.size, 1);
});

test('the lock passes to a new order once the held order is completed or cancelled', async () => {
  const repository = slowRepository();
  await createOrder(request, repository, allowAll);
  repository.documents.get(request.requestId).status = 'picked-up';
  repository.documents.get(request.requestId).isCompleted = true;
  const results = await Promise.all(requestIds.map((requestId) => createOrder({ ...request, requestId }, repository, allowAll)));
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(repository.documents.size, 2);
  assert.equal((await repository.locks.read(orderLockId(request.phone))).orderId,
    results.find((result) => result.status === 201).jsonBody.order.id);
});

test('a picked-up order stays locked until its customer completes the receipt', async () => {
  const repository = memoryRepository();
  const placed = await createOrder(request, repository, allowAll, undefined, async () => 'K-001');
  const pickedUpAt = new Date().toISOString();
  repository.documents.get(request.requestId).status = 'picked-up';
  repository.documents.get(request.requestId).statusHistory.push({ status: 'picked-up', at: pickedUpAt });
  const another = { ...request, requestId: requestIds[0] };
  assert.equal((await createOrder(another, repository, allowAll)).status, 409);

  const note = await updateOwnCustomerNote(
    { phone: request.phone, number: 'K-001', customerNote: '  My pickup note  ' },
    repository,
    allowAll,
    new Date('2026-12-13T18:00:00Z'),
  );
  assert.equal(note.status, 200);
  assert.equal(note.jsonBody.order.customerNote, 'My pickup note');
  assert.deepEqual(publicCustomerOrder(repository.documents.get(request.requestId)).beans, []);
  assert.equal((await updateOwnCustomerNote(
    { phone: '+19998887777', number: 'K-001', customerNote: 'private' }, repository, allowAll,
  )).status, 409);
  assert.equal((await updateOwnCustomerNote(
    { phone: request.phone, number: 'K-001', customerNote: 'x'.repeat(maxCustomerNoteLength + 1) },
    repository, allowAll,
  )).status, 400);

  const completed = await completeOwnOrder(
    { phone: request.phone, number: 'K-001' },
    repository,
    allowAll,
    new Date('2026-12-13T18:01:00Z'),
  );
  assert.deepEqual(completed, { status: 200, jsonBody: { completed: true } });
  const saved = repository.documents.get(request.requestId);
  assert.equal(saved.isCompleted, true);
  assert.deepEqual(saved.statusHistory.at(-1), {
    status: 'completed', at: '2026-12-13T18:01:00.000Z', by: 'customer',
  });
  assert.equal((await createOrder(another, repository, allowAll)).status, 201);
  assert.equal(placed.jsonBody.order.number, 'K-001');
});

test('a lock for an order that was never saved blocks briefly, then frees up', async () => {
  const repository = memoryRepository();
  const failing = { ...repository, async create() { throw new Error('Database unavailable'); } };
  const now = new Date('2026-12-12T15:00:00Z');
  await assert.rejects(createOrder(request, failing, allowAll, undefined, undefined, now), /Database unavailable/);
  const another = { ...request, requestId: requestIds[0] };
  // The failed write may have saved the order, so the lock is kept for the same request's retry...
  assert.equal((await createOrder(another, repository, allowAll, undefined, undefined, now)).status, 409);
  assert.equal((await createOrder(request, repository, allowAll, undefined, undefined, now)).status, 201);
  repository.documents.clear();
  // ...and an abandoned lock is taken over once it goes stale.
  const later = new Date(now.getTime() + orderLockStaleMs + 1);
  assert.equal((await createOrder(another, repository, allowAll, undefined, undefined, later)).status, 201);
});

test('rejected orders release the lock right away', async () => {
  const repository = memoryRepository();
  assert.equal((await createOrder(request, repository, allowAll, async () => null)).status, 400);
  assert.equal(await repository.locks.read(orderLockId(request.phone)), undefined);
  assert.equal((await createOrder({ ...request, requestId: requestIds[0] }, repository, allowAll)).status, 201);
});

test('active orders saved before locks existed still block a new order', async () => {
  const repository = memoryRepository();
  repository.documents.set('legacy', { id: 'legacy', status: 'preparing', customer: { phone: request.phone } });
  assert.equal((await createOrder(request, repository, allowAll)).status, 409);
  assert.equal(await repository.locks.read(orderLockId(request.phone)), undefined);
});
