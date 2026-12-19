import { beanInitialGrindSize, beanType, blendId, blendInitialGrindSize, blendType, grindSize } from './beans.js';
import { isCreamerId, publicOrderCreamer } from './creamers.js';
import { originalGrinder, readGrinders, resolveGrinder, unknownGrinder } from './grinders.js';
import { adminCancellation } from './orders.js';

export const orderStatuses = ['received', 'preparing', 'ready', 'picked-up', 'cancelled'];
export const maxNoteLength = 500;
export const maxCancelReasonLength = 200;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const shotResults = new Set(['good', 'too-fast', 'too-slow']);
const minShotScore = -5;
const maxShotScore = 5;
const coffees = new Set(['latte', 'cortado']);
const caffeineBeanTypes = {
  0: ['decaf'],
  1: ['caffeinated', 'decaf'],
  2: ['caffeinated'],
};
const creamerAmounts = new Set([25, 50, 75, 100]);
const invalidShotScore = {
  status: 400, jsonBody: { error: 'Shot quality must be a whole number from -5 to 5.' },
};
const invalidGrindSize = {
  status: 400, jsonBody: { error: 'The grind size must be a number or text of at most 40 characters.' },
};
export const maxShotSeconds = 600;
const orderNotFound = { status: 404, jsonBody: { error: 'Order not found.' } };
const orderChanged = {
  status: 409,
  jsonBody: { error: 'This order changed since you loaded it. Refresh and try again.' },
};
const orderCompleted = {
  status: 409,
  jsonBody: { error: 'Completed orders cannot be changed or cancelled.' },
};
const grindLocked = {
  status: 409,
  jsonBody: { error: 'Grind records cannot be edited on cancelled orders.' },
};

// Time from the most recent move into "preparing" to the "ready" that followed it.
export function prepDurationMs(order) {
  if (!['ready', 'picked-up'].includes(order.status) || !Array.isArray(order.statusHistory)) return null;
  const history = order.statusHistory;
  let readyIndex = -1;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i]?.status === 'ready') { readyIndex = i; break; }
  }
  for (let i = readyIndex - 1; i >= 0; i -= 1) {
    if (history[i]?.status === 'preparing') {
      const ms = Date.parse(history[readyIndex].at) - Date.parse(history[i].at);
      return Number.isFinite(ms) && ms >= 0 ? ms : null;
    }
  }
  return null;
}


// Orders saved before bean types stored one "bean" with all three grind sizes.
const legacyGrindKeys = ['decafGrindSize', 'halfCaffGrindSize', 'fullCaffGrindSize'];

// Orders store { caffeinated, decaf } beans; orders placed before bean types stored one "bean".
function adminBeans(order) {
  const selectedType = order.caffeine === 0 ? 'decaf' : 'caffeinated';
  if (order.beans && typeof order.beans === 'object') {
    return ['caffeinated', 'decaf'].filter((type) => order.beans[type]).map((type) => {
      const bean = order.beans[type];
      const saved = type === selectedType ? order.grindRecord?.grindSize : undefined;
      const legacy = bean.grindSize !== undefined ? bean.grindSize : bean.fullCaffGrindSize ?? bean.decafGrindSize ?? null;
      return {
        type,
        id: bean.id ?? null,
        name: bean.name,
        // Half-caff orders have one grind size for the mix (halfCaffGrindSize) instead of one per bean.
        // Some earlier orders named the bean's grind by level.
        grindSize: order.caffeine === 1 ? null : saved !== undefined ? saved : legacy,
      };
    });
  }
  if (!order.bean) return [];
  const beans = [{
    type: selectedType,
    id: order.bean.id ?? null,
    name: order.bean.name,
    grindSize: order.grindRecord && order.caffeine !== 1 ? order.grindRecord.grindSize
      : order.bean[legacyGrindKeys[order.caffeine]] ?? null,
  }];
  if (order.caffeine === 1 && order.bean.decafBean) {
    beans.push({
      type: 'decaf',
      id: order.bean.decafBean.id ?? null,
      name: order.bean.decafBean.name,
      grindSize: null,
    });
  }
  return beans;
}

function halfCaffGrindSize(order) {
  if (order.grindRecord) return order.grindRecord.grindSize;
  // An explicitly cleared snapshot takes precedence over older field names.
  return order.halfCaffBlend?.grindSize !== undefined
    ? order.halfCaffBlend.grindSize
    : order.beans?.halfCaffGrindSize ?? order.bean?.halfCaffGrindSize ?? null;
}

export function orderGrind(order) {
  const beans = adminBeans(order);
  if (order.caffeine === 1) {
    const caffeinatedId = order.halfCaffBlend?.caffeinatedBeanId ?? beans.find((bean) => bean.type === 'caffeinated')?.id;
    const decafId = order.halfCaffBlend?.decafBeanId ?? beans.find((bean) => bean.type === 'decaf')?.id;
    return {
      key: caffeinatedId && decafId ? JSON.stringify([1, caffeinatedId, decafId]) : null,
      menuId: caffeinatedId && decafId ? blendId(caffeinatedId, decafId) : null,
      size: grindSize(halfCaffGrindSize(order)),
    };
  }
  const type = order.caffeine === 0 ? 'decaf' : 'caffeinated';
  const bean = order.beans ? beans.find((entry) => entry.type === type) : beans[0];
  return {
    key: bean?.id ? JSON.stringify([order.caffeine, bean.id]) : null,
    menuId: bean?.id ?? null,
    size: grindSize(bean?.grindSize),
  };
}

export function shotResultFromScore(score) {
  return score === 0 ? 'good' : score < 0 ? 'too-fast' : 'too-slow';
}

function validShotScore(score) {
  return Number.isInteger(score) && score >= minShotScore && score <= maxShotScore;
}

function isRecordedShot(record) {
  return typeof record?.at === 'string' && Boolean(record.key) && grindSize(record.grindSize) !== null;
}

function grindRecordSummary({ grindSize, result, shotScore, shotSeconds, at }) {
  return {
    grindSize, result, shotSeconds: shotSeconds ?? null,
    ...(Number.isInteger(shotScore) && { shotScore }),
    at,
  };
}

function matchesRecordedGrind(record, key, size, grinderId) {
  return record?.at && record.key === key && orderGrindSize(record.grindSize) === orderGrindSize(size)
    && (record.grinderId ?? originalGrinder.id) === grinderId;
}

function savedGrinder(order, size = orderGrind(order).size) {
  return order.grinder ?? (size !== null ? originalGrinder : null);
}

function snapshotInitialGrind(order) {
  return grindSize(order.caffeine === 1
    ? order.halfCaffBlend?.initialGrindSize
    : order.beans?.[order.caffeine === 0 ? 'decaf' : 'caffeinated']?.initialGrindSize);
}

export function adminOrder(order) {
  const grindRecord = order.grindRecord ?? order.grindTrial;
  const canEditShotRating = ['ready', 'picked-up'].includes(order.status) && isRecordedShot(grindRecord);
  return {
    id: order.id,
    number: order.number ?? null,
    coffee: order.coffee,
    caffeine: order.caffeine,
    creamer: publicOrderCreamer(order.creamer),
    name: order.customer?.name ?? '',
    phone: order.customer?.phone ?? '',
    status: order.status,
    isCompleted: order.isCompleted === true,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt ?? null,
    prepMs: prepDurationMs(order),
    beans: adminBeans(order),
    initialGrindSize: snapshotInitialGrind(order),
    grinder: savedGrinder(order),
    halfCaffGrindSize: order.caffeine === 1 ? halfCaffGrindSize(order) : null,
    canEditShotRating,
    recordedGrindSize: canEditShotRating ? grindRecord.grindSize : null,
    shotFeedback: grindRecord?.result || grindRecord?.shotScore != null || grindRecord?.shotSeconds != null
      ? grindRecordSummary(grindRecord)
      : null,
    note: typeof order.note === 'string' && order.note ? order.note : null,
    customerNote: typeof order.customerNote === 'string' && order.customerNote ? order.customerNote : null,
    photoId: order.photo?.id ?? null,
    cancelReason: order.status === 'cancelled' ? adminCancellation(order)?.reason ?? null : null,
  };
}

export async function listOrders(repository) {
  const orders = await repository.listRecent();
  // First in, first out: the oldest order is served first.
  const fifo = [...orders].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return { status: 200, jsonBody: { orders: fifo.map(adminOrder) } };
}

export async function updateOrderDetails(
  id, body, repository, loadBeans, loadCreamer, { now = new Date(), notifyCustomer } = {},
) {
  if (typeof id !== 'string' || !uuid.test(id)) return orderNotFound;
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || !coffees.has(body.coffee) || !Number.isInteger(body.caffeine) || !Object.hasOwn(caffeineBeanTypes, body.caffeine)
    || !orderStatuses.includes(body.from)) {
    return { status: 400, jsonBody: { error: 'Choose a valid coffee, caffeine level, and order status.' } };
  }
  const expectedBeanTypes = caffeineBeanTypes[body.caffeine];
  const beanTypes = body.beanIds && typeof body.beanIds === 'object' && !Array.isArray(body.beanIds)
    ? Object.keys(body.beanIds)
    : null;
  if (!beanTypes || (beanTypes.length > 0 && (
    beanTypes.length !== expectedBeanTypes.length
    || expectedBeanTypes.some((type) => typeof body.beanIds[type] !== 'string'
      || !body.beanIds[type].trim() || body.beanIds[type].length > 255)
    || beanTypes.some((type) => !expectedBeanTypes.includes(type))
  ))) {
    return { status: 400, jsonBody: { error: 'Choose valid coffee beans for this caffeine level.' } };
  }
  if (!Object.hasOwn(body, 'creamer') || (body.creamer !== null && (
    !body.creamer || typeof body.creamer !== 'object' || Array.isArray(body.creamer)
    || !isCreamerId(body.creamer.flavor) || !creamerAmounts.has(body.creamer.amount)
  ))) {
    return { status: 400, jsonBody: { error: 'Choose an available creamer flavor and amount, or no creamer.' } };
  }

  id = id.toLowerCase();
  const existing = await repository.read(id);
  if (!existing) return orderNotFound;
  if (existing.isCompleted === true) return orderCompleted;
  if (body.from !== existing.status) return orderChanged;
  if (existing.status === 'cancelled') {
    return { status: 409, jsonBody: { error: 'Reopen this cancelled order before editing it.' } };
  }

  const selection = await loadBeans(body.caffeine, body.beanIds);
  if (!selection) {
    return { status: 409, jsonBody: { error: "That coffee bean or blend is no longer available. Refresh and choose another." } };
  }
  let creamer = null;
  if (body.creamer) {
    const snapshot = existing.creamer?.flavor === body.creamer.flavor
      ? existing.creamer
      : await loadCreamer(body.creamer.flavor);
    if (!snapshot) {
      return { status: 409, jsonBody: { error: 'That creamer flavor is no longer available. Refresh and choose another.' } };
    }
    creamer = { ...snapshot, amount: body.creamer.amount };
  }

  const details = {
    coffee: body.coffee,
    caffeine: body.caffeine,
    creamer,
    beans: selection.beans,
    halfCaffBlend: selection.halfCaffBlend ?? null,
    updatedAt: now.toISOString(),
  };
  const changedGrindSelection = orderGrind(existing).key !== orderGrind({ ...existing, ...details }).key;
  const previousBeans = adminBeans(existing);
  const beansChanged = previousBeans.length !== Object.keys(details.beans).length
    || previousBeans.some(({ type, id: beanId, name }) => (
      beanId !== (details.beans[type]?.id ?? null) || name !== details.beans[type]?.name
    ));
  const drinkChanged = beansChanged || existing.coffee !== details.coffee || existing.caffeine !== details.caffeine
    || existing.creamer?.flavor !== creamer?.flavor || existing.creamer?.amount !== creamer?.amount;

  let order;
  try {
    order = await repository.updateOrderDetails(id, {
      ...details,
      ...(changedGrindSelection && { grindRecord: null, grindTrial: null }),
    }, existing.status, existing._etag);
  } catch (error) {
    if (error.code !== 412) throw error;
    return orderChanged;
  }
  if (!order) return orderNotFound;
  if (drinkChanged) await notifyCustomer?.(order);
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

export async function getGrindHistory(id, repository, { menu, settings } = {}) {
  if (typeof id !== 'string' || !uuid.test(id)) return orderNotFound;
  const order = await repository.read(id.toLowerCase());
  if (!order) return orderNotFound;
  const { key, menuId, size } = orderGrind(order);
  const assigned = ['preparing', 'ready', 'picked-up'].includes(order.status) ? savedGrinder(order, size) : null;
  const grinder = assigned ?? await resolveGrinder(settings);
  const { profiles } = await readGrinders(settings);
  const [[lastGood], recent, item] = key ? await Promise.all([
    repository.listGrindRecords(key, 1, order.id, grinder.id),
    repository.listGrindRecords(key, 10, undefined, grinder.id),
    menu?.read(menuId),
  ]) : [[], [], undefined];
  const blend = order.caffeine === 1;
  const initialGrindSize = item?.type === (blend ? blendType : beanType)
    ? (blend ? blendInitialGrindSize : beanInitialGrindSize)(item, grinder.id)
    : grinder.id === originalGrinder.id ? snapshotInitialGrind(order) : null;
  return {
    status: 200,
    jsonBody: {
      lastGood: lastGood ? grindRecordSummary(lastGood) : null,
      recent: recent.map(grindRecordSummary),
      grinder,
      profiles,
      initialGrindSize,
    },
  };
}

// Cosmos patch condition for an admin status change; from is a validated status, never free text.
export function statusChangeCondition(from) {
  if (from !== undefined && !orderStatuses.includes(from)) throw new Error('Invalid status.');
  const status = from === undefined ? "c.status != 'cancelled'" : `c.status = '${from}'`;
  return `FROM c WHERE ${status} AND (NOT IS_DEFINED(c.isCompleted) OR c.isCompleted = false)`;
}

export async function updateOrderStatus(id, body, repository, notifyCustomer = async () => {}) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return orderNotFound;
  }
  if (!body || typeof body !== 'object' || !orderStatuses.includes(body.status)) {
    return { status: 400, jsonBody: { error: `Status must be one of: ${orderStatuses.join(', ')}.` } };
  }
  if (body.from !== undefined && !orderStatuses.includes(body.from)) {
    return { status: 400, jsonBody: { error: `From must be one of: ${orderStatuses.join(', ')}.` } };
  }
  let reason;
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== 'string' || body.reason.trim().length > maxCancelReasonLength) {
      return { status: 400, jsonBody: { error: `The cancellation reason must be text of at most ${maxCancelReasonLength} characters.` } };
    }
    if (body.status !== 'cancelled') {
      return { status: 400, jsonBody: { error: 'A reason can only be given when cancelling an order.' } };
    }
    reason = body.reason.trim() || undefined;
  }
  const {
    status, shotResult, shotScore, shotSeconds, finalizedGrind, preparedGrindSize, preparedGrinderId,
  } = body;
  if (shotResult !== undefined && !shotResults.has(shotResult)) {
    return { status: 400, jsonBody: { error: 'Choose a valid shot result.' } };
  }
  if (shotScore !== undefined && !validShotScore(shotScore)) return invalidShotScore;
  const resultFromScore = shotScore === undefined ? undefined : shotResultFromScore(shotScore);
  if (shotResult !== undefined && resultFromScore !== undefined && shotResult !== resultFromScore) {
    return { status: 400, jsonBody: { error: 'Shot quality and shot result must agree.' } };
  }
  if (shotSeconds !== undefined && (typeof shotSeconds !== 'number' || !Number.isFinite(shotSeconds)
    || shotSeconds <= 0 || shotSeconds > maxShotSeconds)) {
    return { status: 400, jsonBody: { error: `Shot time must be a number of seconds from 1 to ${maxShotSeconds}.` } };
  }
  if (finalizedGrind !== undefined && typeof finalizedGrind !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Finalized grind must be true or false.' } };
  }
  const ratesShot = shotResult !== undefined || shotScore !== undefined || shotSeconds !== undefined;
  const recordsGrindChoice = ratesShot || finalizedGrind === true;
  const finishingPreparation = status === 'ready' && (body.from === 'preparing' || body.from === undefined);
  if (recordsGrindChoice && !finishingPreparation) {
    return { status: 400, jsonBody: { error: 'Shot results, shot times, and grind finalization are only available when moving from Preparing to Ready.' } };
  }
  id = id.toLowerCase();
  const at = new Date().toISOString();
  let from = body.from;
  let grindUpdate;
  if (finishingPreparation) {
    const existing = await repository.read(id);
    if (!existing) return orderNotFound;
    if (existing.isCompleted === true) return orderCompleted;
    if (existing.status === 'preparing') {
      from = 'preparing';
      const { key, size } = orderGrind(existing);
      const grinder = savedGrinder(existing, size);
      if (recordsGrindChoice && (!key || size === null)) {
        return { status: 400, jsonBody: { error: 'Save a grind size for the bean or blend before recording a shot result, shot time, or finalizing.' } };
      }
      if ((recordsGrindChoice || preparedGrindSize !== undefined) && size !== grindSize(preparedGrindSize)) return orderChanged;
      if (preparedGrinderId !== undefined && grinder?.id !== preparedGrinderId) return orderChanged;
      if (recordsGrindChoice && preparedGrinderId === undefined && grinder.id !== originalGrinder.id) return orderChanged;
      grindUpdate = { etag: existing._etag };
      if (key && size !== null) {
        const previous = existing.grindRecord ?? existing.grindTrial;
        const keepRating = !ratesShot && (previous?.result || previous?.shotScore != null || previous?.shotSeconds != null)
          && matchesRecordedGrind(previous, key, size, grinder.id);
        grindUpdate.record = {
          key, grinderId: grinder.id, grindSize: size,
          result: keepRating ? previous.result ?? null : resultFromScore ?? shotResult ?? null,
          ...(keepRating ? Number.isInteger(previous?.shotScore) && { shotScore: previous.shotScore }
            : shotScore !== undefined && { shotScore }),
          ...(keepRating ? previous.shotSeconds != null && { shotSeconds: previous.shotSeconds }
            : shotSeconds !== undefined && { shotSeconds: Math.round(shotSeconds * 10) / 10 }),
          at: keepRating ? previous.at : at,
        };
      }
    } else if (recordsGrindChoice || from === 'preparing') {
      return orderChanged;
    }
  }
  // The change applies only if the order still has the status the admin saw (from) and is not completed.
  // Without from, a cancelled order is never changed; reopening needs from: 'cancelled'.
  let order;
  try {
    // Admin cancellations are marked so the customer can be told why their order was cancelled.
    const details = status === 'cancelled' ? { by: 'admin', ...(reason && { reason }) } : undefined;
    order = await repository.updateStatus(id, status, at, from, grindUpdate, details);
  } catch (error) {
    if (error.code !== 412) throw error;
    if ((await repository.read?.(id))?.isCompleted === true) return orderCompleted;
    return orderChanged;
  }
  if (!order) return orderNotFound;
  // The status change is already saved, so a failed notification must not fail the request.
  try {
    await notifyCustomer(order);
  } catch {
    // notifyCustomer reports its own failures.
  }
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

export async function completeOrder(id, repository, now = new Date()) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  let order;
  try {
    order = await repository.completeOrder(id.toLowerCase(), now.toISOString(), 'admin');
  } catch (error) {
    if (error.code !== 412) throw error;
    return orderChanged;
  }
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

export async function setOrderShotDetails(id, body, repository, settings) {
  if (typeof id !== 'string' || !uuid.test(id)) return orderNotFound;
  const { grindSize: value, shotScore, grinderId } = body ?? {};
  if (value === undefined && shotScore === undefined && grinderId === undefined) {
    return { status: 400, jsonBody: { error: 'Provide a grind size, grinder profile, or shot quality.' } };
  }
  const size = value === undefined ? undefined : orderGrindSize(value);
  if (size === null) return invalidGrindSize;
  if (shotScore !== undefined && !validShotScore(shotScore)) return invalidShotScore;
  const existing = await repository.read(id.toLowerCase());
  if (!existing) return orderNotFound;
  if (!['ready', 'picked-up'].includes(existing.status)) {
    return { status: 409, jsonBody: { error: 'Shot details can only be edited on Ready or picked-up orders.' } };
  }
  const record = existing.grindRecord ?? existing.grindTrial;
  if (!isRecordedShot(record)) {
    return { status: 400, jsonBody: { error: 'This order has no recorded shot to edit.' } };
  }
  const grinder = grinderId === undefined ? undefined : await resolveGrinder(settings, grinderId);
  if (grinderId !== undefined && !grinder) return unknownGrinder;
  return writeGrindRecord(existing, {
    ...record,
    ...(size !== undefined && { grindSize: size }),
    ...(shotScore !== undefined && { shotScore, result: shotResultFromScore(shotScore) }),
    ...(grinder && { grinderId: grinder.id }),
  }, repository, grinder);
}

// Notes are for admins only: publicOrder never returns them and notifications never include them.
export async function setOrderNote(id, body, repository) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  if (!body || typeof body !== 'object' || (body.note !== null && typeof body.note !== 'string')) {
    return { status: 400, jsonBody: { error: 'The note must be text.' } };
  }
  const note = body.note?.trim() || null;
  if (note && note.length > maxNoteLength) {
    return { status: 400, jsonBody: { error: `The note can be at most ${maxNoteLength} characters.` } };
  }
  const order = await repository.setNote(id.toLowerCase(), note);
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

function orderGrindSize(value) {
  const size = value === null || value === '' ? null : grindSize(value);
  return typeof size === 'string' && /^-?\d+(\.\d+)?$/.test(size) ? Number(size) : size;
}

async function saveOrderGrind(existing, size, grinderId, repository, settings) {
  if (!['received', 'preparing', 'ready', 'picked-up'].includes(existing.status)) return grindLocked;
  const correctingRecord = ['ready', 'picked-up'].includes(existing.status);
  const { key, size: savedSize } = orderGrind(existing);
  const assigned = savedGrinder(existing, savedSize);
  const grinder = grinderId === undefined
    ? assigned ?? await resolveGrinder(settings)
    : await resolveGrinder(settings, grinderId);
  if (!grinder) return unknownGrinder;
  if (existing.status === 'preparing' && assigned && assigned.id !== grinder.id) return orderChanged;
  const previous = existing.grindRecord ?? existing.grindTrial;
  const keepFeedback = size !== null && (correctingRecord
    ? previous?.at
    : size === orderGrindSize(savedSize) && matchesRecordedGrind(previous, key, size, grinder.id));
  const record = {
    key, grinderId: grinder.id, grindSize: size,
    ...(keepFeedback && {
      result: previous.result ?? null,
      ...(previous.shotScore != null && { shotScore: previous.shotScore }),
      ...(previous.shotSeconds != null && { shotSeconds: previous.shotSeconds }),
      at: previous.at,
    }),
  };
  return writeGrindRecord(existing, record, repository, grinder);
}

async function writeGrindRecord(existing, record, repository, grinder) {
  let order;
  try {
    order = await repository.setGrindRecord(existing.id, record, existing._etag, grinder);
  } catch (error) {
    if (error.code !== 412) throw error;
    return orderChanged;
  }
  if (!order) return orderNotFound;
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

export async function setOrderGrindSize(id, body, repository, settings) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  const value = body?.grindSize;
  const size = orderGrindSize(value);
  if (value === undefined || (size === null && value !== null && value !== '')) {
    return invalidGrindSize;
  }
  const existing = await repository.read(id.toLowerCase());
  if (!existing) return { status: 404, jsonBody: { error: 'Order not found.' } };
  if (![0, 2].includes(existing.caffeine)) {
    return { status: 400, jsonBody: { error: 'Use the half-caff grind size for half-caff orders.' } };
  }
  const bean = existing.beans ? existing.beans[existing.caffeine === 0 ? 'decaf' : 'caffeinated'] : existing.bean;
  if (!bean) {
    return { status: 400, jsonBody: { error: 'This order has no saved bean to update.' } };
  }
  return saveOrderGrind(existing, size, body.grinderId, repository, settings);
}

export async function setHalfCaffGrindSize(id, body, repository, settings) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  const value = body?.halfCaffGrindSize;
  const size = orderGrindSize(value);
  if (!body || typeof body !== 'object' || value === undefined || (size === null && value !== null && value !== '')) {
    return invalidGrindSize;
  }
  const existing = await repository.read(id.toLowerCase());
  if (!existing) return { status: 404, jsonBody: { error: 'Order not found.' } };
  if (existing.caffeine !== 1) {
    return { status: 400, jsonBody: { error: 'Only half-caff orders have a half-caff grind size.' } };
  }
  return saveOrderGrind(existing, size, body.grinderId, repository, settings);
}
