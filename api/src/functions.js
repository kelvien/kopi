import { app } from '@azure/functions';
import { CosmosClient } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import { isAdmin, listOrders, parsePasscodes, updateOrderStatus } from './admin.js';
import { checkPhone, findCustomer } from './allowed-phones.js';
import { getCurrentBean, loadOrderBean } from './beans.js';
import { getEmulatorOptions } from './cosmos-emulator.js';
import { getLocalRepositories } from './local-repositories.js';
import { createOrder } from './orders.js';
import { notifyOrderReady, pushConfig, pushSender, saveOrderSubscription } from './push.js';

const emulatorOptions = getEmulatorOptions(process.env);
const localRepositories = getLocalRepositories(process.env);
const webPush = pushConfig(process.env);
const sendPush = pushSender(webPush);
let database;
function getContainer(setting) {
  if (!database) {
    const requiredSettings = emulatorOptions ? ['COSMOS_DATABASE'] : ['COSMOS_ENDPOINT', 'COSMOS_DATABASE'];
    for (const key of requiredSettings) {
      if (!process.env[key]) throw new Error(`Missing ${key}`);
    }
    const client = new CosmosClient(emulatorOptions ?? {
      endpoint: process.env.COSMOS_ENDPOINT,
      aadCredentials: new DefaultAzureCredential(),
    });
    database = client.database(process.env.COSMOS_DATABASE);
  }
  if (!process.env[setting]) throw new Error(`Missing ${setting}`);
  return database.container(process.env[setting]);
}

function repository(setting) {
  if (localRepositories) return localRepositories[setting];
  const container = getContainer(setting);
  return {
    create: (document) => container.items.create(document),
    read: async (id) => {
      try {
        const { resource } = await container.item(id, id).read();
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    listRecent: async () => {
      const { resources } = await container.items
        .query('SELECT TOP 200 * FROM c ORDER BY c.createdAt DESC')
        .fetchAll();
      return resources;
    },
    updateStatus: async (id, status, updatedAt) => {
      try {
        const { resource } = await container.item(id, id).patch([
          { op: 'set', path: '/status', value: status },
          { op: 'set', path: '/updatedAt', value: updatedAt },
          // Every order is created with statusHistory, so appending is safe.
          { op: 'add', path: '/statusHistory/-', value: { status, at: updatedAt } },
        ]);
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    setPushSubscription: async (id, subscription) => {
      try {
        const { resource } = await container.item(id, id).patch([
          { op: 'set', path: '/pushSubscription', value: subscription },
        ]);
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    clearPushSubscription: async (id) => {
      try {
        await container.item(id, id).patch([{ op: 'set', path: '/pushSubscription', value: null }]);
      } catch (error) {
        if (error.code !== 404) throw error;
      }
    },
  };
}

const securityHeaders = { 'X-Content-Type-Options': 'nosniff' };

app.http('orders', {
  route: 'orders',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      let body;
      try {
        body = await request.json();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return { status: 400, headers, jsonBody: { error: 'The request body must be valid JSON.' } };
      }
      const menu = repository('COSMOS_MENU_CONTAINER');
      const response = await createOrder(
        body,
        repository('COSMOS_CONTAINER'),
        (phone) => findCustomer(phone, menu),
        () => loadOrderBean(menu),
      );
      return { ...response, headers };
    } catch (error) {
      // SDK errors can contain customer documents; log only the status code.
      context.error('Order request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Orders are temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('checkPhone', {
  route: 'check-phone',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      let body;
      try {
        body = await request.json();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return { status: 400, headers, jsonBody: { error: 'The request body must be valid JSON.' } };
      }
      return { ...(await checkPhone(body, repository('COSMOS_MENU_CONTAINER'))), headers };
    } catch (error) {
      context.error('Phone check failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Phone verification is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('orderPushSubscription', {
  route: 'orders/{id}/push-subscription',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!webPush) {
        return { status: 503, headers, jsonBody: { error: 'Notifications are not available.' } };
      }
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      let body;
      try {
        body = await request.json();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return { status: 400, headers, jsonBody: { error: 'The request body must be valid JSON.' } };
      }
      return { ...(await saveOrderSubscription(request.params.id, body, repository('COSMOS_CONTAINER'))), headers };
    } catch (error) {
      context.error('Push subscription failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Notifications are temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('pushKey', {
  route: 'push-key',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async () => {
    if (!webPush) {
      return {
        status: 404,
        headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
        jsonBody: { error: 'Notifications are not available.' },
      };
    }
    return {
      headers: { ...securityHeaders, 'Cache-Control': 'public, max-age=300' },
      jsonBody: { publicKey: webPush.publicKey },
    };
  },
});

app.http('beans', {
  route: 'beans',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (_request, context) => {
    try {
      const response = await getCurrentBean(repository('COSMOS_MENU_CONTAINER'));
      // Bean changes reach visitors within a minute.
      return { ...response, headers: { ...securityHeaders, 'Cache-Control': 'public, max-age=60' } };
    } catch (error) {
      context.error('Bean request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return {
        status: 503,
        headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
        jsonBody: { error: 'Coffee beans are temporarily unavailable.' },
      };
    }
  },
});

// Azure Functions reserves routes starting with "admin", so admin APIs live under "manage".
function adminHandler(handle) {
  return async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    if (!isAdmin(request.headers.get('x-admin-passcode'), parsePasscodes(process.env.ADMIN_PASSCODES))) {
      return { status: 401, headers, jsonBody: { error: 'Incorrect admin passcode.' } };
    }
    try {
      return { ...(await handle(request, context)), headers };
    } catch (error) {
      context.error('Admin request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Orders are temporarily unavailable. Please try again.' } };
    }
  };
}

app.http('manageOrders', {
  route: 'manage/orders',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: adminHandler(() => listOrders(repository('COSMOS_CONTAINER'))),
});

app.http('manageOrderStatus', {
  route: 'manage/orders/{id}',
  methods: ['PATCH'],
  authLevel: 'anonymous',
  handler: adminHandler(async (request, context) => {
    let body;
    try {
      body = await request.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return { status: 400, jsonBody: { error: 'The request body must be valid JSON.' } };
    }
    const orders = repository('COSMOS_CONTAINER');
    return updateOrderStatus(request.params.id, body, orders, async (order) => {
      if (!sendPush) return;
      try {
        await notifyOrderReady(order, orders, sendPush);
      } catch (error) {
        // Push errors can echo the subscription endpoint; log only the status code.
        context.warn('Ready notification failed', { statusCode: error?.statusCode ?? 'internal' });
      }
    });
  }),
});
