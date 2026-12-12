import { createHash, timingSafeEqual } from 'node:crypto';

export const orderStatuses = ['received', 'preparing', 'ready', 'picked-up', 'cancelled'];
export const minPasscodeLength = 32;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// ADMIN_PASSCODES holds one passcode per admin, separated by commas.
export function parsePasscodes(setting) {
  if (typeof setting !== 'string') return [];
  return setting.split(',').map((value) => value.trim()).filter((value) => value.length >= minPasscodeLength);
}

const digest = (value) => createHash('sha256').update(value).digest();

export function isAdmin(provided, passcodes) {
  if (typeof provided !== 'string' || !provided) return false;
  const candidate = digest(provided);
  // Compare against every passcode so timing doesn't reveal which one matched.
  return passcodes.reduce((match, passcode) => timingSafeEqual(candidate, digest(passcode)) || match, false);
}

export function adminOrder(order) {
  return {
    id: order.id,
    coffee: order.coffee,
    caffeine: order.caffeine,
    creamer: order.creamer === null ? null : {
      flavor: order.creamer.flavor,
      amount: order.creamer.amount,
    },
    name: order.customer?.name ?? '',
    phone: order.customer?.phone ?? '',
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt ?? null,
  };
}

export async function listOrders(repository) {
  const orders = await repository.listRecent();
  return { status: 200, jsonBody: { orders: orders.map(adminOrder) } };
}

export async function updateOrderStatus(id, body, repository) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  if (!body || typeof body !== 'object' || !orderStatuses.includes(body.status)) {
    return { status: 400, jsonBody: { error: `Status must be one of: ${orderStatuses.join(', ')}.` } };
  }
  const order = await repository.updateStatus(id.toLowerCase(), body.status, new Date().toISOString());
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}
