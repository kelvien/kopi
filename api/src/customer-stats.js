import { isDeepStrictEqual } from 'node:util';
import { normalizePhone } from './allowed-phones.js';
import { creamerType, publicCreamer } from './creamers.js';
import { businessDate, customerBeanNames } from './orders.js';

export const customerStatsType = 'customer-stats';
export const customerStatsId = (phone, year) => `${customerStatsType}:${phone}:${year}`;
// The 1st of each month at 12:05 a.m. in New York (EST).
export const customerStatsSchedule = '0 5 5 1 * *';

export function statsEntry(order, flavorNames = new Map()) {
  const outcome = order.status;
  if (outcome !== 'picked-up' && outcome !== 'cancelled') return null;
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const at = (status) => history.findLast((event) => event?.status === status)?.at ?? null;
  const creamer = order.creamer;
  return {
    outcome,
    coffee: order.coffee,
    caffeine: order.caffeine,
    creamer: creamer ? {
      flavor: creamer.name ?? flavorNames.get(creamer.flavor) ?? creamer.flavor,
      amount: creamer.amount,
    } : null,
    beans: customerBeanNames(order),
    createdAt: order.createdAt,
    preparingAt: at('preparing'),
    readyAt: at('ready'),
    ...(outcome === 'picked-up' ? { pickedUpAt: at(outcome) } : { cancelledAt: at(outcome) }),
  };
}

export async function loadFlavorNames(menu) {
  const { resources } = await menu.items.query({
    query: 'SELECT * FROM c WHERE c.type = @type',
    parameters: [{ name: '@type', value: creamerType }],
  }).fetchAll();
  return new Map(resources.map(publicCreamer).filter(Boolean).map(({ id, flavor }) => [id, flavor]));
}

export async function readDocument(container, id) {
  try {
    return (await container.item(id, id).read()).resource;
  } catch (error) {
    if (error.code !== 404) throw error;
    return undefined;
  }
}

export const ifMatch = (etag) => ({ accessCondition: { type: 'IfMatch', condition: etag } });

// The order counter and order locks don't have UUIDs.
const orderId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function upsertStatsEntry(stats, order, { flavorNames, readOrder } = {}) {
  if (!orderId.test(order?.id)) return false;
  const phone = normalizePhone(order.customer?.phone);
  const created = new Date(order.createdAt);
  if (!phone || typeof order.createdAt !== 'string' || !Number.isFinite(created.getTime())) {
    throw new Error('Cannot project an order without a valid customer phone and creation date.');
  }
  const year = Number(businessDate(created).slice(0, 4));
  const id = customerStatsId(phone, year);
  let wrote = false;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const existing = await readDocument(stats, id);
    // Read the source after the projection so a conflicting newer write forces a fresh retry.
    const source = readOrder ? await readOrder(order.id) : order;
    const entry = source ? statsEntry(source, flavorNames) : null;
    const previous = existing?.orders[order.id];
    if (entry?.creamer && previous?.creamer && !source.creamer.name) {
      entry.creamer.flavor = previous.creamer.flavor;
    }
    if (entry ? isDeepStrictEqual(entry, previous) : !previous) return wrote;
    const entries = { ...existing?.orders };
    if (entry) entries[order.id] = entry;
    else delete entries[order.id];
    try {
      if (existing) {
        await stats.item(id, id).replace({ ...existing, orders: entries }, ifMatch(existing._etag));
      } else {
        await stats.items.create({ id, type: customerStatsType, phone, year, orders: entries });
      }
    } catch (error) {
      if (![409, 412].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 10 * (attempt + 1)));
      continue;
    }
    wrote = true;
    // A reopen that sees no entry can finish without writing while a pickup is still being projected.
    if (!readOrder || (await readOrder(order.id))?._etag === source?._etag) return true;
  }
  throw new Error('Customer stats update exceeded its conflict retry limit.');
}

export async function rebuildCustomerStats(orders, menu, stats) {
  const flavorNames = await loadFlavorNames(menu);
  let scanned = 0;
  let updated = 0;
  const pages = orders.items.query('SELECT c.id, c.customer, c.createdAt FROM c', { maxItemCount: 100 });
  for await (const { resources } of pages.getAsyncIterator()) {
    for (const order of resources) {
      scanned += 1;
      if (await upsertStatsEntry(stats, order, { flavorNames, readOrder: (id) => readDocument(orders, id) })) {
        updated += 1;
      }
    }
  }
  return { scanned, updated };
}
