import test from 'node:test';
import assert from 'node:assert/strict';
import { clearStoredPhone, getStoredPhone, storePhone } from '../app/phone-cookie.js';

test('stores a persistent secure cookie and reads the saved phone', () => {
  let written = '';
  globalThis.window = { location: { protocol: 'https:' } };
  globalThis.document = {
    get cookie() { return `other=value; ${written.split(';')[0]}`; },
    set cookie(value) { written = value; },
  };
  try {
    storePhone('+12345678900');
    assert.match(written, /^kopi-phone=\+12345678900; Path=\/; Max-Age=2592000; SameSite=Lax; Secure$/);
    assert.equal(getStoredPhone(), '+12345678900');
    clearStoredPhone();
    assert.match(written, /Max-Age=0/);
    assert.equal(getStoredPhone(), null);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test('reports blocked cookies and ignores malformed saved numbers', () => {
  globalThis.window = { location: { protocol: 'http:' } };
  globalThis.document = {
    get cookie() { return 'kopi-phone=invalid'; },
    set cookie(_value) {},
  };
  try {
    assert.equal(getStoredPhone(), null);
    assert.throws(() => storePhone('+12345678900'), /Enable cookies/);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});
