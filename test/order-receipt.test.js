import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatOrderDate, getReceiptDurations } from '../app/orders/receipt-details.js';

test('calculates ordered, preparation, and total receipt times from the latest order cycle', () => {
  const statusHistory = [
    { status: 'received', at: '2026-12-13T10:00:00.000Z' },
    { status: 'preparing', at: '2026-12-13T10:02:00.000Z' },
    { status: 'ready', at: '2026-12-13T10:08:00.000Z' },
    { status: 'picked-up', at: '2026-12-13T10:10:00.000Z' },
    { status: 'completed', at: '2026-12-13T10:11:00.000Z' },
  ];
  assert.deepEqual(getReceiptDurations(statusHistory, statusHistory[0].at), {
    orderedToPreparing: 2 * 60000,
    preparingToReady: 6 * 60000,
    total: 8 * 60000,
  });
  assert.deepEqual(getReceiptDurations([], statusHistory[0].at), {
    orderedToPreparing: null, preparingToReady: null, total: null,
  });
});

test('formats receipt times and handles unavailable timestamps', () => {
  assert.equal(formatDuration(0), 'less than 1 second');
  assert.equal(formatDuration(65000), '1 min 5 sec');
  assert.equal(formatDuration(3600000), '1 hr');
  assert.equal(formatDuration(-1), null);
  assert.equal(formatOrderDate('invalid'), 'Date unavailable');
  assert.notEqual(formatOrderDate('2026-12-13T10:00:00.000Z'), 'Date unavailable');
});

test('receipt requests preserve the customer order and include admin credentials', async (t) => {
  const previousUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  const apiUrl = 'https://kopi.example/api';
  process.env.NEXT_PUBLIC_API_BASE_URL = apiUrl;
  t.after(() => {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = previousUrl;
  });
  const { completeAdminOrder, completeCustomerOrder, fetchActiveOrders, saveCustomerOrderNote } = await import('../app/api-client.js');
  const phone = '+12345678901';
  const passcode = 'promo-123';
  const order = { number: 'K-001', status: 'picked-up', customerNote: 'Thank you' };
  const queue = { orders: [], customerOrder: order };
  let responseBody = queue;
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(responseBody)));

  assert.deepEqual(await fetchActiveOrders(phone, passcode), { ...queue, cancelledOrder: null });
  const cancelledOrder = { number: 'K-002', reason: 'Out of oat milk' };
  responseBody = { orders: [], customerOrder: null, cancelledOrder };
  assert.deepEqual(await fetchActiveOrders(phone, passcode), responseBody);
  responseBody = { order };
  assert.deepEqual(await saveCustomerOrderNote(phone, passcode, order.number, order.customerNote), order);
  responseBody = { completed: true };
  assert.deepEqual(await completeCustomerOrder(phone, passcode, order.number), responseBody);
  responseBody = { order };
  assert.deepEqual(await completeAdminOrder({ phone, passcode }, 'order-id'), order);

  const [queueCall, , noteCall, completionCall, adminCall] = fetch.mock.calls.map(({ arguments: args }) => args);
  assert.equal(queueCall[0], `${apiUrl}/orders/queue`);
  assert.deepEqual(JSON.parse(queueCall[1].body), { phone, passcode });
  assert.equal(noteCall[0], `${apiUrl}/orders/customer-note`);
  assert.deepEqual(JSON.parse(noteCall[1].body), { phone, passcode, number: order.number, customerNote: order.customerNote });
  assert.equal(completionCall[0], `${apiUrl}/orders/complete`);
  assert.deepEqual(JSON.parse(completionCall[1].body), { phone, passcode, number: order.number });
  assert.equal(adminCall[0], `${apiUrl}/manage/orders/order-id/complete`);
  assert.deepEqual(adminCall[1].headers, { 'X-Admin-Phone': phone, 'X-Admin-Passcode': passcode });
});
