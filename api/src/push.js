import webpush from 'web-push';
import { createHash } from 'node:crypto';
import { allowedPhonesId, customerForPhone, normalizePhone } from './allowed-phones.js';
import { adminCancellation } from './orders.js';

export const adminPushType = 'admin-push';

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

export async function manageAdminPush(body, adminPhone, settings) {
  const subscription = validateSubscription(body?.subscription);
  const phone = normalizePhone(adminPhone);
  if (!phone || !subscription || !['enable', 'disable', 'status'].includes(body.action)) {
    return { status: 400, jsonBody: { error: 'Choose a valid notification action and browser subscription.' } };
  }
  // One registration per browser, even if a different admin later enables it.
  const id = `${adminPushType}-${createHash('sha256').update(subscription.endpoint).digest('hex')}`;
  if (body.action === 'enable') {
    await settings.upsert({ id, type: adminPushType, phone, subscription });
    return { status: 200, jsonBody: { enabled: true } };
  }
  const existing = await settings.read(id);
  const enabled = existing?.phone === phone;
  if (enabled && body.action === 'disable') await settings.delete(id, existing._etag);
  return { status: 200, jsonBody: { enabled: enabled && body.action === 'status' } };
}

export async function notifyNewOrder(response, settings, send, warn) {
  if (!send || response.status !== 201) return;
  const { order } = response.jsonBody;
  const payload = JSON.stringify({
    title: 'New Kopi order',
    body: order.number ? `Order ${order.number} is waiting.` : 'A new order is waiting.',
    tag: `admin-order-${order.id}`,
    url: '/manage/',
  });
  try {
    const devices = await settings.listAdminPush();
    if (!devices.length) return;
    const members = await settings.read(allowedPhonesId);
    const results = await Promise.allSettled(devices.map(async ({ id, phone, subscription, _etag }) => {
      if (customerForPhone(phone, members)?.isAdmin) {
        try {
          await send(subscription, payload);
          return;
        } catch (error) {
          if (![404, 410].includes(error?.statusCode)) throw error;
        }
      }
      await settings.delete(id, _etag);
    }));
    for (const result of results) {
      if (result.status === 'rejected') warn(result.reason?.statusCode ?? 'internal');
    }
  } catch (error) {
    warn(error?.statusCode ?? 'internal');
  }
}

// Attaches a subscription to the caller's own order while it can still receive customer updates.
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
  if (!order || !['received', 'preparing', 'ready'].includes(order.status)) {
    return { status: 409, jsonBody: { error: 'This order has no more updates to notify. Refresh your order page.' } };
  }
  if (!(await repository.setPushSubscription(order.id, subscription))) {
    return { status: 409, jsonBody: { error: 'This order has no more updates to notify. Refresh your order page.' } };
  }
  return { status: 204 };
}

// Customers are notified when their order starts being prepared, when it's ready, and when the shop cancels it.
const statusMessages = {
  preparing: {
    title: 'Preparing your Kopi',
    body: (name, coffee) => (name ? `${name}, your ${coffee} is being prepared.` : `Your ${coffee} is being prepared.`),
  },
  ready: {
    title: 'Kopi is ready!',
    body: (name, coffee) => (name ? `${name}, your ${coffee} is ready for pickup.` : `Your ${coffee} is ready for pickup.`),
  },
  cancelled: {
    title: 'Kopi order cancelled',
    body: (name, coffee, order) => {
      const reason = adminCancellation(order)?.reason;
      const ending = reason ? `: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}` : '.';
      return `Sorry${name ? ` ${name}` : ''}, your ${coffee} was cancelled${ending} Tap to order something else.`;
    },
    // The ordering page explains the cancellation and lets the customer order again.
    url: '/',
  },
};

// Returns the notification for the order's current status, or null when that status doesn't notify.
// photoUrl(id) gives the public URL of a coffee photo; the ready notification shows it when there is one.
export function statusNotification(order, photoUrl) {
  const message = statusMessages[order?.status];
  // A customer who cancelled their own order already knows.
  if (!message || (order.status === 'cancelled' && !adminCancellation(order))) return null;
  const coffee = [caffeineLabels[order.caffeine], coffees.has(order.coffee) ? order.coffee : 'coffee']
    .filter(Boolean)
    .join(' ');
  return {
    title: order.number ? `${message.title} (${order.number})` : message.title,
    body: message.body(order.customer?.name, coffee, order),
    // One tag per order and status: "being prepared" and "ready" both stay in Notification Center,
    // and a repeated status replaces its own earlier notification.
    tag: `order-${order.id}-${order.status}`,
    url: message.url ?? '/orders/',
    ...(order.status === 'ready' && order.photo?.id && photoUrl && { image: photoUrl(order.photo.id) }),
  };
}

export function notifyOrderStatus(order, repository, send, photoUrl) {
  return sendCustomerNotification(order, statusNotification(order, photoUrl), repository, send);
}

export function notifyOrderEdit(order, repository, send) {
  return sendCustomerNotification(order, {
    title: order.number ? `Kopi order updated (${order.number})` : 'Kopi order updated',
    body: 'The shop changed your order. Tap to view it.',
    tag: `order-${order.id}-updated`,
    url: '/orders/',
    refresh: true,
  }, repository, send);
}

// A subscription the push service no longer accepts is removed.
async function sendCustomerNotification(order, notification, repository, send) {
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
