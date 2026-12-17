import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedPhonesId, checkPhone, findCustomer, isAdminPhone, parsePasscodes, passcodeMatches,
} from '../src/allowed-phones.js';

const repository = (document) => ({
  async read(id) { return id === allowedPhonesId ? document : undefined; },
});
const passcode = 'promo-123';
const passcodes = [passcode];
const adminList = () => repository({ phones: [
  { phone: '+1 (234) 567-8901', name: 'Admin', isAdmin: true },
  { phone: '+12345678900', name: 'Developer', isAdmin: false },
  { phone: '+19998887777', name: 'Legacy' },
  { phone: '+18887776666', name: 'Text flag', isAdmin: 'true' },
] });

test('accepts only configured passcodes of at least 8 characters', () => {
  const configured = parsePasscodes(` ${'a'.repeat(8)} , seven77, ${'b'.repeat(40)}`);
  assert.deepEqual(configured, ['a'.repeat(8), 'b'.repeat(40)]);
  assert.equal(passcodeMatches('a'.repeat(8), configured), true);
  assert.equal(passcodeMatches('b'.repeat(40), configured), true);
  for (const value of ['seven77', '', undefined, 12345678]) {
    assert.equal(passcodeMatches(value, configured), false, String(value));
  }
  assert.equal(passcodeMatches('a'.repeat(8), parsePasscodes(undefined)), false);
});

test('finds a named customer', async () => {
  const list = repository({ phones: [{ phone: '+1 (234) 567-8900', name: ' Customer ' }] });
  assert.deepEqual(await findCustomer('+12345678900', list), { phone: '+12345678900', name: 'Customer' });
  assert.deepEqual(await checkPhone({ phone: '+12345678900' }, list), {
    status: 200, jsonBody: { allowed: true, name: 'Customer', isAdmin: false },
  });
  assert.equal((await checkPhone({ phone: '+19998887777' }, list)).status, 403);
  assert.equal((await checkPhone({ phone: 'bad' }, list)).status, 400);
});

test('rejects missing, malformed, or duplicate entries', async () => {
  for (const document of [
    undefined, { phones: '+12345678900' }, { phones: ['+12345678900'] },
    { phones: [{ phone: '+12345678900' }] },
    { phones: [{ phone: '+12345678900', name: null }] },
    { phones: [{ phone: '+12345678900', name: 'x'.repeat(81) }] },
    { phones: [{ phone: '+12345678900', name: 'A' }, { phone: '+1 (234) 567-8900', name: 'B' }] },
  ]) {
    assert.equal(await findCustomer('+12345678900', repository(document)), null);
    assert.equal((await checkPhone({ phone: '+12345678900' }, repository(document))).status, 403);
  }
});

test('approves explicitly blank names without returning a name to show', async () => {
  const phone = '+12345678900';
  for (const name of ['', '  ']) {
    const list = repository({ phones: [{ phone, name }] });
    assert.deepEqual(await findCustomer(phone, list), { phone, name: '' });
    assert.deepEqual(await checkPhone({ phone }, list), { status: 200, jsonBody: { allowed: true, isAdmin: false } });
  }
});

test('admins need the promo code; without it they get the same answer as numbers not in the club', async () => {
  const list = adminList();
  const notInClub = await checkPhone({ phone: '+10000000000', passcode }, list, passcodes);
  assert.equal(notInClub.status, 403);
  for (const wrong of [undefined, '', 'wrong-code', ` ${passcode}`, 12345678]) {
    assert.deepEqual(await checkPhone({ phone: '+12345678901', passcode: wrong }, list, passcodes), notInClub);
    assert.equal(await findCustomer('+12345678901', list, wrong, passcodes), null);
  }
  // Without configured passcodes no admin can sign in.
  assert.deepEqual(await checkPhone({ phone: '+12345678901', passcode }, list, []), notInClub);
  assert.deepEqual(await checkPhone({ phone: '+12345678901', passcode }, list, passcodes), {
    status: 200, jsonBody: { allowed: true, name: 'Admin', isAdmin: true },
  });
  assert.deepEqual(await findCustomer('+12345678901', list, passcode, passcodes), { phone: '+12345678901', name: 'Admin' });
  // Everyone else ignores the promo code, so it never makes them admins.
  for (const phone of ['+12345678900', '+19998887777', '+18887776666']) {
    for (const value of [undefined, passcode, 'wrong-code']) {
      const { status, jsonBody } = await checkPhone({ phone, passcode: value }, list, passcodes);
      assert.equal(status, 200, phone);
      assert.equal(jsonBody.isAdmin, false, phone);
    }
  }
});

test('grants admin API access only to admin numbers with the promo code', async () => {
  const list = adminList();
  assert.equal(await isAdminPhone('+1 (234) 567-8901', passcode, list, passcodes), true);
  for (const wrong of [undefined, '', 'wrong-code']) {
    assert.equal(await isAdminPhone('+12345678901', wrong, list, passcodes), false, String(wrong));
  }
  assert.equal(await isAdminPhone('+12345678901', passcode, list, []), false);
  for (const value of ['+12345678900', '+19998887777', '+18887776666', '+10000000000', 'bad', '', null, undefined]) {
    assert.equal(await isAdminPhone(value, passcode, list, passcodes), false, String(value));
  }
  assert.equal(await isAdminPhone('+12345678901', passcode, repository(undefined), passcodes), false);
});

test('HTTP handlers enforce admin promo codes with the same club-membership error', async (t) => {
  const { app } = await import('@azure/functions');
  const { CosmosClient } = await import('@azure/cosmos');
  const previousEnv = process.env;
  process.env = {
    ...previousEnv,
    AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
    KOPI_COSMOS_EMULATOR: 'true',
    WEBSITE_INSTANCE_ID: '',
    COSMOS_ENDPOINT: '',
    COSMOS_DATABASE: 'kopi-test',
    COSMOS_MENU_CONTAINER: 'menu',
    COSMOS_SETTINGS_CONTAINER: 'settings',
    COSMOS_CONTAINER: 'orders',
    ADMIN_PASSCODES: passcode,
    WEB_PUSH_PUBLIC_KEY: '',
  };
  t.after(() => { process.env = previousEnv; });

  const handlers = new Map();
  const list = adminList();
  const readOrders = t.mock.fn(async () => ({ resources: [] }));
  t.mock.method(app, 'http', (_name, { route, handler }) => handlers.set(route, handler));
  t.mock.method(CosmosClient.prototype, 'database', () => ({
    container(name) {
      if (name === 'settings') {
        return { item: (id) => ({ read: async () => ({ resource: await list.read(id) }) }) };
      }
      assert.equal(name, 'orders');
      return { items: { query: () => ({ fetchAll: readOrders }) } };
    },
  }));
  await import('../src/functions.js');

  const context = { error: t.mock.fn() };
  const nonmember = await handlers.get('check-phone')({
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: async () => ({ phone: '+10000000000' }),
  }, context);
  assert.equal(nonmember.status, 403);
  assert.deepEqual(nonmember.jsonBody, { error: 'Your phone number is not part of the Kopi club yet.' });

  const deniedCredentials = [
    ['+12345678901', undefined],
    ['+12345678901', ''],
    ['+12345678901', 'wrong-code'],
    ['+12345678900', passcode],
    ['+10000000000', passcode],
  ];
  for (const [route, handler] of handlers) {
    if (!route.startsWith('manage/')) continue;
    for (const [phone, code] of deniedCredentials) {
      const headers = new Headers({ 'X-Admin-Phone': phone });
      if (code !== undefined) headers.set('X-Admin-Passcode', code);
      const denied = await handler({ headers }, context);
      assert.equal(denied.status, 401, route);
      assert.deepEqual(denied.jsonBody, nonmember.jsonBody, route);
    }
  }
  assert.equal(readOrders.mock.callCount(), 0);

  const authorized = await handlers.get('manage/orders')({
    headers: new Headers({ 'X-Admin-Phone': '+12345678901', 'X-Admin-Passcode': passcode }),
  }, context);
  assert.equal(authorized.status, 200);
  assert.deepEqual(authorized.jsonBody, { orders: [] });
  assert.equal(readOrders.mock.callCount(), 1);

  for (const route of ['orders/customer-note', 'orders/complete']) {
    for (const [phone, code, status] of [
      ['+12345678901', undefined, 403],
      ['+12345678901', '', 403],
      ['+12345678901', 'wrong-code', 403],
      ['+10000000000', passcode, 403],
      ['+12345678901', passcode, 409],
      ['+12345678900', undefined, 409],
    ]) {
      const readsBefore = readOrders.mock.callCount();
      const response = await handlers.get(route)({
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ phone, passcode: code, number: 'K-001', customerNote: 'Thank you' }),
      }, context);
      assert.equal(response.status, status, route);
      if (status === 403) assert.deepEqual(response.jsonBody, nonmember.jsonBody, route);
      // Authorized requests reach the empty order store and return 409, not an auth error.
      assert.equal(readOrders.mock.callCount(), readsBefore + (status === 409 ? 1 : 0), route);
    }
  }
  assert.equal(context.error.mock.callCount(), 0);
});
