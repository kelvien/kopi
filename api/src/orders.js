import { normalizePhone } from './allowed-phones.js';

const coffees = new Set(['latte', 'cortado']);
const flavors = new Set(['brown-sugar', 'cinnamon-coffee-cake', 'gingerbread']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  const phone = normalizePhone(body.phone);
  if (!phone) {
    return { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' };
  }
  if (body.creamer !== null && (
    !body.creamer || typeof body.creamer !== 'object' || Array.isArray(body.creamer)
    || !flavors.has(body.creamer.flavor) || ![25, 50, 75, 100].includes(body.creamer.amount)
  )) {
    return { error: 'Choose a valid creamer flavor and amount, or no creamer.' };
  }
  return {
    value: {
      id: body.requestId.toLowerCase(),
      coffee: body.coffee,
      caffeine: body.caffeine,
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
    creamer: order.creamer === null ? null : {
      flavor: order.creamer.flavor,
      amount: order.creamer.amount,
    },
    status: order.status,
    createdAt: order.createdAt,
  };
}

function sameRequest(existing, incoming) {
  return existing.coffee === incoming.coffee
    && existing.caffeine === incoming.caffeine
    && (existing.creamer?.flavor ?? null) === (incoming.creamer?.flavor ?? null)
    && (existing.creamer?.amount ?? null) === (incoming.creamer?.amount ?? null)
    && existing.customer.phone === incoming.customer.phone;
}

// loadBeans(caffeine) returns { beans, halfCaffBlend? } for that level, or null when today's beans don't cover it.
export async function createOrder(body, repository, findCustomer, loadBeans = async () => ({ beans: {} })) {
  const { value, error } = validateOrder(body);
  if (error) return { status: 400, jsonBody: { error } };
  const customer = await findCustomer(value.phone);
  if (!customer) {
    return { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
  }
  const selection = await loadBeans(value.caffeine);
  if (!selection) {
    return { status: 400, jsonBody: { error: "That caffeine level isn't available with today's beans." } };
  }

  const createdAt = new Date().toISOString();
  const { phone, ...details } = value;
  const order = {
    ...details,
    customer,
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
    if (error.code !== 409) throw error;
    // A retry after a lost response must not create another order.
    const existing = await repository.read(order.id);
    if (!sameRequest(existing, order)) {
      return { status: 409, jsonBody: { error: 'This request ID was already used for a different order.' } };
    }
    return { status: 200, jsonBody: { order: publicOrder(existing) } };
  }
}

