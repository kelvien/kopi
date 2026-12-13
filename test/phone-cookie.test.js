import test from 'node:test';
import assert from 'node:assert/strict';
import { clearStoredPhone, getStoredCustomer, storeCustomer } from '../app/phone-cookie.js';

test('stores the phone and greeting name in one persistent secure cookie', () => {
  let written = '';
  globalThis.window = { location: { protocol: 'https:' } };
  globalThis.document = {
    get cookie() { return `other=value; ${written.split(';')[0]}`; },
    set cookie(value) { written = value; },
  };
  try {
    const customer = { phone: '+12345678900', name: 'Zo\u00eb; & "A"', passcode: null };
    assert.deepEqual(storeCustomer(customer.phone, customer.name), customer);
    assert.match(written, /^kopi-phone=[^;]+; Path=\/; Max-Age=2592000; SameSite=Lax; Secure$/);
    assert.deepEqual(getStoredCustomer(), customer);
    // Admins keep their promo code with the phone.
    const admin = { phone: '+12345678901', name: 'Admin', passcode: 'promo; =code"' };
    assert.deepEqual(storeCustomer(admin.phone, admin.name, admin.passcode), admin);
    assert.deepEqual(getStoredCustomer(), admin);
    clearStoredPhone();
    assert.match(written, /Max-Age=0/);
    assert.equal(getStoredCustomer(), null);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test('accepts a legacy phone-only cookie and ignores malformed cookie data', () => {
  let value = '+12345678900';
  globalThis.document = { get cookie() { return `kopi-phone=${value}`; } };
  try {
    assert.deepEqual(getStoredCustomer(), { phone: value, name: null, passcode: null });
    for (const invalid of ['%FF', '%7B', '%7B%22phone%22%3A123%7D']) {
      value = invalid;
      assert.equal(getStoredCustomer(), null);
    }
  } finally {
    delete globalThis.document;
  }
});

test('reports blocked cookies', () => {
  globalThis.window = { location: { protocol: 'http:' } };
  globalThis.document = {
    get cookie() { return ''; },
    set cookie(_value) {},
  };
  try {
    assert.throws(() => storeCustomer('+12345678900', 'Test'), /Enable cookies/);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});
