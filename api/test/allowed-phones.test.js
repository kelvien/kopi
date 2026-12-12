import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedPhonesId, isAllowedPhone } from '../src/allowed-phones.js';

const repository = (document) => ({
  async read(id) { return id === allowedPhonesId ? document : undefined; },
});

test('allows listed numbers, ignoring formatting in the list', async () => {
  const list = repository({ id: allowedPhonesId, phones: ['+1 (234) 567-8900', 'bad', 42] });
  assert.equal(await isAllowedPhone('+12345678900', list), true);
  assert.equal(await isAllowedPhone('+19998887777', list), false);
});

test('rejects everyone when the list is missing or malformed', async () => {
  assert.equal(await isAllowedPhone('+12345678900', repository(undefined)), false);
  assert.equal(await isAllowedPhone('+12345678900', repository({ phones: '+12345678900' })), false);
});
