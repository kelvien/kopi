import test from 'node:test';
import assert from 'node:assert/strict';
import { describeOrder } from '../app/orders/describe-order.js';

test('describes caffeine, drink, creamer, and sweetness without treating no creamer as an unknown flavor', () => {
  assert.equal(describeOrder({ coffee: 'latte', caffeine: 2, creamer: null }), 'Full-caff Latte');
  assert.equal(describeOrder({ coffee: 'cortado', caffeine: 1, creamer: { flavor: 'gingerbread', amount: 50 } }),
    'Half-caffeinated Cortado with Gingerbread creamer (sweet level 50%)');
  assert.equal(describeOrder({ coffee: 'latte', caffeine: 0, creamer: { flavor: 'brown-sugar', amount: 25 } }),
    'Decaf Latte with Brown sugar creamer (sweet level 25%)');
  assert.equal(describeOrder({ coffee: 'cortado', caffeine: 2, creamer: { flavor: 'cinnamon-coffee-cake', amount: 100 } }),
    'Full-caff Cortado with Cinnamon coffee cake creamer (sweet level 100%)');
});

test('describes Cosmos-backed flavor snapshots and unknown legacy flavor IDs', () => {
  assert.equal(describeOrder({ coffee: 'latte', caffeine: 2, creamer: {
    flavor: 'creamer--vanilla--test', name: 'Vanilla', manufacturer: 'Test Creamery', amount: 50,
  } }), 'Full-caff Latte with Vanilla (Test Creamery) creamer (sweet level 50%)');
  assert.equal(describeOrder({ coffee: 'latte', caffeine: 2, creamer: { flavor: 'old-flavor', amount: 25 } }),
    'Full-caff Latte with old-flavor creamer (sweet level 25%)');
});
