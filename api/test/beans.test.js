import test from 'node:test';
import assert from 'node:assert/strict';
import { currentBeanId, getCurrentBean, loadOrderBean } from '../src/beans.js';

// The current-beans pointer selects one bean item from the menu container.
function repositoryWith(bean, beanId = 'peru-medium') {
  const documents = new Map([[currentBeanId, { id: currentBeanId, beanId }]]);
  if (bean) documents.set(bean.id ?? beanId, { id: beanId, type: 'bean', ...bean });
  return { async read(id) { return documents.get(id); } };
}

test('returns only the trimmed name and https link of the current bean', async () => {
  const result = await getCurrentBean(repositoryWith({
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
    name: 'Peru', url: null,
    fullCaffGrindSize: 12, halfCaffGrindSize: ' 14 ', decafGrindSize: { bad: true },
  };
  assert.deepEqual(await loadOrderBean(repositoryWith(document)), {
    id: 'peru-medium', name: 'Peru', url: null, fullCaffGrindSize: 12, halfCaffGrindSize: '14', decafGrindSize: null,
  });
  assert.deepEqual((await getCurrentBean(repositoryWith(document))).jsonBody.bean, { name: 'Peru', url: null });
  assert.equal(await loadOrderBean(repositoryWith(undefined)), null);
});

test('order snapshot names the decaf bean that half caff is mixed with', async () => {
  const repository = repositoryWith({ name: 'Peru', decafBeanTypeId: 'swiss-decaf' });
  const { read } = repository;
  repository.read = async (id) => (id === 'swiss-decaf' ? { id, type: 'bean', name: 'Swiss Water Decaf' } : read(id));
  assert.deepEqual((await loadOrderBean(repository)).decafBean, { id: 'swiss-decaf', name: 'Swiss Water Decaf' });
  assert.equal((await loadOrderBean(repositoryWith({ name: 'Peru', decafBeanTypeId: 'missing' }))).decafBean, undefined);
});

test('switching beans only changes the current-beans pointer', async () => {
  const documents = new Map([
    [currentBeanId, { id: currentBeanId, beanId: 'colombia' }],
    ['peru-medium', { id: 'peru-medium', type: 'bean', name: 'Peru' }],
    ['colombia', { id: 'colombia', type: 'bean', name: 'Colombia' }],
    ['allowed-phones', { id: 'allowed-phones', name: 'not a bean', phones: [] }],
  ]);
  const repository = { async read(id) { return documents.get(id); } };
  assert.equal((await loadOrderBean(repository)).id, 'colombia');
  documents.set(currentBeanId, { id: currentBeanId, beanId: 'peru-medium' });
  assert.equal((await loadOrderBean(repository)).id, 'peru-medium');
  for (const beanId of ['allowed-phones', currentBeanId, 'missing', undefined]) {
    documents.set(currentBeanId, { id: currentBeanId, beanId });
    assert.equal(await loadOrderBean(repository), null);
  }
});
