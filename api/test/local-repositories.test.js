import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhone, findCustomer } from '../src/allowed-phones.js';
import { listOrders, updateOrderStatus } from '../src/admin.js';
import { loadOrderBean } from '../src/beans.js';
import { getLocalRepositories } from '../src/local-repositories.js';
import { createOrder } from '../src/orders.js';

const localEnv = {
  KOPI_LOCAL_TEST_DATA: 'true',
  AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
};

test('only enables test data when explicitly requested in local development', () => {
  assert.equal(getLocalRepositories({ AZURE_FUNCTIONS_ENVIRONMENT: 'Development' }), null);
  assert.throws(() => getLocalRepositories({
    ...localEnv, AZURE_FUNCTIONS_ENVIRONMENT: 'Production',
  }), /only available in local Functions development/);
  assert.throws(() => getLocalRepositories({
    ...localEnv, WEBSITE_INSTANCE_ID: 'hosted-instance',
  }), /only available in local Functions development/);
});

test('checks the sample phone and supports placing, retrying, and managing a local order', async () => {
  const { COSMOS_MENU_CONTAINER: menu, COSMOS_CONTAINER: orders } = getLocalRepositories(localEnv);
  const phone = '+12025550123';
  assert.equal((await checkPhone({ phone }, menu)).status, 200);
  assert.equal((await checkPhone({ phone: '+12025550124' }, menu)).status, 403);

  const body = {
    requestId: '00000000-0000-4000-8000-000000000001',
    phone,
    coffee: 'latte',
    caffeine: 2,
    creamer: null,
  };
  const placeOrder = () => createOrder(body, orders, (value) => findCustomer(value, menu), () => loadOrderBean(menu));
  assert.equal((await placeOrder()).status, 201);
  assert.equal((await placeOrder()).status, 200);

  await updateOrderStatus(body.requestId, { status: 'ready' }, orders);
  const { jsonBody } = await listOrders(orders);
  assert.equal(jsonBody.orders.length, 1);
  assert.equal(jsonBody.orders[0].status, 'ready');
  assert.equal(jsonBody.orders[0].bean.name, 'Local Test Roast');

  const fresh = getLocalRepositories(localEnv);
  assert.deepEqual((await listOrders(fresh.COSMOS_CONTAINER)).jsonBody.orders, []);
});
