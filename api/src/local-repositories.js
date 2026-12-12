import { allowedPhonesId } from './allowed-phones.js';
import { beanType, currentBeanId } from './beans.js';

export function localMenuDocuments() {
  const bean = {
    id: 'local-test-bean',
    type: beanType,
    name: 'Local Test Roast',
    fullCaffGrindSize: 12,
    halfCaffGrindSize: 14,
    decafGrindSize: 16,
  };
  return [
    { id: allowedPhonesId, phones: [{ phone: '+12025550123', name: 'Test Customer' }] },
    { id: currentBeanId, beanId: bean.id },
    bean,
  ];
}

export function getLocalRepositories(env) {
  const flag = env.KOPI_LOCAL_TEST_DATA;
  if (flag === undefined || flag === 'false') return null;
  if (flag !== 'true') throw new Error('KOPI_LOCAL_TEST_DATA must be true or false.');
  if (env.AZURE_FUNCTIONS_ENVIRONMENT !== 'Development' || env.WEBSITE_INSTANCE_ID) {
    throw new Error('KOPI_LOCAL_TEST_DATA is only available in local Functions development.');
  }

  const menu = new Map(localMenuDocuments().map((document) => [document.id, document]));
  const orders = new Map();

  return {
    COSMOS_MENU_CONTAINER: { read: async (id) => menu.get(id) },
    COSMOS_CONTAINER: {
      async create(order) {
        if (orders.has(order.id)) {
          throw Object.assign(new Error('Order already exists.'), { code: 409 });
        }
        orders.set(order.id, order);
      },
      read: async (id) => orders.get(id),
      listRecent: async () => [...orders.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 200),
      async updateStatus(id, status, updatedAt) {
        const order = orders.get(id);
        if (!order) return undefined;
        const updated = {
          ...order,
          status,
          updatedAt,
          statusHistory: [...order.statusHistory, { status, at: updatedAt }],
        };
        orders.set(id, updated);
        return updated;
      },
      async setPushSubscription(id, pushSubscription) {
        const order = orders.get(id);
        if (!order) return undefined;
        const updated = { ...order, pushSubscription };
        orders.set(id, updated);
        return updated;
      },
      async clearPushSubscription(id) {
        const order = orders.get(id);
        if (order) orders.set(id, { ...order, pushSubscription: null });
      },
    },
  };
}
