import { grindSize } from './beans.js';
import { publicOrderCreamer } from './creamers.js';

export const orderStatuses = ['received', 'preparing', 'ready', 'picked-up', 'cancelled'];
export const maxNoteLength = 500;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const shotResults = new Set(['good', 'too-fast', 'too-slow']);
const orderNotFound = { status: 404, jsonBody: { error: 'Order not found.' } };
const orderChanged = {
  status: 409,
  jsonBody: { error: 'This order changed since you loaded it. Refresh and try again.' },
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
  if (order.beans && typeof order.beans === 'object') {
    return ['caffeinated', 'decaf'].filter((type) => order.beans[type]).map((type) => {
      const bean = order.beans[type];
      return {
        type,
        id: bean.id ?? null,
        name: bean.name,
        experimental: bean.experimental === true,
        // Half-caff orders have one grind size for the mix (halfCaffGrindSize) instead of one per bean.
        // Some earlier orders named the bean's grind by level.
        grindSize: order.caffeine === 1 ? null : bean.grindSize !== undefined
          ? bean.grindSize : bean.fullCaffGrindSize ?? bean.decafGrindSize ?? null,
      };
    });
  }
  if (!order.bean) return [];
  const beans = [{
    type: 'caffeinated',
    id: order.bean.id ?? null,
    name: order.bean.name,
    experimental: order.bean.experimental === true,
    grindSize: order.bean[legacyGrindKeys[order.caffeine]] ?? null,
  }];
  if (order.caffeine === 1 && order.bean.decafBean) {
    beans.push({
      type: 'decaf',
      id: order.bean.decafBean.id ?? null,
      name: order.bean.decafBean.name,
      experimental: order.bean.decafBean.experimental === true,
      grindSize: null,
    });
  }
  return beans;
}

function halfCaffGrindSize(order) {
  // An explicitly cleared snapshot takes precedence over older field names.
  return order.halfCaffBlend?.grindSize !== undefined
    ? order.halfCaffBlend.grindSize
    : order.beans?.halfCaffGrindSize ?? order.bean?.halfCaffGrindSize ?? null;
}

function halfCaffExperimental(order) {
  return (order.halfCaffBlend?.experimental ?? order.beans?.halfCaffExperimental) === true;
}

function singleBeanGrindPaths(order) {
  const type = order.caffeine === 0 ? 'decaf' : 'caffeinated';
  if (order.beans?.[type]) {
    return { size: `/beans/${type}/grindSize`, experimental: `/beans/${type}/experimental` };
  }
  if (!order.beans && order.bean) {
    return { size: `/bean/${legacyGrindKeys[order.caffeine]}`, experimental: '/bean/experimental' };
  }
  return null;
}

function orderGrind(order) {
  const beans = adminBeans(order);
  if (order.caffeine === 1) {
    const caffeinatedId = order.halfCaffBlend?.caffeinatedBeanId ?? beans.find((bean) => bean.type === 'caffeinated')?.id;
    const decafId = order.halfCaffBlend?.decafBeanId ?? beans.find((bean) => bean.type === 'decaf')?.id;
    return {
      key: caffeinatedId && decafId ? JSON.stringify([1, caffeinatedId, decafId]) : null,
      size: grindSize(halfCaffGrindSize(order)),
      experimental: halfCaffExperimental(order),
      experimentalPath: order.halfCaffBlend ? '/halfCaffBlend/experimental' : '/beans/halfCaffExperimental',
    };
  }
  const type = order.caffeine === 0 ? 'decaf' : 'caffeinated';
  const bean = order.beans ? beans.find((entry) => entry.type === type) : beans[0];
  return {
    key: bean?.id ? JSON.stringify([order.caffeine, bean.id]) : null,
    size: grindSize(bean?.grindSize),
    experimental: bean?.experimental === true,
    experimentalPath: singleBeanGrindPaths(order)?.experimental,
  };
}

function grindTrialSummary(trial) {
  return { grindSize: trial.grindSize, result: trial.result, at: trial.at };
}

export function adminOrder(order) {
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
    halfCaffGrindSize: order.caffeine === 1 ? halfCaffGrindSize(order) : null,
    halfCaffExperimental: order.caffeine === 1 && halfCaffExperimental(order),
    shotFeedback: order.grindTrial?.result ? grindTrialSummary(order.grindTrial) : null,
    note: typeof order.note === 'string' && order.note ? order.note : null,
    customerNote: typeof order.customerNote === 'string' && order.customerNote ? order.customerNote : null,
    photoId: order.photo?.id ?? null,
  };
}

export async function listOrders(repository) {
  const orders = await repository.listRecent();
  // First in, first out: the oldest order is served first.
  const fifo = [...orders].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return { status: 200, jsonBody: { orders: fifo.map(adminOrder) } };
}

export async function getGrindHistory(id, repository) {
  if (typeof id !== 'string' || !uuid.test(id)) return orderNotFound;
  const order = await repository.read(id.toLowerCase());
  if (!order) return orderNotFound;
  const { key } = orderGrind(order);
  const [[lastGood], experiments, recent] = key ? await Promise.all([
    repository.listGrindTrials(key, order.id, 'good', 1),
    repository.listGrindTrials(key, order.id, 'experimental', 3),
    repository.listGrindTrials(key, null, 'recent', 10),
  ]) : [[], [], []];
  return {
    status: 200,
    jsonBody: {
      lastGood: lastGood ? grindTrialSummary(lastGood) : null,
      experiments: experiments.map(grindTrialSummary),
      recent: recent.map(grindTrialSummary),
    },
  };
}

// Cosmos patch condition for an admin status change; from is a validated status, never free text.
export function statusChangeCondition(from) {
  if (from === undefined) return "FROM c WHERE c.status != 'cancelled'";
  if (!orderStatuses.includes(from)) throw new Error('Invalid status.');
  return `FROM c WHERE c.status = '${from}'`;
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
  const { status, shotResult, finalizedGrind, preparedGrindSize } = body;
  if (shotResult !== undefined && !shotResults.has(shotResult)) {
    return { status: 400, jsonBody: { error: 'Choose a valid shot result.' } };
  }
  if (finalizedGrind !== undefined && typeof finalizedGrind !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Finalized grind must be true or false.' } };
  }
  const recordsGrindChoice = shotResult !== undefined || finalizedGrind === true;
  const finishingPreparation = status === 'ready' && (body.from === 'preparing' || body.from === undefined);
  if (recordsGrindChoice && !finishingPreparation) {
    return { status: 400, jsonBody: { error: 'Shot results and grind finalization are only available when moving from Preparing to Ready.' } };
  }
  id = id.toLowerCase();
  const at = new Date().toISOString();
  let from = body.from;
  let grindUpdate;
  if (finishingPreparation) {
    const existing = await repository.read(id);
    if (!existing) return orderNotFound;
    if (existing.status === 'preparing') {
      from = 'preparing';
      const { key, size, experimental, experimentalPath } = orderGrind(existing);
      if (recordsGrindChoice && (!key || size === null)) {
        return { status: 400, jsonBody: { error: 'Save a grind size for the bean or blend before recording a shot result or finalizing.' } };
      }
      if (recordsGrindChoice && (size !== grindSize(preparedGrindSize) || (finalizedGrind && !experimental))) return orderChanged;
      if (key && size !== null && (shotResult !== undefined || experimental)) {
        grindUpdate = {
          etag: existing._etag,
          trial: { key, grindSize: size, result: shotResult ?? null, experimental, at },
          clearExperimentalPath: finalizedGrind ? experimentalPath : undefined,
        };
      }
    } else if (recordsGrindChoice || from === 'preparing') {
      return orderChanged;
    }
  }
  // The change applies only if the order still has the status the admin saw (from). Without from, a
  // cancelled order is never changed, so a stale request can't revive an order the customer cancelled;
  // reopening needs from: 'cancelled'.
  let order;
  try {
    order = await repository.updateStatus(id, status, at, from, grindUpdate);
  } catch (error) {
    if (error.code !== 412) throw error;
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

// Changes only the single-bean snapshot on this order, including older snapshot formats.
export async function setOrderGrindSize(id, body, repository) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  if (body?.experimental !== undefined && typeof body.experimental !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Experimental must be true or false.' } };
  }
  const value = body?.grindSize;
  const size = orderGrindSize(value);
  if (value === undefined || (size === null && value !== null && value !== '')) {
    return { status: 400, jsonBody: { error: 'The grind size must be a number or text of at most 40 characters.' } };
  }
  const existing = await repository.read(id.toLowerCase());
  if (!existing) return { status: 404, jsonBody: { error: 'Order not found.' } };
  if (![0, 2].includes(existing.caffeine)) {
    return { status: 400, jsonBody: { error: 'Use the half-caff grind size for half-caff orders.' } };
  }
  const paths = singleBeanGrindPaths(existing);
  if (!paths) {
    return { status: 400, jsonBody: { error: 'This order has no saved bean to update.' } };
  }
  const order = await repository.setGrindSize(existing.id, paths.size, size, paths.experimental, body.experimental);
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

// Changes the grind size in a half-caff order's halfCaffBlend snapshot, for that order only.
export async function setHalfCaffGrindSize(id, body, repository) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  const value = body?.halfCaffGrindSize;
  const size = orderGrindSize(value);
  if (!body || typeof body !== 'object' || value === undefined || (size === null && value !== null && value !== '')) {
    return { status: 400, jsonBody: { error: 'The grind size must be a number or text of at most 40 characters.' } };
  }
  if (body.experimental !== undefined && typeof body.experimental !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Experimental must be true or false.' } };
  }
  const existing = await repository.read(id.toLowerCase());
  if (!existing) return { status: 404, jsonBody: { error: 'Order not found.' } };
  if (existing.caffeine !== 1) {
    return { status: 400, jsonBody: { error: 'Only half-caff orders have a half-caff grind size.' } };
  }
  const blend = existing.halfCaffBlend && typeof existing.halfCaffBlend === 'object'
    ? existing.halfCaffBlend
    : { id: null, caffeinatedBeanId: existing.beans?.caffeinated?.id ?? null, decafBeanId: existing.beans?.decaf?.id ?? null };
  const order = await repository.setHalfCaffBlend(existing.id, {
    ...blend,
    grindSize: size,
    ...(body.experimental !== undefined && { experimental: body.experimental }),
  });
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}
