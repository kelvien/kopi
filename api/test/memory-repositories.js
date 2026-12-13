import { allowedPhonesId } from '../src/allowed-phones.js';
import { beanType, blendType, currentBeanId } from '../src/beans.js';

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
      listRecent: async () => [...orders.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 200),
      listActive: async () => [...orders.values()]
        .filter((order) => ['received', 'preparing', 'ready'].includes(order.status))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      hasActiveOrder: async (phone) => [...orders.values()]
        .some((order) => order.customer.phone === phone && ['received', 'preparing', 'ready'].includes(order.status)),
      async updateStatus(id, status, updatedAt, from) {
        const order = orders.get(id);
        if (!order) return undefined;
        if (from === undefined ? order.status === 'cancelled' : order.status !== from) {
          throw Object.assign(new Error('Precondition failed.'), { code: 412 });
        }
        const updated = { ...order, status, updatedAt, statusHistory: [...order.statusHistory, { status, at: updatedAt }] };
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
    },
  };
}
