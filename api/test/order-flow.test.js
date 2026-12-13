import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhone, findCustomer } from '../src/allowed-phones.js';
import { listOrders, updateOrderStatus } from '../src/admin.js';
import { loadOrderBeans } from '../src/beans.js';
import { cancelOwnOrder, createOrder, listActiveOrders } from '../src/orders.js';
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
  const placeOrder = () => createOrder(body, orders, (value) => findCustomer(value, menu), (caffeine) => loadOrderBeans(menu, caffeine), undefined, menu);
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

test('customers cancel their own order before pickup, then can order again', async () => {
  const { menu, orders } = memoryRepositories();
  const allowed = (value) => findCustomer(value, menu);
  const place = (requestId) => createOrder(
    { requestId, phone: samplePhone, coffee: 'latte', caffeine: 2, creamer: null },
    orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), async () => 'K-001', menu,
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
    orders, allowed, (caffeine) => loadOrderBeans(menu, caffeine), undefined, menu);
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
