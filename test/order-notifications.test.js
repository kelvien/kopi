import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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
const ownSaved = [];
globalThis.fetch = async (url, init) => {
  const byId = String(url).match(/orders\/([^/]+)\/push-subscription/);
  if (byId) saved.push(byId[1]);
  else ownSaved.push(JSON.parse(init.body));
  return new Response(null, { status: 204 });
};

const { enableOrderNotifications, orderNotificationSupport, resubscribeOrder } = await import('../app/order-notifications.js');

test('a browser reuses its push subscription only for the customer who turned notifications on', async () => {
  await enableOrderNotifications({ id: 'order-a1', phone: '+11111111111' });
  assert.equal(await resubscribeOrder({ id: 'order-a2', phone: '+11111111111' }), true);
  // Another customer signing in on the same browser gets the button instead of the first customer's subscription.
  assert.equal(await resubscribeOrder({ id: 'order-b1', phone: '+12222222222' }), false);
  assert.equal(await resubscribeOrder({ id: 'order-b1', phone: null }), false);
  // Once they turn notifications on themselves, the browser follows their orders, not the first customer's.
  await enableOrderNotifications({ id: 'order-b1', phone: '+12222222222' });
  assert.equal(await resubscribeOrder({ id: 'order-a3', phone: '+11111111111' }), false);
  assert.deepEqual(saved, ['order-a1', 'order-a2', 'order-b1']);
});

test('an order placed in another browser is subscribed by phone and order number', async () => {
  // e.g. ordered in iPhone Safari, then opened Kopi from the Home Screen, which has no record of the order id.
  await enableOrderNotifications({ number: 'K-007', phone: '+13333333333', passcode: null });
  assert.equal(await resubscribeOrder({ number: null, phone: '+13333333333', passcode: 'code' }), true);
  assert.deepEqual(ownSaved.map(({ phone, passcode, number, subscription }) => [phone, passcode, number, subscription.endpoint]), [
    ['+13333333333', undefined, 'K-007', 'https://fcm.googleapis.com/fcm/send/browser'],
    ['+13333333333', 'code', null, 'https://fcm.googleapis.com/fcm/send/browser'],
  ]);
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
