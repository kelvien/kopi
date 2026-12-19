import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { runInNewContext } from 'node:vm';

// The app imports siblings without extensions (resolved by the bundler); resolve them as .js here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\/[^.]+$/.test(specifier) && context.parentURL?.includes('/app/')) {
      return nextResolve(`${specifier}.js`, context);
    }
    return nextResolve(specifier, context);
  },
});

const publicKey = 'BAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
const keyBytes = Uint8Array.from(Buffer.from(publicKey, 'base64url'));
process.env.NEXT_PUBLIC_API_BASE_URL = 'https://api.example.test/api';
process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY = publicKey;

const saved = [];
const storage = new Map();
const subscription = {
  options: { applicationServerKey: keyBytes.buffer },
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/browser', keys: { p256dh: 'p', auth: 'a' } }),
};
const registration = {
  pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription },
  update: async () => {},
};
globalThis.window = { PushManager: class {}, Notification: class {} };
globalThis.PushManager = window.PushManager;
globalThis.Notification = { permission: 'granted', requestPermission: async () => 'granted' };
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    userAgent: 'test',
    serviceWorker: { getRegistration: async () => registration, register: async () => {}, ready: Promise.resolve(registration) },
  },
});
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => { storage.set(key, String(value)); },
};
globalThis.fetch = async (url, init) => {
  assert.equal(url, 'https://api.example.test/api/orders/push-subscription');
  assert.equal(init.method, 'PUT');
  saved.push(JSON.parse(init.body));
  return new Response(null, { status: 204 });
};

const { adminOrderNotifications, enableOrderNotifications, orderNotificationSupport, resubscribeOrder } = await import('../app/order-notifications.js');

test('admin alerts use admin credentials without claiming the customer subscription', async (t) => {
  const admin = { phone: '+13333333333', passcode: 'admin-code' };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.example.test/api/manage/push-subscription');
    assert.equal(init.headers['X-Admin-Phone'], admin.phone);
    assert.equal(init.headers['X-Admin-Passcode'], admin.passcode);
    const body = JSON.parse(init.body);
    assert.deepEqual(body.subscription, subscription.toJSON());
    return Response.json({ enabled: body.action === 'enable' });
  });
  assert.equal(await adminOrderNotifications(admin, 'enable'), true);
  assert.equal(await resubscribeOrder({ ...admin, number: 'K-003' }), false);
  assert.equal(await adminOrderNotifications(admin, 'disable'), false);
});

test('a browser reuses its push subscription only for the customer who turned notifications on', async () => {
  const first = { number: 'K-001', phone: '+11111111111' };
  const next = { ...first, number: 'K-002' };
  const other = { number: null, phone: '+12222222222', passcode: 'code' };
  await enableOrderNotifications(first);
  assert.equal(await resubscribeOrder(next), true);
  // Another customer signing in on the same browser gets the button instead of the first customer's subscription.
  assert.equal(await resubscribeOrder(other), false);
  assert.equal(await resubscribeOrder({ ...other, phone: null }), false);
  // Once they turn notifications on themselves, the browser follows their orders, not the first customer's.
  await enableOrderNotifications(other);
  assert.equal(await resubscribeOrder({ ...first, number: 'K-003' }), false);
  assert.deepEqual(saved, [first, next, other].map((order) => ({ ...order, subscription: subscription.toJSON() })));
});

test('iPhone Safari is asked to add Kopi to the Home Screen, but the Home Screen app is not', () => {
  const { PushManager } = window;
  const original = navigator;
  try {
    delete window.PushManager;
    const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_1 like Mac OS X)' };
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: iphone });
    assert.equal(orderNotificationSupport(), 'ios-home-screen');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { ...iphone, standalone: true } });
    assert.equal(orderNotificationSupport(), 'ios-update');
  } finally {
    window.PushManager = PushManager;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: original });
  }
});

test('tapping an edit alert refreshes or opens the order queue without taking over another page', async () => {
  const origin = 'https://kopi.example.test';
  const handlers = new Map();
  const calls = [];
  const windows = [{ url: `${origin}/manage/`, focus: () => assert.fail('The Manage tab should not be focused.') }];
  let notification;
  const self = {
    location: { origin },
    addEventListener: (name, handler) => handlers.set(name, handler),
    registration: {
      async showNotification(_title, { data }) { notification = { data, close() {} }; },
    },
    clients: {
      matchAll: async () => windows,
      async openWindow(url) { calls.push(['open', url]); },
    },
  };
  runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL });
  const dispatch = async (name, event) => {
    let done;
    handlers.get(name)({ ...event, waitUntil(task) { done = task; } });
    await done;
  };
  await dispatch('push', { data: { json: () => ({ url: '/orders/', refresh: true }) } });
  await dispatch('notificationclick', { notification });
  windows.push({
    url: `${origin}/orders/`,
    async navigate(url) {
      calls.push(['reload', url]);
      return { async focus() { calls.push(['focus']); } };
    },
  });
  await dispatch('notificationclick', { notification });
  assert.deepEqual(calls, [['open', `${origin}/orders/`], ['reload', `${origin}/orders/`], ['focus']]);
});
