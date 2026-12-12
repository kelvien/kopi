import test from 'node:test';
import assert from 'node:assert/strict';
import { currentBeanId, getCurrentBean, loadOrderBean } from '../src/beans.js';

function repositoryWith(document) {
  return { async read(id) { return id === currentBeanId ? document : undefined; } };
}

test('returns only the trimmed name and https link of the current bean', async () => {
  const result = await getCurrentBean(repositoryWith({
    id: currentBeanId,
    name: ' Mt. Comfort Coffee Organic Peru Medium Roast ',
    url: 'https://mtcomfortcoffee.com/products/peru-medium-roast-2-5-lb',
    _etag: 'internal',
    supplierCost: 12,
  }));
  assert.deepEqual(result, {
    status: 200,
    jsonBody: {
      bean: {
        name: 'Mt. Comfort Coffee Organic Peru Medium Roast',
        url: 'https://mtcomfortcoffee.com/products/peru-medium-roast-2-5-lb',
      },
    },
  });
});

test('shows the name without a link when the link is missing or unsafe', async () => {
  for (const url of [undefined, '', 'not a url', 'http://example.com', 'javascript:alert(1)']) {
    const { jsonBody } = await getCurrentBean(repositoryWith({ name: 'House blend', url }));
    assert.deepEqual(jsonBody.bean, { name: 'House blend', url: null });
  }
});

test('hides the bean when it is missing or invalid', async () => {
  for (const document of [undefined, {}, { name: ' ' }, { name: 42 }, { name: 'a'.repeat(121) }]) {
    assert.deepEqual((await getCurrentBean(repositoryWith(document))).jsonBody, { bean: null });
  }
});

test('database failures propagate instead of hiding an outage', async () => {
  await assert.rejects(getCurrentBean({
    async read() { throw new Error('Database unavailable'); },
  }), /Database unavailable/);
});

test('order snapshot keeps grind sizes, which the public endpoint hides', async () => {
  const document = {
    id: currentBeanId, name: 'Peru', url: null,
    fullCaffGrindSize: 12, halfCaffGrindSize: ' 14 ', decafGrindSize: { bad: true },
  };
  assert.deepEqual(await loadOrderBean(repositoryWith(document)), {
    name: 'Peru', url: null, fullCaffGrindSize: 12, halfCaffGrindSize: '14', decafGrindSize: null,
  });
  assert.deepEqual((await getCurrentBean(repositoryWith(document))).jsonBody.bean, { name: 'Peru', url: null });
  assert.equal(await loadOrderBean(repositoryWith(undefined)), null);
});
