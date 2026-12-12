import test from 'node:test';
import assert from 'node:assert/strict';
import { isAdmin, listOrders, parsePasscodes, updateOrderStatus } from '../src/admin.js';

const passcodeA = 'a'.repeat(32);
const passcodeB = 'b'.repeat(40);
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
    async updateStatus(orderId, status, updatedAt) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      Object.assign(existing, { status, updatedAt });
      return existing;
    },
  };
}

test('accepts only configured passcodes of at least 32 characters', () => {
  const passcodes = parsePasscodes(` ${passcodeA} , short, ${passcodeB}`);
  assert.deepEqual(passcodes, [passcodeA, passcodeB]);
  assert.equal(isAdmin(passcodeA, passcodes), true);
  assert.equal(isAdmin(passcodeB, passcodes), true);
  assert.equal(isAdmin('short', passcodes), false);
  assert.equal(isAdmin(undefined, passcodes), false);
  assert.equal(isAdmin(passcodeA, parsePasscodes(undefined)), false);
});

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
