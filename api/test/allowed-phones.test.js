import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedPhonesId, checkPhone, findCustomer } from '../src/allowed-phones.js';

const repository = (document) => ({
  async read(id) { return id === allowedPhonesId ? document : undefined; },
});

test('finds a named customer, ignoring formatting in the list', async () => {
  const list = repository({ phones: [{ phone: '+1 (234) 567-8900', name: ' Customer ' }] });
  assert.deepEqual(await findCustomer('+12345678900', list), { phone: '+12345678900', name: 'Customer' });
  assert.deepEqual(await checkPhone({ phone: '+12345678900' }, list), { status: 200, jsonBody: { allowed: true } });
  assert.equal((await checkPhone({ phone: '+19998887777' }, list)).status, 403);
  assert.equal((await checkPhone({ phone: 'bad' }, list)).status, 400);
});

test('rejects missing, invalid, unnamed, or duplicate entries', async () => {
  for (const document of [
    undefined, { phones: '+12345678900' }, { phones: ['+12345678900'] },
    { phones: [{ phone: '+12345678900', name: ' ' }] },
    { phones: [{ phone: '+12345678900', name: 'x'.repeat(81) }] },
    { phones: [{ phone: '+12345678900', name: 'A' }, { phone: '+1 (234) 567-8900', name: 'B' }] },
  ]) {
    assert.equal(await findCustomer('+12345678900', repository(document)), null);
    assert.equal((await checkPhone({ phone: '+12345678900' }, repository(document))).status, 403);
  }
});
