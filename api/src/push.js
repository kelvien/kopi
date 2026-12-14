import webpush from 'web-push';
import { normalizePhone } from './allowed-phones.js';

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
const caffeineLabels = { 0: 'decaf', 1: 'half-caffeinated' };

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

// Attaches a subscription to the caller's own order that hasn't been notified as ready yet. Used when the
// order wasn't placed in this browser, e.g. an iPhone customer who ordered in Safari, then opened Kopi from
// the Home Screen (the only place iOS offers web push).
export async function saveOwnOrderSubscription(body, repository, findCustomer) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, jsonBody: { error: 'A valid browser push subscription is required.' } };
  }
  const phone = normalizePhone(body.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } };
  }
  if (body.number !== null && (typeof body.number !== 'string' || !/^K-\d{3,}$/.test(body.number))) {
    return { status: 400, jsonBody: { error: 'Choose a valid order number.' } };
  }
  const subscription = validateSubscription(body.subscription);
  if (!subscription) {
    return { status: 400, jsonBody: { error: 'A valid browser push subscription is required.' } };
  }
  if (!(await findCustomer(phone))) {
    return { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
  }
  const order = await repository.findCustomerOrder(phone, body.number);
  if (!order || !['received', 'preparing'].includes(order.status)) {
    return { status: 409, jsonBody: { error: 'This order has no more updates to notify. Refresh your order page.' } };
  }
  if (!(await repository.setPushSubscription(order.id, subscription))) {
    return { status: 409, jsonBody: { error: 'This order has no more updates to notify. Refresh your order page.' } };
  }
  return { status: 204 };
}

// Customers are notified when their order starts being prepared and when it's ready.
const statusMessages = {
  preparing: {
    title: 'Preparing your Kopi',
    body: (name, coffee) => (name ? `${name}, your ${coffee} is being prepared.` : `Your ${coffee} is being prepared.`),
  },
  ready: {
    title: 'Kopi is ready!',
    body: (name, coffee) => (name ? `${name}, your ${coffee} is ready for pickup.` : `Your ${coffee} is ready for pickup.`),
  },
};

// Returns the notification for the order's current status, or null when that status doesn't notify.
// photoUrl(id) gives the public URL of a coffee photo; the ready notification shows it when there is one.
export function statusNotification(order, photoUrl) {
  const message = statusMessages[order?.status];
  if (!message) return null;
  const coffee = [caffeineLabels[order.caffeine], coffees.has(order.coffee) ? order.coffee : 'coffee']
    .filter(Boolean)
    .join(' ');
  return {
    title: order.number ? `${message.title} (${order.number})` : message.title,
    body: message.body(order.customer?.name, coffee),
    // One tag per order and status: "being prepared" and "ready" both stay in Notification Center,
    // and a repeated status replaces its own earlier notification.
    tag: `order-${order.id}-${order.status}`,
    url: '/orders/',
    ...(order.status === 'ready' && order.photo?.id && photoUrl && { image: photoUrl(order.photo.id) }),
  };
}

// A subscription the push service no longer accepts is removed.
export async function notifyOrderStatus(order, repository, send, photoUrl) {
  const notification = statusNotification(order, photoUrl);
  if (!notification || !order.pushSubscription) return 'skipped';
  try {
    await send(order.pushSubscription, JSON.stringify(notification));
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
