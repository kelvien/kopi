import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrder, validateOrder } from '../src/orders.js';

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
    async create(order) {
      if (documents.has(order.id)) throw Object.assign(new Error('Conflict'), { code: 409 });
      documents.set(order.id, order);
    },
    async read(id) { return documents.get(id); },
  };
}

const allowAll = async (phone) => ({ name: 'Customer', phone });

test('stores customer details but never returns them in the order confirmation', async () => {
  const repository = memoryRepository();
  const result = await createOrder({ ...request, name: 'Imposter', status: 'ready', secret: 'ignored' }, repository, allowAll);
  assert.equal(result.status, 201);
  assert.equal(repository.documents.get(request.requestId).customer.name, 'Customer');
  assert.equal(repository.documents.get(request.requestId).status, 'received');
  assert.deepEqual(repository.documents.get(request.requestId).statusHistory.map((entry) => entry.status), ['received']);
  assert.deepEqual(Object.keys(result.jsonBody.order).sort(), [
    'caffeine', 'coffee', 'creamer', 'createdAt', 'id', 'status',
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
  const halfCaff = { ...request, requestId: '11111111-1111-4111-8111-111111111111', caffeine: 1 };
  const halfResult = await createOrder(halfCaff, repository, allowAll, async () => ({ beans, halfCaffBlend }));
  assert.deepEqual(repository.documents.get(halfCaff.requestId).halfCaffBlend, halfCaffBlend);
  assert.equal(halfResult.jsonBody.order.halfCaffBlend, undefined);
});

test('rejects a caffeine level that today\'s beans do not cover', async () => {
  const repository = memoryRepository();
  const result = await createOrder(request, repository, allowAll, async () => null);
  assert.equal(result.status, 400);
  assert.equal(repository.documents.size, 0);
});
