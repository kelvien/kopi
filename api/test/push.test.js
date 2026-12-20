import test from 'node:test';
import assert from 'node:assert/strict';
import {
  manageAdminPush, notifyNewOrder, notifyOrderEdit, notifyOrderStatus, pushConfig, saveOwnOrderSubscription, validateSubscription,
} from '../src/push.js';
import { allowedPhonesId } from '../src/allowed-phones.js';
import { memoryRepositories, samplePhone } from './memory-repositories.js';

const id = '01234567-89ab-4cde-8f01-23456789abcd';
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  expirationTime: null,
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
};

function memoryRepository(order) {
  const documents = new Map(order ? [[order.id, { ...order }]] : []);
  return {
    documents,
    async setPushSubscription(orderId, pushSubscription) {
      const existing = documents.get(orderId);
      if (!existing) return undefined;
      existing.pushSubscription = pushSubscription;
      return existing;
    },
    async clearPushSubscription(orderId) {
      documents.get(orderId).pushSubscription = null;
    },
  };
}

test('admin opt-in is per browser and only a new order alerts it, without customer data', async () => {
  const { menu } = memoryRepositories();
  await menu.upsert({ id: allowedPhonesId, phones: [{ phone: samplePhone, name: 'Admin', isAdmin: true }] });
  const manage = (action) => manageAdminPush({ action, subscription }, samplePhone, menu);
  assert.equal((await manageAdminPush({ action: 'enable' }, samplePhone, menu)).status, 400);
  assert.equal((await manage('status')).jsonBody.enabled, false);
  await manage('enable');
  await manage('enable');
  assert.equal((await manage('status')).jsonBody.enabled, true);
  const order = { id, number: 'K-007', customer: { phone: samplePhone } };
  const sent = [];
  for (const status of [201, 200, 409]) {
    await notifyNewOrder({ status, jsonBody: { order } }, menu, async (device, payload) => {
      sent.push([device.endpoint, JSON.parse(payload)]);
    }, assert.fail);
  }
  assert.deepEqual(sent, [[subscription.endpoint, {
    title: 'New Kopi order', body: 'Order K-007 is waiting.', tag: `admin-order-${id}`, url: '/manage/',
  }]]);
  await manage('disable');
  assert.equal((await manage('status')).jsonBody.enabled, false);
});

test('new order alerts isolate delivery failures and prune expired and former admin devices', async () => {
  const { menu } = memoryRepositories();
  const former = '+12025550124';
  await menu.upsert({ id: allowedPhonesId, phones: [
    { phone: samplePhone, name: 'Admin', isAdmin: true }, { phone: former, name: 'Former', isAdmin: false },
  ] });
  for (const suffix of ['expired', 'failed', 'active', 'former']) {
    await manageAdminPush({
      action: 'enable', subscription: { ...subscription, endpoint: `${subscription.endpoint}/${suffix}` },
    }, suffix === 'former' ? former : samplePhone, menu);
  }
  const sent = [];
  const warnings = [];
  const response = { status: 201, jsonBody: { order: { id } } };
  await notifyNewOrder(response, menu, async ({ endpoint }) => {
    if (endpoint.endsWith('/expired')) throw Object.assign(new Error(), { statusCode: 410 });
    if (endpoint.endsWith('/failed')) throw Object.assign(new Error(), { statusCode: 503 });
    sent.push(endpoint);
  }, (code) => warnings.push(code));
  assert.deepEqual(sent, [`${subscription.endpoint}/active`]);
  assert.deepEqual(warnings, [503]);
  assert.equal((await menu.listAdminPush()).length, 2);
});

test('accepts only browser push service subscriptions', () => {
  assert.deepEqual(validateSubscription(subscription), { endpoint: subscription.endpoint, keys: subscription.keys });
  for (const endpoint of [
    'https://web.push.apple.com/QGuQyavXutnMH',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc',
  ]) {
    assert.ok(validateSubscription({ ...subscription, endpoint }), endpoint);
  }
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com.evil.example/abc',
    'https://evilfcm.googleapis.com/abc',
    'https://fcm.googleapis.com:8443/abc',
    'https://user@fcm.googleapis.com/abc',
    'https://169.254.169.254/metadata',
    'not a url',
  ]) {
    assert.equal(validateSubscription({ ...subscription, endpoint }), null, endpoint);
  }
  assert.equal(validateSubscription({ ...subscription, keys: { p256dh: 'bad key!', auth: 'a' } }), null);
  assert.equal(validateSubscription({ endpoint: subscription.endpoint }), null);
  assert.equal(validateSubscription(null), null);
});

test('saves a subscription on the caller\'s own order that still has updates to notify', async () => {
  const phone = '+12345678900';
  const order = { id, number: 'K-007', status: 'received', customer: { phone } };
  const repository = memoryRepository(order);
  repository.findCustomerOrder = async (customerPhone, number) => {
    const existing = repository.documents.get(id);
    return existing.customer.phone === customerPhone && (existing.number ?? null) === number ? existing : undefined;
  };
  const members = new Set([phone, '+19998887777']);
  const findCustomer = async (customerPhone) => members.has(customerPhone);
  const save = (body) => saveOwnOrderSubscription({ phone, number: 'K-007', subscription, ...body }, repository, findCustomer);

  assert.equal((await save({ phone: '+1 (234) 567-8900' })).status, 204);
  assert.equal(repository.documents.get(id).pushSubscription.endpoint, subscription.endpoint);
  assert.equal((await save({ subscription: { ...subscription, endpoint: 'https://example.com' } })).status, 400);
  assert.equal((await save({ number: 'bad' })).status, 400);
  assert.equal((await save({ phone: 'bad' })).status, 400);
  assert.equal((await saveOwnOrderSubscription(null, repository, findCustomer)).status, 400);
  assert.equal((await save({ phone: '+10000000000' })).status, 403);
  // Another member can't attach their browser to someone else's order.
  assert.equal((await save({ phone: '+19998887777' })).status, 409);
  assert.equal((await save({ number: 'K-008' })).status, 409);
  repository.documents.get(id).status = 'ready';
  assert.equal((await save()).status, 204, 'ready orders can still receive edit or cancellation updates');
  for (const status of ['picked-up']) {
    repository.documents.get(id).status = status;
    assert.equal((await save()).status, 409, status);
  }
  repository.documents.get(id).status = 'preparing';
  assert.equal((await save()).status, 204);
  repository.documents.get(id).number = null;
  assert.equal((await save({ number: null })).status, 204);
});

test('notifies preparing and ready orders with a subscription', async () => {
  const sent = [];
  const send = async (target, payload) => { sent.push({ target, payload: JSON.parse(payload) }); };
  const ready = { id, status: 'ready', coffee: 'latte', customer: { name: 'Alex', phone: '+12345678900' }, pushSubscription: subscription };
  const repository = memoryRepository(ready);

  for (const status of ['received', 'picked-up', 'cancelled']) {
    assert.equal(await notifyOrderStatus({ ...ready, status }, repository, send), 'skipped');
  }
  assert.equal(await notifyOrderStatus({ ...ready, pushSubscription: null }, repository, send), 'skipped');
  assert.equal(await notifyOrderStatus({ ...ready, status: 'preparing', caffeine: 0 }, repository, send), 'sent');
  assert.equal(await notifyOrderStatus({ ...ready, caffeine: 1 }, repository, send), 'sent');
  assert.equal(await notifyOrderStatus({ ...ready, caffeine: 2, coffee: 'cortado' }, repository, send), 'sent');
  assert.equal(await notifyOrderStatus({ ...ready, number: 'K-007' }, repository, send), 'sent');
  assert.deepEqual(sent.map(({ payload }) => [payload.title, payload.body]), [
    ['Preparing your Kopi', 'Alex, your decaf latte is being prepared.'],
    ['Kopi is ready!', 'Alex, your half-caffeinated latte is ready for pickup.'],
    ['Kopi is ready!', 'Alex, your cortado is ready for pickup.'],
    ['Kopi is ready! (K-007)', 'Alex, your latte is ready for pickup.'],
  ]);
  assert.equal(sent[3].payload.url, '/orders/');
  assert.equal(sent[0].target, subscription);
  // Each status has its own tag, so "being prepared" and "ready" both stay visible.
  assert.equal(sent[0].payload.tag, `order-${id}-preparing`);
  assert.equal(sent[1].payload.tag, `order-${id}-ready`);
  assert.doesNotMatch(JSON.stringify(sent), /\+12345678900/);
});

test('tells the customer why the shop cancelled their order and sends them to order again', async () => {
  const sent = [];
  const send = async (_target, payload) => { sent.push(JSON.parse(payload)); };
  const at = '2026-12-17T12:00:00.000Z';
  const cancelled = {
    id, number: 'K-096', status: 'cancelled', coffee: 'latte', caffeine: 2,
    customer: { name: 'Alex', phone: '+12345678900' }, pushSubscription: subscription,
    statusHistory: [{ status: 'received', at }, { status: 'cancelled', at, by: 'admin', reason: 'Out of oat milk' }],
  };
  const repository = memoryRepository(cancelled);
  assert.equal(await notifyOrderStatus(cancelled, repository, send), 'sent');
  const noReason = { ...cancelled, customer: { name: '' }, statusHistory: [{ status: 'cancelled', at, by: 'admin' }] };
  assert.equal(await notifyOrderStatus(noReason, repository, send), 'sent');
  const byCustomer = { ...cancelled, statusHistory: [{ status: 'cancelled', at, by: 'customer' }] };
  assert.equal(await notifyOrderStatus(byCustomer, repository, send), 'skipped');
  assert.deepEqual(sent.map(({ title, body, url, tag }) => [title, body, url, tag]), [
    ['Kopi order cancelled (K-096)', 'Sorry Alex, your latte was cancelled: Out of oat milk. Tap to order something else.', '/', `order-${id}-cancelled`],
    ['Kopi order cancelled (K-096)', 'Sorry, your latte was cancelled. Tap to order something else.', '/', `order-${id}-cancelled`],
  ]);
});

test('edit alerts use the order subscription and open the queue without disclosing private details', async () => {
  const order = {
    id, number: 'K-007', status: 'preparing', pushSubscription: subscription,
    customer: { name: 'Alex', phone: samplePhone }, note: 'Admin only',
  };
  const repository = memoryRepository(order);
  const sent = [];
  const send = async (target, payload) => { sent.push({ target, payload: JSON.parse(payload) }); };
  assert.equal(await notifyOrderEdit({ ...order, pushSubscription: null }, repository, send), 'skipped');
  assert.equal(await notifyOrderEdit(order, repository, send), 'sent');
  assert.deepEqual(sent, [{
    target: subscription,
    payload: {
      title: 'Kopi order updated (K-007)',
      body: 'The shop changed your order. Tap to view it.',
      tag: `order-${id}-updated`,
      url: '/orders/',
      refresh: true,
    },
  }]);
});

test('removes expired subscriptions and rethrows other push errors', async () => {
  const ready = { id, status: 'ready', coffee: 'cortado', customer: { name: '' }, pushSubscription: subscription };
  const repository = memoryRepository(ready);
  const gone = async () => { throw Object.assign(new Error('Gone'), { statusCode: 410 }); };
  assert.equal(await notifyOrderStatus(ready, repository, gone), 'expired');
  assert.equal(repository.documents.get(id).pushSubscription, null);

  const failing = async () => { throw Object.assign(new Error('Unavailable'), { statusCode: 503 }); };
  await assert.rejects(notifyOrderStatus(ready, memoryRepository(ready), failing), /Unavailable/);
});

test('shows the coffee photo only in the ready notification', async () => {
  const photo = { id: 'fedcba98-7654-4321-8fed-cba987654321', takenAt: '2026-01-01T00:00:00.000Z' };
  const photoUrl = (photoId) => `https://api.example/api/photos/${photoId}.jpg`;
  const order = { id, status: 'ready', coffee: 'latte', customer: { name: 'Alex' }, photo, pushSubscription: subscription };
  const sent = [];
  const send = async (_target, payload) => { sent.push(JSON.parse(payload)); };
  const repository = memoryRepository(order);
  await notifyOrderStatus(order, repository, send, photoUrl);
  await notifyOrderStatus({ ...order, status: 'preparing' }, repository, send, photoUrl);
  await notifyOrderStatus({ ...order, photo: undefined }, repository, send, photoUrl);
  assert.deepEqual(sent.map((payload) => payload.image), [photoUrl(photo.id), undefined, undefined]);
});

test('requires a public key, private key, and subject to enable push', () => {
  const env = { WEB_PUSH_PUBLIC_KEY: 'public', WEB_PUSH_PRIVATE_KEY: 'private', WEB_PUSH_SUBJECT: 'https://kopi.example' };
  assert.deepEqual(pushConfig(env), { publicKey: 'public', privateKey: 'private', subject: 'https://kopi.example' });
  assert.equal(pushConfig({ ...env, WEB_PUSH_PRIVATE_KEY: ' ' }), null);
  assert.equal(pushConfig({}), null);
});
