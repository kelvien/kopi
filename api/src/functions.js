import { app } from '@azure/functions';
import { CosmosClient } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import { isAllowedPhone } from './allowed-phones.js';
import { getCurrentBean } from './beans.js';
import { createOrder } from './orders.js';

let database;
function getContainer(setting) {
  if (!database) {
    for (const key of ['COSMOS_ENDPOINT', 'COSMOS_DATABASE']) {
      if (!process.env[key]) throw new Error(`Missing ${key}`);
    }
    const client = new CosmosClient({
      endpoint: process.env.COSMOS_ENDPOINT,
      aadCredentials: new DefaultAzureCredential(),
    });
    database = client.database(process.env.COSMOS_DATABASE);
  }
  if (!process.env[setting]) throw new Error(`Missing ${setting}`);
  return database.container(process.env[setting]);
}

function repository(setting) {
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
        (phone) => isAllowedPhone(phone, menu),
      );
      return { ...response, headers };
    } catch (error) {
      // SDK errors can contain customer documents; log only the status code.
      context.error('Order request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Orders are temporarily unavailable. Please try again.' } };
    }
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
