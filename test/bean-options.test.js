import test from 'node:test';
import assert from 'node:assert/strict';
import { beanChoices } from '../app/bean-options.js';

const beans = {
  caffeinated: [{ id: 'peru', name: 'Peru' }, { id: 'kenya', name: 'Kenya' }],
  decaf: [{ id: 'swiss', name: 'Swiss Water Decaf' }, { id: 'mexico', name: 'Mexico Decaf' }],
};

test('offers all current half-caff pairs and submits both IDs for the selected pair', () => {
  const { options, selected } = beanChoices(beans, 1, { caffeinated: 'kenya', decaf: 'mexico' });
  assert.deepEqual(options.map(({ name }) => name), [
    'Peru + Swiss Water Decaf', 'Peru + Mexico Decaf',
    'Kenya + Swiss Water Decaf', 'Kenya + Mexico Decaf',
  ]);
  assert.equal(selected, options[3]);
  assert.deepEqual(selected.beanIds, { caffeinated: 'kenya', decaf: 'mexico' });
});

test('keeps the available half of a previous pick and falls back for the removed bean', () => {
  const { selected } = beanChoices(beans, 1, { caffeinated: 'retired', decaf: 'mexico' });
  assert.deepEqual(selected.beanIds, { caffeinated: 'peru', decaf: 'mexico' });
});

test('requires both bean types for blends and only sends the chosen type for single-bean drinks', () => {
  const decafOnly = { decaf: beans.decaf };
  assert.deepEqual(beanChoices(decafOnly, 1, {}), { options: [], selected: null });
  assert.deepEqual(beanChoices(beans, 0, { caffeinated: 'kenya' }).selected.beanIds, { decaf: 'swiss' });
});
