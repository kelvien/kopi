import test from 'node:test';
import assert from 'node:assert/strict';
import { creamerLabel, selectedCreamerId } from '../app/creamer-options.js';

const vanilla = { id: 'creamer--vanilla--test', flavor: 'Vanilla', manufacturer: 'Test Creamery' };
const caramel = { id: 'creamer--caramel--test', flavor: 'Caramel', manufacturer: 'Test Creamery' };

test('defaults the only available creamer without requiring a previous selection', () => {
  assert.equal(selectedCreamerId([vanilla], ''), vanilla.id);
  assert.equal(selectedCreamerId([vanilla], caramel.id), vanilla.id);
  assert.equal(creamerLabel(vanilla), 'Vanilla (Test Creamery)');
});

test('multiple available flavors require a valid selection and an empty menu has no default', () => {
  assert.equal(selectedCreamerId([vanilla, caramel], ''), '');
  assert.equal(selectedCreamerId([vanilla, caramel], caramel.id), caramel.id);
  assert.equal(selectedCreamerId([vanilla, caramel], 'unavailable'), '');
  assert.equal(selectedCreamerId([], vanilla.id), '');
});
