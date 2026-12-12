import webpush from 'web-push';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const base64url = /^[A-Za-z0-9_-]+={0,2}$/;
// The API only sends to browser push services, never to arbitrary URLs.
const pushServiceHosts = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
];
const coffees = new Set(['latte', 'cortado']);

function isPushServiceHost(hostname) {
  return pushServiceHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export function validateSubscription(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { endpoint, keys } = body;
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !isPushServiceHost(url.hostname)) {
    return null;
  }
  if (!keys || typeof keys !== 'object') return null;
  const { p256dh, auth } = keys;
  if (typeof p256dh !== 'string' || p256dh.length > 128 || !base64url.test(p256dh)) return null;
  if (typeof auth !== 'string' || auth.length > 64 || !base64url.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

export async function saveOrderSubscription(id, body, repository) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  const subscription = validateSubscription(body);
  if (!subscription) {
    return { status: 400, jsonBody: { error: 'A valid browser push subscription is required.' } };
  }
  const order = await repository.setPushSubscription(id.toLowerCase(), subscription);
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  return { status: 204 };
}

export function readyNotification(order) {
  const coffee = coffees.has(order.coffee) ? order.coffee : 'coffee';
  const name = order.customer?.name;
  return {
    title: 'Your coffee is ready ☕',
    body: name ? `${name}, your ${coffee} is ready for pickup.` : `Your ${coffee} is ready for pickup.`,
    tag: `order-${order.id}`,
    url: '/order/',
  };
}

// Sends only for orders now marked ready; a subscription the push service no longer accepts is removed.
export async function notifyOrderReady(order, repository, send) {
  if (order?.status !== 'ready' || !order.pushSubscription) return 'skipped';
  try {
    await send(order.pushSubscription, JSON.stringify(readyNotification(order)));
    return 'sent';
  } catch (error) {
    if (error?.statusCode === 404 || error?.statusCode === 410) {
      await repository.clearPushSubscription(order.id);
      return 'expired';
    }
    throw error;
  }
}

export function pushConfig(env) {
  const publicKey = env.WEB_PUSH_PUBLIC_KEY?.trim();
  const privateKey = env.WEB_PUSH_PRIVATE_KEY?.trim();
  const subject = env.WEB_PUSH_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function pushSender(config) {
  if (!config) return null;
  return (subscription, payload) => webpush.sendNotification(subscription, payload, {
    vapidDetails: config,
    TTL: 60 * 60,
    urgency: 'high',
    timeout: 10000,
  });
}
