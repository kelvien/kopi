import { normalizePhone } from './allowed-phones.js';
import { isCreamerId, publicOrderCreamer } from './creamers.js';
import { canPlaceOrder, shopClosedMessage, shopTimeZone } from './shop.js';

const coffees = new Set(['latte', 'cortado']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const activeStatuses = ['received', 'preparing', 'ready'];
const shopClosed = { status: 409, jsonBody: { error: shopClosedMessage } };
export const maxCustomerNoteLength = 500;
export const orderCounterId = 'order-counter';

// The calendar date in the shop's timezone, as YYYY-MM-DD.
export function businessDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: shopTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export const formatOrderNumber = (sequence) => `K-${String(sequence).padStart(3, '0')}`;

// Allocates the next daily number (K-001, K-002, ...) from a counter document, retrying on concurrent updates.
export async function nextOrderNumber(repository, now = new Date()) {
  const date = businessDate(now);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const existing = await repository.read(orderCounterId);
    const sequence = existing?.date === date && Number.isInteger(existing.last) ? existing.last + 1 : 1;
    const counter = { id: orderCounterId, date, last: sequence };
    try {
      if (existing) await repository.replace(counter, existing._etag);
      else await repository.create(counter);
      return formatOrderNumber(sequence);
    } catch (error) {
      if (error.code !== 409 && error.code !== 412) throw error;
      // Jittered backoff so simultaneous orders don't keep colliding.
      await new Promise((resolve) => { setTimeout(resolve, Math.random() * 25 * (attempt + 1)); });
    }
  }
  throw new Error('Could not allocate an order number.');
}

export function validateOrder(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'An order object is required.' };
  }
  if (typeof body.requestId !== 'string' || !uuid.test(body.requestId)) {
    return { error: 'A UUID v4 requestId is required.' };
  }
  if (!coffees.has(body.coffee) || ![0, 1, 2].includes(body.caffeine)) {
    return { error: 'Choose a valid coffee and caffeine level.' };
  }
  if (body.acceptClosedShop !== undefined && typeof body.acceptClosedShop !== 'boolean') {
    return { error: 'Closed-shop acknowledgement must be true or false.' };
  }
  let beanIds;
  if (body.beanIds !== undefined) {
    if (!body.beanIds || typeof body.beanIds !== 'object' || Array.isArray(body.beanIds)) {
      return { error: 'Choose valid coffee beans.' };
    }
    const expectedTypes = body.caffeine === 0 ? ['decaf'] : body.caffeine === 1 ? ['caffeinated', 'decaf'] : ['caffeinated'];
    beanIds = {};
    for (const [type, id] of Object.entries(body.beanIds)) {
      if (!expectedTypes.includes(type) || typeof id !== 'string' || !id.trim() || id.length > 255) {
        return { error: 'Choose valid coffee beans.' };
      }
      beanIds[type] = id;
    }
  }
  const phone = normalizePhone(body.phone);
  if (!phone) {
    return { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' };
  }
  if (body.creamer !== null && (
    !body.creamer || typeof body.creamer !== 'object' || Array.isArray(body.creamer)
    || !isCreamerId(body.creamer.flavor)
    || ![25, 50, 75, 100].includes(body.creamer.amount)
  )) {
    return { error: 'Choose a valid creamer flavor and amount, or no creamer.' };
  }
  return {
    value: {
      id: body.requestId.toLowerCase(),
      coffee: body.coffee,
      caffeine: body.caffeine,
      ...(beanIds && { beanIds }),
      creamer: body.creamer === null ? null : {
        flavor: body.creamer.flavor,
        amount: body.creamer.amount,
      },
      phone,
    },
  };
}

// Keep this allowlist independent of database fields, including future notification metadata.
export function publicOrder(order) {
  return {
    id: order.id,
    coffee: order.coffee,
    caffeine: order.caffeine,
    creamer: publicOrderCreamer(order.creamer),
    status: order.status,
    createdAt: order.createdAt,
    number: order.number ?? null,
  };
}

export function customerBeanNames(order) {
  const beans = order.beans && typeof order.beans === 'object'
    ? Object.values(order.beans)
    : [order.bean, order.bean?.decafBean];
  return [...new Set(beans.map((bean) => bean?.name).filter((name) => typeof name === 'string' && name))];
}

export function publicCustomerOrder(order) {
  return {
    number: order.number ?? null,
    coffee: order.coffee,
    caffeine: order.caffeine,
    creamer: publicOrderCreamer(order.creamer),
    status: order.status,
    createdAt: order.createdAt,
    beans: customerBeanNames(order),
    statusHistory: Array.isArray(order.statusHistory)
      ? order.statusHistory
        .filter((entry) => typeof entry?.status === 'string' && typeof entry?.at === 'string')
        .map(({ status, at }) => ({ status, at }))
      : [],
    customerNote: typeof order.customerNote === 'string' ? order.customerNote : null,
  };
}

// The order's latest status change when it is an admin cancellation, with its reason (or null).
export function adminCancellation(order) {
  const latest = Array.isArray(order?.statusHistory) ? order.statusHistory.at(-1) : undefined;
  if (order?.status !== 'cancelled' || latest?.status !== 'cancelled' || latest.by !== 'admin') return null;
  return { at: latest.at, reason: typeof latest.reason === 'string' && latest.reason ? latest.reason : null };
}

// An admin cancellation the customer hasn't dismissed yet. cancellationSeenAt holds the time of the
// cancellation they dismissed, so a later cancellation of the same reopened order shows again.
function unseenAdminCancellation(order) {
  const cancellation = adminCancellation(order);
  return cancellation && order.cancellationSeenAt !== cancellation.at ? cancellation : null;
}

// Tells a customer without an order in progress that the shop cancelled their latest order, until they dismiss it.
function cancelledOrderNotice(order) {
  const cancellation = unseenAdminCancellation(order);
  if (!cancellation) return null;
  return {
    number: order.number ?? null,
    coffee: order.coffee,
    caffeine: order.caffeine,
    creamer: publicOrderCreamer(order.creamer),
    cancelledAt: cancellation.at,
    reason: cancellation.reason,
  };
}

export function maskName(name) {
  const characters = Array.from(typeof name === 'string' ? name.trim() : '');
  if (characters.length <= 4) {
    return characters.slice(0, -2).join('') + '*'.repeat(Math.min(2, characters.length));
  }
  return characters.map((character, index) => (index < characters.length - 3 ? '*' : character)).join('');
}

export async function listActiveOrders(body, repository, findCustomer) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } };
  }
  if (!(await findCustomer(phone))) {
    return { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
  }
  const orders = await repository.listActive();
  const fifo = orders
    .filter((order) => activeStatuses.includes(order.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const customerOrder = await repository.findCustomerOrder(phone);
  const canSeeQueue = fifo.some((order) => order.customer?.phone === phone);
  const cancelledOrder = customerOrder
    ? null
    : cancelledOrderNotice(await repository.findLatestCustomerOrder?.(phone));
  return {
    status: 200,
    jsonBody: {
      // Only customers with an order in progress can see the queue; picked-up customers only see their receipt.
      orders: (canSeeQueue ? fifo : []).map((order) => ({
        number: order.number ?? null,
        // Customers see their own name in full; everyone else's stays masked.
        name: order.customer?.phone === phone ? order.customer?.name ?? '' : maskName(order.customer?.name),
        coffee: order.coffee,
        caffeine: order.caffeine,
        creamer: publicOrderCreamer(order.creamer),
        status: order.status,
        createdAt: order.createdAt,
        mine: order.customer?.phone === phone,
      })),
      customerOrder: customerOrder ? publicCustomerOrder(customerOrder) : null,
      ...(cancelledOrder && { cancelledOrder }),
    },
  };
}

const unavailableCustomerOrder = {
  status: 409,
  jsonBody: { error: 'This picked-up order is no longer available. Refresh your order page.' },
};

async function findOwnPickedUpOrder(body, repository, findCustomer) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { response: { status: 400, jsonBody: { error: 'An order object is required.' } } };
  }
  const phone = normalizePhone(body.phone);
  if (!phone) {
    return { response: { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } } };
  }
  if (body.number !== null && (typeof body.number !== 'string' || !/^K-\d{3,}$/.test(body.number))) {
    return { response: { status: 400, jsonBody: { error: 'Choose a valid order number.' } } };
  }
  if (!(await findCustomer(phone))) {
    return { response: { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } } };
  }
  const order = await repository.findCustomerOrder(phone, body.number);
  if (!order || order.status !== 'picked-up' || order.isCompleted === true) {
    return { response: unavailableCustomerOrder };
  }
  return { phone, order };
}

export async function updateOwnCustomerNote(body, repository, findCustomer, now = new Date()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || !Object.hasOwn(body, 'customerNote')
    || (body.customerNote !== null && typeof body.customerNote !== 'string')) {
    return { status: 400, jsonBody: { error: 'The customer note must be text.' } };
  }
  const note = body.customerNote?.trim() || null;
  if (note && note.length > maxCustomerNoteLength) {
    return { status: 400, jsonBody: { error: `The customer note can be at most ${maxCustomerNoteLength} characters.` } };
  }
  const target = await findOwnPickedUpOrder(body, repository, findCustomer);
  if (target.response) return target.response;
  const updated = await repository.setCustomerNote(target.order.id, target.phone, note, now.toISOString());
  if (!updated) return unavailableCustomerOrder;
  return { status: 200, jsonBody: { order: publicCustomerOrder(updated) } };
}

export async function completeOwnOrder(body, repository, findCustomer, now = new Date()) {
  const target = await findOwnPickedUpOrder(body, repository, findCustomer);
  if (target.response) return target.response;
  let completed;
  try {
    completed = await repository.completeOrder(target.order.id, now.toISOString(), 'customer', target.phone);
  } catch (error) {
    if (error.code !== 412) throw error;
    return unavailableCustomerOrder;
  }
  if (!completed) return unavailableCustomerOrder;
  return { status: 200, jsonBody: { completed: true } };
}

// Records that the customer dismissed the notice about the shop cancelling their latest order.
// number is the order number from that notice (null for orders placed before numbering).
export async function dismissOwnCancellation(body, repository, findCustomer) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, jsonBody: { error: 'An order object is required.' } };
  }
  const phone = normalizePhone(body.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } };
  }
  if (body.number !== null && (typeof body.number !== 'string' || !/^K-\d{3,}$/.test(body.number))) {
    return { status: 400, jsonBody: { error: 'Choose a valid order number.' } };
  }
  if (!(await findCustomer(phone))) {
    return { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
  }
  const order = await repository.findLatestCustomerOrder(phone);
  const cancellation = unseenAdminCancellation(order);
  // Already dismissed, or replaced by a newer order: nothing left to show.
  if (!cancellation || (order.number ?? null) !== body.number) return { status: 200, jsonBody: { dismissed: true } };
  // Conditional on the order still being cancelled, so a reopen that lands first keeps its notice state.
  await repository.dismissCancellation(order.id, cancellation.at);
  return { status: 200, jsonBody: { dismissed: true } };
}

const cancelNotPossible = {
  status: 409,
  jsonBody: { error: 'This order can no longer be cancelled. It may have been picked up or cancelled already.' },
};

// Cosmos patch condition for a customer cancellation: only an order that hasn't been picked up or cancelled changes.
export const cancelCondition = `FROM c WHERE c.status IN (${activeStatuses.map((status) => `'${status}'`).join(', ')})`;

// Lets a customer cancel their own order before pickup. The phone comes from their cookie, like the queue.
// number is the order number on their own queue row (null for orders placed before numbering), so a stale
// page can't cancel a newer order. The private order ID is never sent to or accepted from the customer.
export async function cancelOwnOrder(body, repository, findCustomer, now = new Date()) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } };
  }
  if (body.number !== null && (typeof body.number !== 'string' || !/^K-\d{3,}$/.test(body.number))) {
    return { status: 400, jsonBody: { error: 'Choose the order to cancel.' } };
  }
  if (!(await findCustomer(phone))) {
    return { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
  }
  const matches = (await repository.listActiveForPhone(phone))
    .filter((order) => activeStatuses.includes(order.status) && (order.number ?? null) === body.number);
  if (matches.length !== 1) return cancelNotPossible;
  // Conditional on the order still being in progress, so a pickup or cancellation that lands first wins.
  const cancelled = await repository.cancel(matches[0].id, now.toISOString());
  if (!cancelled) return cancelNotPossible;
  return { status: 200, jsonBody: { cancelled: true, number: cancelled.number ?? null } };
}

function sameRequest(existing, incoming) {
  const beansMatch = !incoming.beanIds || Object.entries(incoming.beanIds)
    .every(([type, id]) => existing.beans?.[type]?.id === id);
  return beansMatch
    && existing.coffee === incoming.coffee
    && existing.caffeine === incoming.caffeine
    && (existing.creamer?.flavor ?? null) === (incoming.creamer?.flavor ?? null)
    && (existing.creamer?.amount ?? null) === (incoming.creamer?.amount ?? null)
    && existing.customer.phone === incoming.customer.phone;
}

const inProgress = {
  status: 409,
  jsonBody: { error: 'You already have an order in progress. After pickup, complete your receipt before placing another order.' },
};

// Each customer has one lock document naming the order that holds their slot. ':' and '+' never appear in bean ids.
export const orderLockPrefix = 'active-order:';
export const orderLockId = (phone) => `${orderLockPrefix}${phone}`;
// A lock whose order was never saved (for example, the request crashed) frees up after this long.
export const orderLockStaleMs = 2 * 60 * 1000;

async function releaseLock(locks, lock) {
  try {
    await locks.delete(lock.id, lock._etag);
  } catch (error) {
    if (error.code !== 404 && error.code !== 412) throw error;
  }
}

// Atomically reserves the customer's single order slot for orderId. Creating or conditionally replacing
// the lock document is atomic, so concurrent orders with different request IDs can't both get the slot.
// Returns { lock } when this request now holds it, { shared: true } when it already belongs to the same
// request (a concurrent retry), or { busy: true } while another order holds it.
async function claimOrderSlot(phone, orderId, locks, orders, now) {
  const id = orderLockId(phone);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const claim = { id, orderId, at: now.toISOString() };
    const existing = await locks.read(id);
    try {
      if (!existing) {
        await locks.create(claim);
        return { lock: await locks.read(id) };
      }
      if (existing.orderId === orderId) return { shared: true };
      const holder = await orders.read(existing.orderId);
      const holderActive = holder && (
        activeStatuses.includes(holder.status)
        || (holder.status === 'picked-up' && holder.isCompleted !== true)
      );
      const unsavedAndStale = !holder && now - Date.parse(existing.at) > orderLockStaleMs;
      if (holderActive || (!holder && !unsavedAndStale)) return { busy: true };
      await locks.replace(claim, existing._etag);
      return { lock: await locks.read(id) };
    } catch (error) {
      // Another request created or took over the lock first; look again.
      if (error.code !== 409 && error.code !== 412) throw error;
    }
  }
  return { busy: true };
}

// loadBeans(caffeine) returns { beans, halfCaffBlend? } for that level, or null when today's beans don't cover it.
// nextNumber() returns the order's daily number, such as K-001.
// locks is a repository (create/read/replace/delete with etags) that holds each customer's order lock.
// loadCreamer(id) returns an available flavor snapshot, or null when it cannot be ordered.
export async function createOrder(
  body,
  repository,
  findCustomer,
  loadBeans = async () => ({ beans: {} }),
  nextNumber = async () => null,
  { locks, settings } = {},
  now = new Date(),
  loadCreamer = async () => null,
) {
  const { value, error } = validateOrder(body);
  if (error) return { status: 400, jsonBody: { error } };
  if (!locks || !settings) throw new Error('createOrder needs lock and settings repositories.');
  const customer = await findCustomer(value.phone);
  if (!customer) {
    return { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
  }
  // A retry after a lost response returns the stored order instead of tripping the in-progress check.
  const previous = await repository.read(value.id);
  if (previous) return retryResponse(previous, { ...value, customer });
  const acceptsClosure = body.acceptClosedShop === true;
  if (!(await canPlaceOrder(settings, acceptsClosure))) return shopClosed;
  const slot = await claimOrderSlot(value.phone, value.id, locks, repository, now);
  if (slot.busy) return inProgress;
  const giveUp = async () => { if (slot.lock) await releaseLock(locks, slot.lock); };
  // Orders saved before locks existed (or reopened by an admin) aren't named by the lock.
  if (await repository.hasActiveOrder(value.phone)) {
    const saved = await repository.read(value.id);
    if (saved) return retryResponse(saved, { ...value, customer });
    await giveUp();
    return inProgress;
  }
  let selection;
  let creamer;
  let acceptingOrders;
  try {
    selection = await loadBeans(value.caffeine, value.beanIds);
    creamer = value.creamer ? await loadCreamer(value.creamer.flavor) : null;
    acceptingOrders = await canPlaceOrder(settings, acceptsClosure);
  } catch (loadError) {
    await giveUp();
    throw loadError;
  }
  if (!selection) {
    await giveUp();
    return { status: 400, jsonBody: { error: "That caffeine level isn't available with today's beans." } };
  }
  if (value.creamer && !creamer) {
    await giveUp();
    return { status: 400, jsonBody: { error: 'That creamer flavor is no longer available. Refresh and choose an available flavor.' } };
  }
  if (!acceptingOrders) {
    await giveUp();
    return shopClosed;
  }

  const createdAt = now.toISOString();
  const { phone, beanIds, ...details } = value;
  let number;
  try {
    number = await nextNumber();
  } catch (numberError) {
    await giveUp();
    throw numberError;
  }
  const order = {
    ...details,
    creamer: creamer ? { ...creamer, amount: value.creamer.amount } : null,
    number,
    customer,
    customerNote: null,
    isCompleted: false,
    beans: selection.beans,
    ...(selection.halfCaffBlend && { halfCaffBlend: selection.halfCaffBlend }),
    status: 'received',
    createdAt,
    statusHistory: [{ status: 'received', at: createdAt }],
  };
  try {
    await repository.create(order);
    return { status: 201, jsonBody: { order: publicOrder(order) } };
  } catch (error) {
    // The lock stays on this request ID: a failed write may still have saved the order, and the
    // client retries with the same ID, which reuses the lock. An unsaved lock goes stale on its own.
    if (error.code !== 409) throw error;
    return retryResponse(await repository.read(order.id), order);
  }
}

function retryResponse(existing, incoming) {
  if (!sameRequest(existing, incoming)) {
    return { status: 409, jsonBody: { error: 'This request ID was already used for a different order.' } };
  }
  return { status: 200, jsonBody: { order: publicOrder(existing) } };
}

