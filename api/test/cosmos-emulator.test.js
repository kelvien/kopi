import test from 'node:test';
import assert from 'node:assert/strict';
import { getEmulatorOptions } from '../src/cosmos-emulator.js';

const localEnv = {
  KOPI_COSMOS_EMULATOR: 'true',
  AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
};

test('uses the loopback emulator only when explicitly enabled in local development', () => {
  assert.equal(getEmulatorOptions({ AZURE_FUNCTIONS_ENVIRONMENT: 'Development' }), null);
  assert.equal(new URL(getEmulatorOptions(localEnv).endpoint).hostname, '127.0.0.1');
  assert.throws(() => getEmulatorOptions({
    ...localEnv, AZURE_FUNCTIONS_ENVIRONMENT: 'Production',
  }), /only available in local Functions development/);
  assert.throws(() => getEmulatorOptions({
    ...localEnv, WEBSITE_INSTANCE_ID: 'hosted-instance',
  }), /only available in local Functions development/);
});

test('rejects selecting the emulator and another backend together', () => {
  assert.throws(() => getEmulatorOptions({
    ...localEnv, KOPI_LOCAL_TEST_DATA: 'true',
  }), /Disable KOPI_LOCAL_TEST_DATA and clear COSMOS_ENDPOINT/);
  assert.throws(() => getEmulatorOptions({
    ...localEnv, COSMOS_ENDPOINT: 'https://example.documents.azure.com/',
  }), /Disable KOPI_LOCAL_TEST_DATA and clear COSMOS_ENDPOINT/);
});
