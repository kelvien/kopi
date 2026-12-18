import test from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableCreamers, loadOrderCreamer, publicOrderCreamer } from '../src/creamers.js';
import { createCreamer, getMenu, setCreamerArchived, setCreamerAvailability, updateCreamer } from '../src/menu-admin.js';
import { businessDate, createOrder, listActiveOrders, orderCounterId, publicCustomerOrder } from '../src/orders.js';
import { adminOrder } from '../src/admin.js';
import { memoryRepositories, samplePhone } from './memory-repositories.js';

const draft = { flavor: ' Vanilla ', manufacturer: ' Test Creamery ', available: true };

test('admins add, edit and independently mark multiple creamer flavors available', async () => {
  const { menu } = memoryRepositories();
  const first = await createCreamer(draft, menu);
  assert.equal(first.status, 201);
  const flavor = first.jsonBody.flavor;
  assert.deepEqual(flavor, {
    id: 'creamer--vanilla--test-creamery', flavor: 'Vanilla', manufacturer: 'Test Creamery', available: true, archived: false,
  });
  assert.equal((await createCreamer(draft, menu)).status, 409);
  const second = (await createCreamer({ ...draft, manufacturer: 'Another Creamery' }, menu)).jsonBody.flavor;
  assert.equal((await getAvailableCreamers(menu)).jsonBody.flavors.length, 2);
  assert.equal((await setCreamerAvailability(second.id, { available: false }, menu)).status, 200);
  assert.deepEqual((await getAvailableCreamers(menu)).jsonBody.flavors, [
    { id: flavor.id, flavor: 'Vanilla', manufacturer: 'Test Creamery' },
  ]);
  assert.equal((await getMenu(menu, menu)).jsonBody.flavors.length, 2);
  const updated = await updateCreamer(flavor.id, { flavor: 'Caramel', manufacturer: 'New Creamery', available: false }, menu);
  assert.equal(updated.status, 200);
  assert.equal(updated.jsonBody.flavor.id, flavor.id);
  assert.deepEqual((await getAvailableCreamers(menu)).jsonBody.flavors, []);
  assert.equal((await menu.read(flavor.id)).type, 'creamerFlavor');
});

test('rejects invalid flavor records and never modifies non-flavor Cosmos items', async () => {
  const { menu } = memoryRepositories();
  for (const invalid of [null, [], {}, { ...draft, flavor: ' ' }, { ...draft, manufacturer: '' },
    { ...draft, flavor: 'x'.repeat(121) }, { ...draft, manufacturer: 'x'.repeat(121) },
    { ...draft, available: 'true' }, { ...draft, available: undefined }, { ...draft, flavor: '!!!' }]) {
    assert.equal((await createCreamer(invalid, menu)).status, 400);
  }
  for (const id of ['missing', 'current-beans', 'local-test-bean', 'allowed-phones']) {
    assert.equal((await updateCreamer(id, draft, menu)).status, 404);
    assert.equal((await setCreamerAvailability(id, { available: true }, menu)).status, 404);
    assert.equal(await loadOrderCreamer(menu, id), null);
  }
  const flavor = (await createCreamer(draft, menu)).jsonBody.flavor;
  assert.equal((await setCreamerAvailability(flavor.id, { available: 'yes' }, menu)).status, 400);
  assert.equal((await updateCreamer(flavor.id, { ...draft, manufacturer: '' }, menu)).status, 400);
});

test('unavailable and malformed records do not appear in public options or pass order validation', async () => {
  const { menu } = memoryRepositories();
  for (const document of [
    { id: 'missing-name', type: 'creamerFlavor', available: true, manufacturer: 'Test' },
    { id: 'unavailable', type: 'creamerFlavor', flavor: 'Vanilla', manufacturer: 'Test', available: false },
    { id: 'archived', type: 'creamerFlavor', flavor: 'Vanilla', manufacturer: 'Test', available: true, archived: true },
    { id: 'wrong-type', type: 'bean', flavor: 'Vanilla', manufacturer: 'Test', available: true },
    { id: 'Bad/ID', type: 'creamerFlavor', flavor: 'Vanilla', manufacturer: 'Test', available: true },
  ]) {
    await menu.upsert(document);
    assert.equal(await loadOrderCreamer(menu, document.id), null);
  }
  assert.deepEqual((await getAvailableCreamers(menu)).jsonBody.flavors, []);
});

test('archiving keeps a flavor recoverable but prevents selection and availability edits until restored', async () => {
  const { menu } = memoryRepositories();
  const { flavor } = (await createCreamer(draft, menu)).jsonBody;
  assert.equal((await setCreamerArchived(flavor.id, { archived: null }, menu)).status, 400);
  assert.equal((await setCreamerArchived('local-test-bean', { archived: true }, menu)).status, 404);

  assert.deepEqual((await setCreamerArchived(flavor.id, { archived: true }, menu)).jsonBody.flavor, {
    ...flavor, available: false, archived: true,
  });
  assert.deepEqual((await getMenu(menu, menu)).jsonBody.flavors, [{ ...flavor, available: false, archived: true }]);
  assert.deepEqual((await getAvailableCreamers(menu)).jsonBody.flavors, []);
  assert.equal(await loadOrderCreamer(menu, flavor.id), null);
  assert.equal((await setCreamerAvailability(flavor.id, { available: true }, menu)).status, 409);
  assert.equal((await updateCreamer(flavor.id, draft, menu)).status, 409);

  assert.deepEqual((await setCreamerArchived(flavor.id, { archived: false }, menu)).jsonBody.flavor, { ...flavor, available: false });
  assert.equal(await loadOrderCreamer(menu, flavor.id), null);
  await setCreamerAvailability(flavor.id, { available: true }, menu);
  await setCreamerArchived(flavor.id, { archived: false }, menu);
  assert.equal((await loadOrderCreamer(menu, flavor.id)).name, 'Vanilla');
});

test('conditional admin writes report conflicts and unexpected Cosmos failures propagate', async () => {
  const { menu } = memoryRepositories();
  const flavor = (await createCreamer(draft, menu)).jsonBody.flavor;
  for (const code of [404, 412]) {
    const repository = { ...menu, replace: async () => { throw Object.assign(new Error('Changed'), { code }); } };
    assert.equal((await updateCreamer(flavor.id, draft, repository)).status, 409);
    assert.equal((await setCreamerAvailability(flavor.id, { available: false }, repository)).status, 409);
  }
  await assert.rejects(createCreamer({ ...draft, flavor: 'New' }, {
    create: async () => { throw new Error('Cosmos unavailable'); },
  }), /Cosmos unavailable/);
});

test('new orders validate availability, snapshot flavor/manufacturer, and retry after menu edits', async () => {
  const { menu, orders } = memoryRepositories();
  const flavor = (await createCreamer(draft, menu)).jsonBody.flavor;
  const body = {
    requestId: '01234567-89ab-4cde-8f01-23456789abcd', coffee: 'latte', caffeine: 2, phone: samplePhone,
    creamer: { flavor: flavor.id, amount: 50, name: 'Forged', manufacturer: 'Forged' },
  };
  const customer = async (phone) => ({ phone, name: 'Customer' });
  const place = (request) => createOrder(request, orders, customer, undefined, undefined, { locks: menu, settings: menu }, undefined,
    (id) => loadOrderCreamer(menu, id));
  const result = await place(body);
  assert.equal(result.status, 201);
  const snapshot = { flavor: flavor.id, name: 'Vanilla', manufacturer: 'Test Creamery', amount: 50 };
  assert.deepEqual(result.jsonBody.order.creamer, snapshot);
  const saved = await orders.read(body.requestId);
  assert.deepEqual(saved.creamer, snapshot);
  assert.deepEqual(adminOrder(saved).creamer, snapshot);
  assert.deepEqual(publicCustomerOrder(saved).creamer, snapshot);
  const queue = await listActiveOrders({ phone: samplePhone }, orders, customer);
  assert.deepEqual(queue.jsonBody.orders[0].creamer, snapshot);
  await updateCreamer(flavor.id, { flavor: 'Renamed', manufacturer: 'Changed', available: false }, menu);
  const retry = await place(body);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.jsonBody, result.jsonBody);
  assert.equal((await place({ ...body, creamer: { flavor: 'another', amount: 50 } })).status, 409);
});

test('rejects missing/unavailable flavors without holding the order slot, but permits no creamer', async () => {
  const { menu, orders } = memoryRepositories();
  const flavor = (await createCreamer({ ...draft, available: false }, menu)).jsonBody.flavor;
  const body = { requestId: '01234567-89ab-4cde-8f01-23456789abcd', coffee: 'latte', caffeine: 2, phone: samplePhone };
  const place = (creamer, load = (id) => loadOrderCreamer(menu, id)) => createOrder(
    { ...body, creamer }, orders, async (phone) => ({ phone, name: 'Customer' }),
    undefined, undefined, { locks: menu, settings: menu }, undefined, load,
  );
  for (const id of [flavor.id, 'missing', 'local-test-bean']) {
    assert.equal((await place({ flavor: id, amount: 50 })).status, 400);
    assert.equal(await orders.read(body.requestId), undefined);
    assert.equal(await menu.read(`active-order:${samplePhone}`), undefined);
  }
  await assert.rejects(place({ flavor: flavor.id, amount: 50 }, async () => { throw new Error('Cosmos unavailable'); }), /Cosmos unavailable/);
  assert.equal(await menu.read(`active-order:${samplePhone}`), undefined);
  assert.equal((await place(null)).status, 201);
});

test('legacy orders retain their old flavor IDs and do not expose extra fields', () => {
  const legacy = { flavor: 'gingerbread', amount: 25, private: 'hidden' };
  assert.deepEqual(publicOrderCreamer(legacy), { flavor: 'gingerbread', amount: 25 });
  assert.deepEqual(publicOrderCreamer({ ...legacy, name: 'Gingerbread', manufacturer: 'Test' }),
    { flavor: 'gingerbread', amount: 25, name: 'Gingerbread', manufacturer: 'Test' });
});

test('HTTP menu routes use Cosmos, enforce admin auth, and stop orders when the shop is closed', async (t) => {
  const { app } = await import('@azure/functions');
  const { CosmosClient } = await import('@azure/cosmos');
  const previousEnv = process.env;
  process.env = {
    ...previousEnv, AZURE_FUNCTIONS_ENVIRONMENT: 'Development', KOPI_COSMOS_EMULATOR: 'true',
    WEBSITE_INSTANCE_ID: '', COSMOS_DATABASE: 'kopi-test', COSMOS_MENU_CONTAINER: 'menu',
    COSMOS_CONTAINER: 'orders', COSMOS_SETTINGS_CONTAINER: 'settings',
    ADMIN_PASSCODES: 'test-admin-passcode', WEB_PUSH_PUBLIC_KEY: '',
  };
  t.after(() => { process.env = previousEnv; });
  const { menu, orders } = memoryRepositories();
  const { menu: settings } = memoryRepositories();
  const adminPhone = '+12345678901';
  const stalePhone = '+19998887777';
  await menu.upsert({ id: 'allowed-phones', phones: [{ phone: stalePhone, name: 'Revoked', isAdmin: true }] });
  await menu.upsert({ id: 'shop-status', open: false });
  await settings.upsert({ id: 'allowed-phones', phones: [
    { phone: adminPhone, name: 'Admin', isAdmin: true }, { phone: samplePhone, name: 'Customer', isAdmin: false },
  ] });
  const handlers = new Map();
  t.mock.method(app, 'http', (_name, { route, handler }) => handlers.set(route, handler));
  let failQuery = false;
  t.mock.method(CosmosClient.prototype, 'database', () => ({
    container(name) {
      const repository = { menu, orders, settings }[name];
      assert.ok(repository);
      return {
        item: (id) => ({
          read: async () => ({ resource: await repository.read(id) }),
          replace: (document, options) => repository.replace(document, options.accessCondition.condition),
          delete: (options) => repository.delete(id, options.accessCondition.condition),
        }),
        items: {
          create: (document) => repository.create(document),
          upsert: (document) => repository.upsert(document),
          query: (query) => ({
            async fetchAll() {
              if (failQuery) throw Object.assign(new Error('Unavailable'), { code: 503 });
              if (name === 'orders') return { resources: [] };
              const type = query.parameters.find((parameter) => parameter.name === '@type').value;
              const list = { bean: menu.listBeans, halfCaffBlend: menu.listBlends, creamerFlavor: menu.listCreamers }[type];
              return { resources: await list() };
            },
          }),
        },
      };
    },
  }));
  await import('../src/functions.js');
  const context = { error: t.mock.fn() };
  const request = (body, id) => ({
    headers: new Headers({ 'Content-Type': 'application/json', 'X-Admin-Phone': adminPhone, 'X-Admin-Passcode': 'test-admin-passcode' }),
    params: { id }, json: async () => body,
  });
  const call = (route, body, id) => handlers.get(route)(request(body, id), context);
  assert.equal((await handlers.get('manage/flavors')({ headers: new Headers() }, context)).status, 401);
  assert.equal((await call('check-phone', { phone: stalePhone })).status, 403);
  const created = await call('manage/flavors', draft);
  assert.equal(created.status, 201);
  const id = created.jsonBody.flavor.id;
  assert.equal((await menu.read(id)).flavor, 'Vanilla');
  assert.equal(await settings.read(id), undefined);
  const listed = await call('flavors');
  assert.equal(listed.headers['Cache-Control'], 'no-store');
  assert.deepEqual(listed.jsonBody.flavors, [{ id, flavor: 'Vanilla', manufacturer: 'Test Creamery' }]);
  assert.equal((await call('manage/menu')).jsonBody.flavors[0].available, true);
  const grinder = await handlers.get('manage/grinders')({ ...request({ name: 'New grinder' }), method: 'POST' }, context);
  assert.equal(grinder.status, 201);
  const grinderId = grinder.jsonBody.activeGrinderId;
  assert.equal((await settings.read('settings:grinder')).activeGrinderId, grinderId);
  assert.equal(await menu.read('settings:grinder'), undefined);
  const bean = await call('manage/beans', { name: 'New bean', caffeine: 'caffeinated', grinderId, initialGrindSize: 17 });
  assert.equal(bean.status, 201);
  const beanId = bean.jsonBody.bean.id;
  assert.equal((await menu.read(beanId)).initialGrinds[grinderId], 17);
  for (const route of ['manage/beans/{id}/archive', 'manage/flavors/{id}/archive']) {
    assert.equal((await handlers.get(route)({ headers: new Headers() }, context)).status, 401);
  }
  assert.deepEqual((await call('manage/beans/{id}/archive', { archived: true }, beanId)).jsonBody.archivedBeanIds, [beanId]);
  const blendPair = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf' };
  assert.equal((await call('manage/half-caff-blends', { ...blendPair, initialGrindSize: 13 })).status, 200);
  const blendArchive = handlers.get('manage/half-caff-blends/{caffeinatedBeanId}/{decafBeanId}/archive');
  assert.equal((await blendArchive({ headers: new Headers() }, context)).status, 401);
  const archiveBlend = (archived) => blendArchive({ ...request({ archived }), params: blendPair }, context);
  assert.deepEqual((await archiveBlend(true)).jsonBody, { archived: true });
  assert.deepEqual((await call('beans')).jsonBody.blends, []);
  assert.deepEqual((await archiveBlend(false)).jsonBody, { archived: false });
  assert.deepEqual((await call('beans')).jsonBody.blends, [blendPair]);
  const orderBody = {
    requestId: '01234567-89ab-4cde-8f01-23456789abcd', coffee: 'latte', caffeine: 2, phone: samplePhone,
    creamer: { flavor: id, amount: 50 },
  };
  const lockId = `active-order:${samplePhone}`;
  await settings.create({ id: lockId, orderId: 'in-flight', at: new Date().toISOString() });
  assert.equal((await call('orders', orderBody)).status, 409);
  await settings.delete(lockId, (await settings.read(lockId))._etag);
  const date = businessDate();
  await menu.create({ id: orderCounterId, date, last: 40 });
  await settings.create({ id: orderCounterId, date, last: 12 });
  const order = await call('orders', orderBody);
  assert.equal(order.status, 201);
  assert.equal(order.jsonBody.order.number, 'K-013');
  assert.equal((await settings.read(orderCounterId)).last, 13);
  assert.equal((await menu.read(orderCounterId)).last, 40);
  assert.equal((await settings.read(lockId)).orderId, order.jsonBody.order.id);
  assert.equal(await menu.read(lockId), undefined);
  assert.equal(order.jsonBody.order.creamer.name, 'Vanilla');
  assert.equal(order.jsonBody.order.creamer.manufacturer, 'Test Creamery');
  assert.equal((await call('shop-status')).jsonBody.open, true);
  assert.equal((await handlers.get('manage/shop-status')({ headers: new Headers() }, context)).status, 401);
  assert.equal((await call('manage/shop-status', { open: false })).status, 200);
  const schedule = { enabled: true, days: [1, 3, 5], opensAt: '08:00', closesAt: '14:00' };
  const updatedShop = await call('manage/shop-status', { schedule });
  assert.equal(updatedShop.status, 200);
  assert.deepEqual(updatedShop.jsonBody, { open: false, schedule, timeZone: 'America/New_York' });
  assert.deepEqual((await settings.read('shop-status')).schedule, schedule);
  assert.equal((await menu.read('shop-status')).schedule, undefined);
  assert.deepEqual((await call('manage/menu')).jsonBody.shop, updatedShop.jsonBody);
  assert.equal((await call('shop-status')).jsonBody.open, false);
  const closedOrder = await call('orders', {
    requestId: '11234567-89ab-4cde-8f01-23456789abcd',
    coffee: 'latte', caffeine: 2, phone: samplePhone, creamer: null,
  });
  assert.equal(closedOrder.status, 409);
  assert.equal(closedOrder.jsonBody.error, 'Closed for now. Back brewing soon.');
  assert.equal((await call('manage/flavors/{id}', { ...draft, flavor: 'Caramel' }, id)).status, 200);
  assert.equal((await call('manage/flavors/{id}/availability', { available: false }, id)).status, 200);
  assert.equal((await call('manage/flavors/{id}/archive', { archived: true }, id)).jsonBody.flavor.archived, true);
  assert.deepEqual((await call('flavors')).jsonBody.flavors, []);
  failQuery = true;
  assert.equal((await call('flavors')).status, 503);
  assert.equal(context.error.mock.callCount(), 1);
});
