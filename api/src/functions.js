import { app } from '@azure/functions';
import { DefaultAzureCredential } from '@azure/identity';
import {
  completeOrder, getGrindHistory, listOrders, setHalfCaffGrindSize, setOrderGrindSize, setOrderNote, setOrderShotDetails,
  statusChangeCondition, updateOrderDetails, updateOrderStatus,
} from './admin.js';
import { checkPhone, findCustomer, isAdminPhone, parsePasscodes } from './allowed-phones.js';
import { beanType, blendType, getCurrentBeans, loadOrderBeans } from './beans.js';
import { configuredContainer, connectCosmos } from './cosmos.js';
import { getEmulatorOptions } from './cosmos-emulator.js';
import { creamerType, getAvailableCreamers, loadOrderCreamer } from './creamers.js';
import { customerStatsSchedule, rebuildCustomerStats } from './customer-stats.js';
import { finalizeYearStats, latestRecapYear, yearStatsSchedule } from './finalize-year-stats.js';
import { originalGrinder, setGrinderProfile } from './grinders.js';
import { getShopStatus, updateShopSettings } from './shop.js';
import {
  addPhone, createBean, createCreamer, getMenu, removeHalfCaffBlend, removePhone, setBeanArchived, setBeanGrindSize, setCreamerArchived,
  setCreamerAvailability, setCurrentBean, setHalfCaffBlend, setHalfCaffBlendArchived, updateBean, updateCreamer, updatePhone,
} from './menu-admin.js';
import {
  cancelCondition, cancelOwnOrder, completeOwnOrder, createOrder, dismissOwnCancellation, listActiveOrders, nextOrderNumber,
  updateOwnCustomerNote,
} from './orders.js';
import { getPhoto, maxPhotoBytes, photoContainer, saveOrderPhoto } from './photos.js';
import {
  adminPushType, manageAdminPush, notifyNewOrder, notifyOrderEdit, notifyOrderStatus, pushConfig, pushSender, saveOwnOrderSubscription,
} from './push.js';
import { BlobServiceClient } from '@azure/storage-blob';

const emulatorOptions = getEmulatorOptions(process.env);
const menuRepository = () => repository('COSMOS_MENU_CONTAINER');
const settingsRepository = () => repository('COSMOS_SETTINGS_CONTAINER');
const webPush = pushConfig(process.env);
const sendPush = pushSender(webPush);
let database;
function getContainer(setting) {
  database ??= connectCosmos(process.env, emulatorOptions);
  return configuredContainer(database, setting);
}

if (process.env.COSMOS__accountEndpoint || process.env.COSMOS) {
  const rebuildStats = async (context) => {
    const stats = getContainer('COSMOS_CUSTOMER_STATS_CONTAINER');
    const { scanned, updated } = await rebuildCustomerStats(
      getContainer('COSMOS_CONTAINER'), getContainer('COSMOS_MENU_CONTAINER'), stats,
    );
    context.log(`Scanned ${scanned} source documents and updated ${updated} customer entries.`);
    return stats;
  };

  app.timer('rebuildCustomerStats', {
    schedule: customerStatsSchedule,
    useMonitor: true,
    retry: { strategy: 'fixedDelay', delayInterval: { minutes: 5 }, maxRetryCount: 5 },
    handler: async (_timer, context) => { await rebuildStats(context); },
  });

  app.timer('finalizeYearInReview', {
    schedule: yearStatsSchedule,
    useMonitor: true,
    retry: { strategy: 'fixedDelay', delayInterval: { minutes: 5 }, maxRetryCount: 5 },
    handler: async (_timer, context) => {
      const year = latestRecapYear();
      const stats = await rebuildStats(context);
      const count = await finalizeYearStats(stats, year, { skipCompleted: true });
      if (count === null) {
        context.log(`Year-in-review stats for ${year} are already finalized.`);
      } else {
        context.log(`Finalized ${count} customer summaries and shop stats for ${year}.`);
      }
    },
  });
}

async function listByType(container, type) {
  const { resources } = await container.items
    .query({ query: 'SELECT * FROM c WHERE c.type = @type', parameters: [{ name: '@type', value: type }] })
    .fetchAll();
  return resources;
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
    upsert: (document) => container.items.upsert(document),
    replace: (document, etag) => container.item(document.id, document.id)
      .replace(document, { accessCondition: { type: 'IfMatch', condition: etag } }),
    delete: (id, etag) => container.item(id, id).delete({ accessCondition: { type: 'IfMatch', condition: etag } }),
    listBeans: () => listByType(container, beanType),
    listBlends: () => listByType(container, blendType),
    listCreamers: () => listByType(container, creamerType),
    listAdminPush: () => listByType(container, adminPushType),
    listRecent: async () => {
      const { resources } = await container.items
        .query('SELECT TOP 200 * FROM c ORDER BY c.createdAt DESC')
        .fetchAll();
      return resources;
    },
    listGrindRecords: async (key, limit, goodShotExcludingId, grinderId) => {
      const parameters = [{ name: '@key', value: key }, { name: '@limit', value: limit }, { name: '@grinderId', value: grinderId }];
      if (goodShotExcludingId !== undefined) parameters.push({ name: '@excludeId', value: goodShotExcludingId });
      const byField = async (field, condition = '') => {
        const path = `c.${field}`;
        const filter = goodShotExcludingId === undefined ? '' : `AND c.id != @excludeId AND ${path}.result = 'good'`;
        const untagged = grinderId === originalGrinder.id ? ` OR NOT IS_DEFINED(${path}.grinderId)` : '';
        const { resources } = await container.items.query({
          query: `SELECT TOP @limit VALUE ${path} FROM c
            WHERE ${path}.key = @key AND IS_STRING(${path}.at)
              AND (${path}.grinderId = @grinderId${untagged}) ${filter} ${condition}
            ORDER BY ${path}.at DESC`,
          parameters,
        }).fetchAll();
        return resources;
      };
      const [current, legacy] = await Promise.all([
        byField('grindRecord'),
        byField('grindTrial', 'AND NOT IS_DEFINED(c.grindRecord)'),
      ]);
      return [...current, ...legacy].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
    },
    listActive: async () => {
      const { resources } = await container.items
        .query("SELECT c.number, c.customer, c.coffee, c.caffeine, c.creamer, c.status, c.createdAt FROM c WHERE c.status IN ('received', 'preparing', 'ready') ORDER BY c.createdAt ASC")
        .fetchAll();
      return resources;
    },
    findCustomerOrder: async (phone, number) => {
      const numberCondition = number === undefined ? ''
        : number === null ? 'AND (IS_NULL(c.number) OR NOT IS_DEFINED(c.number))' : 'AND c.number = @number';
      const parameters = [{ name: '@phone', value: phone }];
      if (typeof number === 'string') parameters.push({ name: '@number', value: number });
      const { resources } = await container.items
        .query({
          query: `SELECT TOP 1 * FROM c WHERE c.customer.phone = @phone AND (c.status IN ('received', 'preparing', 'ready') OR (c.status = 'picked-up' AND (NOT IS_DEFINED(c.isCompleted) OR c.isCompleted = false))) ${numberCondition} ORDER BY c.createdAt DESC`,
          parameters,
        })
        .fetchAll();
      return resources[0];
    },
    // The customer's most recent order in any status, for telling them about an admin cancellation.
    findLatestCustomerOrder: async (phone) => {
      const { resources } = await container.items
        .query({
          query: 'SELECT TOP 1 c.id, c.number, c.coffee, c.caffeine, c.creamer, c.status, c.statusHistory, c.cancellationSeenAt FROM c WHERE c.customer.phone = @phone ORDER BY c.createdAt DESC',
          parameters: [{ name: '@phone', value: phone }],
        })
        .fetchAll();
      return resources[0];
    },
    hasActiveOrder: async (phone) => {
      const { resources } = await container.items
        .query({
          query: "SELECT TOP 1 c.id FROM c WHERE c.customer.phone = @phone AND (c.status IN ('received', 'preparing', 'ready') OR (c.status = 'picked-up' AND (NOT IS_DEFINED(c.isCompleted) OR c.isCompleted = false)))",
          parameters: [{ name: '@phone', value: phone }],
        })
        .fetchAll();
      return resources.length > 0;
    },
    updateStatus: async (id, status, updatedAt, from, grindUpdate, details) => {
      const operations = [
        { op: 'set', path: '/status', value: status },
        { op: 'set', path: '/updatedAt', value: updatedAt },
        // Every order is created with statusHistory, so appending is safe.
        { op: 'add', path: '/statusHistory/-', value: { status, at: updatedAt, ...details } },
      ];
      let condition = statusChangeCondition(from);
      if (grindUpdate) {
        // The grind must still match the order version used to record the shot.
        condition += ` AND c._etag = ${JSON.stringify(grindUpdate.etag)}`;
        if (grindUpdate.record) operations.push({ op: 'set', path: '/grindRecord', value: grindUpdate.record });
      }
      try {
        const { resource } = await container.item(id, id).patch({ condition, operations });
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    updateOrderDetails: async (id, details, from, etag) => {
      const operations = Object.entries(details).map(([key, value]) => ({
        op: 'set', path: `/${key}`, value,
      }));
      try {
        const { resource } = await container.item(id, id).patch({
          condition: `${statusChangeCondition(from)} AND c._etag = ${JSON.stringify(etag)}`,
          operations,
        });
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    listActiveForPhone: async (phone) => {
      const { resources } = await container.items
        .query({
          query: "SELECT c.id, c.number, c.status FROM c WHERE c.customer.phone = @phone AND c.status IN ('received', 'preparing', 'ready')",
          parameters: [{ name: '@phone', value: phone }],
        })
        .fetchAll();
      return resources;
    },
    // Returns the cancelled order, or undefined when it is gone or no longer in progress.
    cancel: async (id, cancelledAt) => {
      try {
        const { resource } = await container.item(id, id).patch({
          condition: cancelCondition,
          operations: [
            { op: 'set', path: '/status', value: 'cancelled' },
            { op: 'set', path: '/updatedAt', value: cancelledAt },
            { op: 'add', path: '/statusHistory/-', value: { status: 'cancelled', at: cancelledAt, by: 'customer' } },
          ],
        });
        return resource;
      } catch (error) {
        if (error.code === 404 || error.code === 412) return undefined;
        throw error;
      }
    },
    setCustomerNote: async (id, phone, note, updatedAt) => {
      try {
        const { resource } = await container.item(id, id).patch({
          condition: `FROM c WHERE c.customer.phone = '${phone}' AND c.status = 'picked-up' AND (NOT IS_DEFINED(c.isCompleted) OR c.isCompleted = false)`,
          operations: [
            { op: 'set', path: '/customerNote', value: note },
            { op: 'set', path: '/updatedAt', value: updatedAt },
          ],
        });
        return resource;
      } catch (error) {
        if (error.code === 404 || error.code === 412) return undefined;
        throw error;
      }
    },
    // Saves which cancellation the customer dismissed; skipped if the order was reopened meanwhile.
    dismissCancellation: async (id, cancelledAt) => {
      try {
        await container.item(id, id).patch({
          condition: "FROM c WHERE c.status = 'cancelled'",
          operations: [{ op: 'set', path: '/cancellationSeenAt', value: cancelledAt }],
        });
      } catch (error) {
        if (error.code !== 404 && error.code !== 412) throw error;
      }
    },
    completeOrder: async (id, completedAt, by, phone) => {
      const ownerCondition = by === 'customer' ? ` AND c.customer.phone = '${phone}'` : '';
      try {
        const { resource } = await container.item(id, id).patch({
          condition: `FROM c WHERE c.status = 'picked-up' AND (NOT IS_DEFINED(c.isCompleted) OR c.isCompleted = false)${ownerCondition}`,
          operations: [
            { op: 'set', path: '/isCompleted', value: true },
            { op: 'set', path: '/updatedAt', value: completedAt },
            { op: 'add', path: '/statusHistory/-', value: { status: 'completed', at: completedAt, by } },
          ],
        });
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    setGrindRecord: async (id, record, etag, grinder) => {
      try {
        const { resource } = await container.item(id, id).patch({
          condition: `FROM c WHERE c._etag = ${JSON.stringify(etag)}`,
          operations: [
            { op: 'set', path: '/grindRecord', value: record },
            ...(grinder ? [{ op: 'set', path: '/grinder', value: grinder }] : []),
          ],
        });
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    setNote: async (id, note) => {
      try {
        const { resource } = await container.item(id, id).patch([{ op: 'set', path: '/note', value: note }]);
        return resource;
      } catch (error) {
        if (error.code === 404) return undefined;
        throw error;
      }
    },
    setPhoto: async (id, photo) => {
      try {
        const { resource } = await container.item(id, id).patch([{ op: 'set', path: '/photo', value: photo }]);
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
// Admins sign in with their phone number plus one of these promo codes.
const adminPasscodes = () => parsePasscodes(process.env.ADMIN_PASSCODES);

// Coffee photos live in the Functions storage account (Azurite locally).
let photoBlobs;
async function photoStore() {
  if (!photoBlobs) {
    if (!process.env.AzureWebJobsStorage) throw new Error('Missing AzureWebJobsStorage');
    const container = BlobServiceClient.fromConnectionString(process.env.AzureWebJobsStorage)
      .getContainerClient(photoContainer);
    photoBlobs = container.createIfNotExists().then(() => container, (error) => {
      photoBlobs = undefined;
      throw error;
    });
  }
  const container = await photoBlobs;
  return {
    put: (name, bytes, metadata) => container.getBlockBlobClient(name).uploadData(bytes, {
      blobHTTPHeaders: { blobContentType: 'image/jpeg' },
      metadata,
    }),
    get: async (name) => {
      try {
        return await container.getBlockBlobClient(name).downloadToBuffer();
      } catch (error) {
        if (error.statusCode === 404) return undefined;
        throw error;
      }
    },
    delete: (name) => container.getBlockBlobClient(name).deleteIfExists(),
  };
}

// The public URL of a coffee photo, served by the photo function on this host.
const photoUrlFor = (request) => (id) => `${new URL(request.url).origin}/api/photos/${id}.jpg`;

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
      const menu = menuRepository();
      const settings = settingsRepository();
      const response = await createOrder(
        body,
        repository('COSMOS_CONTAINER'),
        (phone) => findCustomer(phone, settings, body?.passcode, adminPasscodes()),
        (caffeine, beanIds) => loadOrderBeans(menu, caffeine, beanIds),
        () => nextOrderNumber(settings),
        { locks: settings, settings },
        undefined,
        (id) => loadOrderCreamer(menu, id),
      );
      await notifyNewOrder(response, settings, sendPush, (statusCode) => {
        context.warn('Admin order notification failed', { statusCode });
      });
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
      return { ...(await checkPhone(body, settingsRepository(), adminPasscodes())), headers };
    } catch (error) {
      context.error('Phone check failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Phone verification is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('activeOrders', {
  route: 'orders/queue',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      return {
        ...(await withJsonBody((_request, body) => listActiveOrders(
          body,
          repository('COSMOS_CONTAINER'),
          (phone) => findCustomer(phone, settingsRepository(), body?.passcode, adminPasscodes()),
        ))(request, context)),
        headers,
      };
    } catch (error) {
      context.error('Order queue request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'The order queue is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('cancelOrder', {
  route: 'orders/cancel',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      return {
        ...(await withJsonBody((_request, body) => cancelOwnOrder(
          body,
          repository('COSMOS_CONTAINER'),
          (phone) => findCustomer(phone, settingsRepository(), body?.passcode, adminPasscodes()),
        ))(request, context)),
        headers,
      };
    } catch (error) {
      context.error('Order cancellation failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Cancelling orders is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('customerOrderNote', {
  route: 'orders/customer-note',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      return {
        ...(await withJsonBody((_request, body) => updateOwnCustomerNote(
          body,
          repository('COSMOS_CONTAINER'),
          (phone) => findCustomer(phone, settingsRepository(), body?.passcode, adminPasscodes()),
        ))(request, context)),
        headers,
      };
    } catch (error) {
      context.error('Customer order note update failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'The order note is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('completeCustomerOrder', {
  route: 'orders/complete',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      return {
        ...(await withJsonBody((_request, body) => completeOwnOrder(
          body,
          repository('COSMOS_CONTAINER'),
          (phone) => findCustomer(phone, settingsRepository(), body?.passcode, adminPasscodes()),
        ))(request, context)),
        headers,
      };
    } catch (error) {
      context.error('Customer order completion failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Completing the order is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('dismissCustomerCancellation', {
  route: 'orders/cancellation/dismiss',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return { status: 415, headers, jsonBody: { error: 'Content-Type must be application/json.' } };
      }
      return {
        ...(await withJsonBody((_request, body) => dismissOwnCancellation(
          body,
          repository('COSMOS_CONTAINER'),
          (phone) => findCustomer(phone, settingsRepository(), body?.passcode, adminPasscodes()),
        ))(request, context)),
        headers,
      };
    } catch (error) {
      context.error('Cancellation dismissal failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Dismissing the notice is temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('customerOrderPushSubscription', {
  route: 'orders/push-subscription',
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
      return {
        ...(await withJsonBody((_request, body) => saveOwnOrderSubscription(
          body,
          repository('COSMOS_CONTAINER'),
          (phone) => findCustomer(phone, settingsRepository(), body?.passcode, adminPasscodes()),
        ))(request, context)),
        headers,
      };
    } catch (error) {
      context.error('Push subscription failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Notifications are temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('beans', {
  route: 'beans',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (_request, context) => {
    try {
      const response = await getCurrentBeans(menuRepository());
      // The current beans decide which caffeine levels can be ordered, so never serve a cached copy.
      return { ...response, headers: { ...securityHeaders, 'Cache-Control': 'no-store' } };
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

app.http('flavors', {
  route: 'flavors',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (_request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      return { ...(await getAvailableCreamers(menuRepository())), headers };
    } catch (error) {
      context.error('Creamer flavor request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Creamer flavors are temporarily unavailable. Please try again.' } };
    }
  },
});

app.http('shopStatus', {
  route: 'shop-status',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (_request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      return { ...(await getShopStatus(settingsRepository())), headers };
    } catch (error) {
      context.error('Shop status request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'Shop availability is temporarily unavailable.' } };
    }
  },
});

// Azure Functions reserves routes starting with "admin", so admin APIs live under "manage".
function adminHandler(handle) {
  return async (request, context) => {
    const headers = { ...securityHeaders, 'Cache-Control': 'no-store' };
    try {
      const admin = await isAdminPhone(
        request.headers.get('x-admin-phone'),
        request.headers.get('x-admin-passcode'),
        settingsRepository(),
        adminPasscodes(),
      );
      if (!admin) {
        return { status: 401, headers, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };
      }
      return { ...(await handle(request, context)), headers };
    } catch (error) {
      context.error('Admin request failed', { code: typeof error.code === 'number' ? error.code : 'internal' });
      return { status: 503, headers, jsonBody: { error: 'The admin service is temporarily unavailable. Please try again.' } };
    }
  };
}

app.http('manageOrders', {
  route: 'manage/orders',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: adminHandler(() => listOrders(repository('COSMOS_CONTAINER'))),
});

// Parses the JSON body before calling handle(request, body, context), or returns 400.
function withJsonBody(handle) {
  return async (request, context) => {
    let body;
    try {
      body = await request.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return { status: 400, jsonBody: { error: 'The request body must be valid JSON.' } };
    }
    return handle(request, body, context);
  };
}

app.http('manageAdminPush', {
  route: 'manage/push-subscription',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => {
    if (!webPush) return { status: 503, jsonBody: { error: 'Notifications are not available.' } };
    return manageAdminPush(body, request.headers.get('x-admin-phone'), settingsRepository());
  })),
});

function customerNotifier(context, notify) {
  if (!sendPush) return undefined;
  return async (order) => {
    try {
      await notify(order, sendPush);
    } catch (error) {
      // Push errors can echo the subscription endpoint; log only the status code.
      context.warn('Order notification failed', { statusCode: error?.statusCode ?? 'internal' });
    }
  };
}

app.http('manageOrderStatus', {
  route: 'manage/orders/{id}',
  methods: ['PATCH'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body, context) => {
    const orders = repository('COSMOS_CONTAINER');
    const notify = customerNotifier(context, (order, send) => notifyOrderStatus(order, orders, send, photoUrlFor(request)));
    return updateOrderStatus(request.params.id, body, orders, notify);
  })),
});

app.http('manageOrderDetails', {
  route: 'manage/orders/{id}/details',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body, context) => {
    const orders = repository('COSMOS_CONTAINER');
    const notifyCustomer = customerNotifier(context, (order, send) => notifyOrderEdit(order, orders, send));
    return updateOrderDetails(
      request.params.id,
      body,
      orders,
      (caffeine, beanIds) => loadOrderBeans(menuRepository(), caffeine, beanIds),
      (id) => loadOrderCreamer(menuRepository(), id),
      { notifyCustomer },
    );
  })),
});

app.http('manageOrderNote', {
  route: 'manage/orders/{id}/note',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    setOrderNote(request.params.id, body, repository('COSMOS_CONTAINER'))
  ))),
});

app.http('manageOrderShotRating', {
  route: 'manage/orders/{id}/shot-rating',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    setOrderShotDetails(request.params.id, body, repository('COSMOS_CONTAINER'), settingsRepository())
  ))),
});

app.http('manageOrderGrindHistory', {
  route: 'manage/orders/{id}/grind-history',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: adminHandler((request) => getGrindHistory(
    request.params.id, repository('COSMOS_CONTAINER'), { menu: menuRepository(), settings: settingsRepository() },
  )),
});

app.http('manageOrderComplete', {
  route: 'manage/orders/{id}/complete',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: adminHandler((request) => completeOrder(request.params.id, repository('COSMOS_CONTAINER'))),
});

app.http('manageOrderGrind', {
  route: 'manage/orders/{id}/grind',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    setOrderGrindSize(request.params.id, body, repository('COSMOS_CONTAINER'), settingsRepository())
  ))),
});

app.http('manageOrderHalfCaffGrind', {
  route: 'manage/orders/{id}/half-caff-grind',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    setHalfCaffGrindSize(request.params.id, body, repository('COSMOS_CONTAINER'), settingsRepository())
  ))),
});

// The body is the JPEG itself, not JSON.
app.http('manageOrderPhoto', {
  route: 'manage/orders/{id}/photo',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(async (request) => {
    if (Number(request.headers.get('content-length')) > maxPhotoBytes) {
      return { status: 413, jsonBody: { error: 'The photo is too large.' } };
    }
    const bytes = Buffer.from(await request.arrayBuffer());
    return saveOrderPhoto(
      request.params.id,
      request.headers.get('content-type'),
      bytes,
      repository('COSMOS_CONTAINER'),
      await photoStore(),
    );
  }),
});

app.http('photo', {
  route: 'photos/{name}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (request, context) => {
    try {
      const response = await getPhoto(request.params.name, await photoStore());
      return { ...response, headers: { ...securityHeaders, 'Cache-Control': 'no-store', ...response.headers } };
    } catch (error) {
      context.error('Photo request failed', { code: error.statusCode ?? 'internal' });
      return { status: 503, headers: { ...securityHeaders, 'Cache-Control': 'no-store' }, jsonBody: { error: 'Photos are temporarily unavailable.' } };
    }
  },
});

app.http('manageMenu', {
  route: 'manage/menu',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: adminHandler(() => getMenu(menuRepository(), settingsRepository())),
});

app.http('manageShopStatus', {
  route: 'manage/shop-status',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((_request, body) => updateShopSettings(body, settingsRepository()))),
});

app.http('manageGrinders', {
  route: 'manage/grinders',
  methods: ['POST', 'PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody(async (request, body) => {
    const settings = settingsRepository();
    const result = await setGrinderProfile(body, settings, request.method === 'POST');
    if (result.status !== 200 && result.status !== 201) return result;
    return { ...(await getMenu(menuRepository(), settings)), status: result.status };
  })),
});

app.http('manageBeans', {
  route: 'manage/beans',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((_request, body) => createBean(body, menuRepository(), settingsRepository()))),
});

app.http('manageFlavors', {
  route: 'manage/flavors',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((_request, body) => createCreamer(body, menuRepository()))),
});

app.http('manageFlavor', {
  route: 'manage/flavors/{id}',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => updateCreamer(request.params.id, body, menuRepository()))),
});

app.http('manageFlavorAvailability', {
  route: 'manage/flavors/{id}/availability',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => setCreamerAvailability(request.params.id, body, menuRepository()))),
});

app.http('manageFlavorArchive', {
  route: 'manage/flavors/{id}/archive',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => setCreamerArchived(request.params.id, body, menuRepository()))),
});

app.http('manageBean', {
  route: 'manage/beans/{id}',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    updateBean(request.params.id, body, menuRepository(), settingsRepository())
  ))),
});

app.http('manageBeanGrind', {
  route: 'manage/beans/{id}/grind',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    setBeanGrindSize(request.params.id, body, menuRepository(), settingsRepository())
  ))),
});

app.http('manageCurrentBean', {
  route: 'manage/current-bean',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((_request, body) => setCurrentBean(body, menuRepository()))),
});

app.http('manageBeanArchive', {
  route: 'manage/beans/{id}/archive',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => setBeanArchived(request.params.id, body, menuRepository()))),
});

app.http('manageHalfCaffBlend', {
  route: 'manage/half-caff-blends',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((_request, body) => setHalfCaffBlend(body, menuRepository(), settingsRepository()))),
});

app.http('manageHalfCaffBlendArchive', {
  route: 'manage/half-caff-blends/{caffeinatedBeanId}/{decafBeanId}/archive',
  methods: ['PUT'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((request, body) => (
    setHalfCaffBlendArchived(request.params.caffeinatedBeanId, request.params.decafBeanId, body, menuRepository())
  ))),
});

app.http('removeManageHalfCaffBlend', {
  route: 'manage/half-caff-blends/{caffeinatedBeanId}/{decafBeanId}',
  methods: ['DELETE'],
  authLevel: 'anonymous',
  handler: adminHandler((request) => (
    removeHalfCaffBlend(request.params.caffeinatedBeanId, request.params.decafBeanId, menuRepository())
  )),
});

app.http('managePhones', {
  route: 'manage/phones',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: adminHandler(withJsonBody((_request, body) => addPhone(body, settingsRepository()))),
});

// The phone number is passed as digits only, without the leading "+".
app.http('managePhone', {
  route: 'manage/phones/{digits}',
  methods: ['DELETE', 'PUT'],
  authLevel: 'anonymous',
  handler: adminHandler((request, context) => (
    request.method === 'DELETE'
      ? removePhone(request.params.digits, settingsRepository())
      : withJsonBody((req, body) => updatePhone(req.params.digits, body, settingsRepository()))(request, context)
  )),
});
