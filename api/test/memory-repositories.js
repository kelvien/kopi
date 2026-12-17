import { allowedPhonesId } from '../src/allowed-phones.js';
import { beanType, blendType, currentBeanId } from '../src/beans.js';
import { creamerType } from '../src/creamers.js';
import { originalGrinder } from '../src/grinders.js';
import { adminPushType } from '../src/push.js';

export const sampleBean = {
  id: 'local-test-bean',
  type: beanType,
  name: 'Local Test Roast',
  caffeine: 'caffeinated',
  grindSize: 12,
};
export const sampleDecafBean = {
  id: 'local-test-decaf',
  type: beanType,
  name: 'Local Test Decaf',
  caffeine: 'decaf',
  grindSize: 16,
};
export const samplePhone = '+12025550123';

// In-memory stand-ins for the Cosmos repositories in functions.js, used only by tests.
export function memoryRepositories() {
  let etag = 0;
  const menu = new Map([
    { id: allowedPhonesId, phones: [{ phone: samplePhone, name: 'Test Customer', isAdmin: false }] },
    { id: currentBeanId, caffeinatedBeanId: sampleBean.id, decafBeanId: sampleDecafBean.id },
    sampleBean,
    sampleDecafBean,
  ].map((document) => [document.id, { ...document, _etag: String(++etag) }]));
  const orders = new Map();

  return {
    menu: {
      read: async (id) => menu.get(id),
      listBeans: async () => [...menu.values()].filter((document) => document.type === beanType),
      listBlends: async () => [...menu.values()].filter((document) => document.type === blendType),
      listCreamers: async () => [...menu.values()].filter((document) => document.type === creamerType),
      listAdminPush: async () => [...menu.values()].filter((document) => document.type === adminPushType),
      async create(document) {
        if (menu.has(document.id)) throw Object.assign(new Error('Item already exists.'), { code: 409 });
        menu.set(document.id, { ...document, _etag: String(++etag) });
      },
      async upsert(document) {
        menu.set(document.id, { ...document, _etag: String(++etag) });
      },
      async replace(document, expectedEtag) {
        if (menu.get(document.id)?._etag !== expectedEtag) {
          throw Object.assign(new Error('Item changed.'), { code: 412 });
        }
        menu.set(document.id, { ...document, _etag: String(++etag) });
      },
      async delete(id, expectedEtag) {
        if (!menu.has(id)) throw Object.assign(new Error('Not found.'), { code: 404 });
        if (menu.get(id)._etag !== expectedEtag) throw Object.assign(new Error('Item changed.'), { code: 412 });
        menu.delete(id);
      },
    },
    orders: {
      async create(order) {
        if (orders.has(order.id)) throw Object.assign(new Error('Order already exists.'), { code: 409 });
        orders.set(order.id, order);
      },
      read: async (id) => orders.get(id),
      async setGrindRecord(id, grindRecord, expectedEtag, grinder) {
        const order = orders.get(id);
        if (!order) return undefined;
        if (order._etag !== expectedEtag) throw Object.assign(new Error('Precondition failed.'), { code: 412 });
        const updated = { ...order, grindRecord, ...(grinder && { grinder }), _etag: String(++etag) };
        orders.set(id, updated);
        return updated;
      },
      listRecent: async () => [...orders.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 200),
      listGrindRecords: async (key, limit, goodShotExcludingId, grinderId) => [...orders.values()]
        .map((order) => ({ id: order.id, record: order.grindRecord ?? order.grindTrial }))
        .filter(({ id, record }) => typeof record?.at === 'string' && record.key === key
          && (record.grinderId ?? originalGrinder.id) === grinderId
          && (goodShotExcludingId === undefined || (id !== goodShotExcludingId && record.result === 'good')))
        .map(({ record }) => record)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, limit),
      listActive: async () => [...orders.values()]
        .filter((order) => ['received', 'preparing', 'ready'].includes(order.status))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      findCustomerOrder: async (phone, number) => [...orders.values()]
        .filter((order) => order.customer.phone === phone
          && (['received', 'preparing', 'ready'].includes(order.status)
            || (order.status === 'picked-up' && order.isCompleted !== true))
          && (number === undefined || (order.number ?? null) === number))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0],
      findLatestCustomerOrder: async (phone) => [...orders.values()]
        .filter((order) => order.customer.phone === phone)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0],
      hasActiveOrder: async (phone) => [...orders.values()]
        .some((order) => order.customer.phone === phone
          && (['received', 'preparing', 'ready'].includes(order.status)
            || (order.status === 'picked-up' && order.isCompleted !== true))),
      async updateStatus(id, status, updatedAt, from, grindUpdate, details) {
        const order = orders.get(id);
        if (!order) return undefined;
        if ((from === undefined ? order.status === 'cancelled' : order.status !== from)
          || order.isCompleted === true
          || (grindUpdate && order._etag !== grindUpdate.etag)) {
          throw Object.assign(new Error('Precondition failed.'), { code: 412 });
        }
        const updated = { ...order, status, updatedAt, statusHistory: [...order.statusHistory, { status, at: updatedAt, ...details }] };
        if (grindUpdate?.record) updated.grindRecord = grindUpdate.record;
        orders.set(id, updated);
        return updated;
      },
      listActiveForPhone: async (phone) => [...orders.values()]
        .filter((order) => order.customer.phone === phone && ['received', 'preparing', 'ready'].includes(order.status))
        .map(({ id, number, status }) => ({ id, number, status })),
      async cancel(id, cancelledAt) {
        const order = orders.get(id);
        if (!order || !['received', 'preparing', 'ready'].includes(order.status)) return undefined;
        const updated = {
          ...order,
          status: 'cancelled',
          updatedAt: cancelledAt,
          statusHistory: [...order.statusHistory, { status: 'cancelled', at: cancelledAt, by: 'customer' }],
        };
        orders.set(id, updated);
        return updated;
      },
      async setNote(id, note) {
        const order = orders.get(id);
        if (!order) return undefined;
        const updated = { ...order, note };
        orders.set(id, updated);
        return updated;
      },
      async setCustomerNote(id, phone, customerNote, updatedAt) {
        const order = orders.get(id);
        if (!order || order.customer.phone !== phone || order.status !== 'picked-up' || order.isCompleted === true) return undefined;
        const updated = { ...order, customerNote, updatedAt };
        orders.set(id, updated);
        return updated;
      },
      async dismissCancellation(id, cancelledAt) {
        const order = orders.get(id);
        if (order?.status === 'cancelled') orders.set(id, { ...order, cancellationSeenAt: cancelledAt });
      },
      async completeOrder(id, completedAt, by, phone) {
        const order = orders.get(id);
        if (!order) return undefined;
        if ((by === 'customer' && order.customer.phone !== phone) || order.status !== 'picked-up' || order.isCompleted === true) {
          throw Object.assign(new Error('Precondition failed.'), { code: 412 });
        }
        const updated = {
          ...order,
          isCompleted: true,
          updatedAt: completedAt,
          statusHistory: [...order.statusHistory, { status: 'completed', at: completedAt, by }],
        };
        orders.set(id, updated);
        return updated;
      },
    },
  };
}
