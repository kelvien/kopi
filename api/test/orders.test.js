import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrder, validateOrder } from '../src/orders.js';

const request = {
  requestId: '01234567-89ab-4cde-8f01-23456789abcd',
  coffee: 'latte',
  caffeine: 2,
  creamer: null,
  name: ' Customer ',
  phone: '+14155552671',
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

test('stores customer details but never returns them in the order confirmation', async () => {
  const repository = memoryRepository();
  const result = await createOrder({ ...request, status: 'ready', secret: 'ignored' }, repository);
  assert.equal(result.status, 201);
  assert.equal(repository.documents.get(request.requestId).customer.name, 'Customer');
  assert.equal(repository.documents.get(request.requestId).status, 'received');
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
    { ...request, caffeine: 50 }, { ...request, name: ' ' }, { ...request, name: 'a'.repeat(81) },
    { ...request, phone: '5551234' }, { ...request, creamer: undefined },
    { ...request, creamer: { flavor: 'invalid', amount: 50 } },
    { ...request, creamer: { flavor: 'gingerbread', amount: 30 } },
  ]) {
    assert.equal((await createOrder(invalid, repository)).status, 400);
  }
  assert.equal(repository.documents.size, 0);
});

test('retries are idempotent and mismatched retries do not expose the original order', async () => {
  const repository = memoryRepository();
  const first = await createOrder(request, repository);
  const retry = await createOrder({ ...request, requestId: request.requestId.toUpperCase() }, repository);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.jsonBody, first.jsonBody);
  const conflict = await createOrder({ ...request, coffee: 'cortado' }, repository);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.jsonBody.order, undefined);
  assert.equal(repository.documents.size, 1);
});

test('database failures propagate instead of reporting an accepted order', async () => {
  await assert.rejects(createOrder(request, {
    async create() { throw new Error('Database unavailable'); },
  }), /Database unavailable/);
});
