import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhone, findCustomer } from '../src/allowed-phones.js';
import { listOrders, updateOrderStatus } from '../src/admin.js';
import { loadOrderBeans } from '../src/beans.js';
import { createOrder, listActiveOrders } from '../src/orders.js';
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
