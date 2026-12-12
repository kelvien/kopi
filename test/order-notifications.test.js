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
globalThis.fetch = async (url) => {
  saved.push(String(url).match(/orders\/([^/]+)\/push-subscription/)[1]);
  return new Response(null, { status: 204 });
};

const { enableOrderNotifications, resubscribeOrder } = await import('../app/order-notifications.js');

test('a browser reuses its push subscription only for the customer who turned notifications on', async () => {
  await enableOrderNotifications('order-a1', '+11111111111');
  assert.equal(await resubscribeOrder('order-a2', '+11111111111'), true);
  // Another customer signing in on the same browser gets the button instead of the first customer's subscription.
  assert.equal(await resubscribeOrder('order-b1', '+12222222222'), false);
  assert.equal(await resubscribeOrder('order-b1', null), false);
  // Once they turn notifications on themselves, the browser follows their orders, not the first customer's.
  await enableOrderNotifications('order-b1', '+12222222222');
  assert.equal(await resubscribeOrder('order-a3', '+11111111111'), false);
  assert.deepEqual(saved, ['order-a1', 'order-a2', 'order-b1']);
});
