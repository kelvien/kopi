import test from 'node:test';
import assert from 'node:assert/strict';
import { blendId, currentBeanId, getCurrentBeans, loadOrderBeans } from '../src/beans.js';

const peru = {
  id: 'peru-medium', type: 'bean', caffeine: 'caffeinated', name: 'Peru', url: null,
  initialGrindSize: 12,
};
const swiss = { id: 'swiss-decaf', type: 'bean', caffeine: 'decaf', name: 'Swiss Decaf', grindSize: 16 };

function repositoryWith(pointer, ...beans) {
  const documents = new Map([[currentBeanId, { id: currentBeanId, ...pointer }], ...beans.map((bean) => [bean.id, bean])]);
  return {
    async read(id) { return documents.get(id); },
    async listBlends() { return [...documents.values()].filter((document) => document.type === 'halfCaffBlend'); },
  };
}

const both = () => repositoryWith({ caffeinatedBeanId: peru.id, decafBeanId: swiss.id }, peru, swiss);

test('returns the IDs and only the trimmed name and https link of each current bean', async () => {
  const fancy = { ...peru, name: ' Mt. Comfort Peru ', url: 'https://example.com/peru', _etag: 'internal', supplierCost: 12 };
  const result = await getCurrentBeans(repositoryWith({ caffeinatedBeanId: peru.id, decafBeanId: swiss.id }, fancy, swiss));
  assert.deepEqual(result, {
    status: 200,
    jsonBody: {
      beans: {
        caffeinated: [{ id: peru.id, name: 'Mt. Comfort Peru', url: 'https://example.com/peru', subtext: [] }],
        decaf: [{ id: swiss.id, name: 'Swiss Decaf', url: null, subtext: [] }],
      },
      blends: [],
    },
  });
});

test('returns only saved blends between current beans with public names', async () => {
  const secondDecaf = { ...swiss, id: 'other-decaf', name: 'Other Decaf' };
  const saved = {
    id: 'half-caff--peru-medium--swiss-decaf',
    type: 'halfCaffBlend',
    caffeinatedBeanId: peru.id,
    decafBeanId: swiss.id,
  };
  const stale = { ...saved, id: 'stale', decafBeanId: 'not-current' };
  const repository = repositoryWith({
    caffeinatedBeanIds: [peru.id],
    decafBeanIds: [swiss.id, secondDecaf.id],
  }, peru, swiss, secondDecaf, saved, stale);
  assert.deepEqual((await getCurrentBeans(repository)).jsonBody.blends, [
    { caffeinatedBeanId: peru.id, decafBeanId: swiss.id },
  ]);
});

test('shows the name without a link when the link is missing or unsafe', async () => {
  for (const url of [undefined, '', 'not a url', 'http://example.com', 'javascript:alert(1)']) {
    const { jsonBody } = await getCurrentBeans(repositoryWith({ caffeinatedBeanId: peru.id }, { ...peru, url }));
    assert.deepEqual(jsonBody.beans.caffeinated, [{ id: peru.id, name: 'Peru', url: null, subtext: [] }]);
  }
});

test('lists cleaned subtext without adding it to order snapshots', async () => {
  const tasty = {
    ...peru,
    subtext: [' Medium roast ', 'medium ROAST', 'Dark   chocolate', '', 42, 'x'.repeat(31), 'Nutty', 'Fruity', 'Floral', 'Citrus', 'Honey'],
  };
  const repository = repositoryWith({ caffeinatedBeanIds: [peru.id] }, tasty);
  assert.deepEqual((await getCurrentBeans(repository)).jsonBody.beans.caffeinated[0].subtext, [
    'Medium roast', 'Dark chocolate', 'Nutty', 'Fruity', 'Floral', 'Citrus',
  ]);
  assert.equal((await loadOrderBeans(repository, 2)).beans.caffeinated.subtext, undefined);
});

test('hides a current bean that is missing, invalid, or the wrong type', async () => {
  for (const repository of [
    repositoryWith({ caffeinatedBeanId: 'missing', decafBeanId: peru.id }, peru),
    repositoryWith({ caffeinatedBeanId: swiss.id, decafBeanId: currentBeanId }, swiss),
    repositoryWith({ caffeinatedBeanId: peru.id }, { ...peru, name: ' ' }),
    repositoryWith({ caffeinatedBeanId: 'allowed-phones' }, { id: 'allowed-phones', name: 'not a bean' }),
  ]) {
    assert.deepEqual((await getCurrentBeans(repository)).jsonBody.beans, { caffeinated: [], decaf: [] });
  }
});

test('an older single-bean pointer and untyped beans count as caffeinated', async () => {
  const untyped = { id: 'house', type: 'bean', name: 'House', fullCaffGrindSize: 10 };
  const repository = repositoryWith({ beanId: 'house' }, untyped);
  assert.deepEqual((await getCurrentBeans(repository)).jsonBody.beans, {
    caffeinated: [{ id: 'house', name: 'House', url: null, subtext: [] }], decaf: [],
  });
  assert.deepEqual(await loadOrderBeans(repository, 2), {
    beans: { caffeinated: { id: 'house', name: 'House', url: null, initialGrindSize: 10 } },
  });
});

test('beans saved with grind sizes named by level still give their grind size', async () => {
  const oldPeru = { id: peru.id, type: 'bean', caffeine: 'caffeinated', name: 'Peru', fullCaffGrindSize: 11, halfCaffGrindSize: 14 };
  const oldSwiss = { id: swiss.id, type: 'bean', caffeine: 'decaf', name: 'Swiss Decaf', decafGrindSize: 17, halfCaffGrindSize: 15 };
  const repository = repositoryWith({ caffeinatedBeanId: peru.id, decafBeanId: swiss.id }, oldPeru, oldSwiss);
  assert.equal((await loadOrderBeans(repository, 2)).beans.caffeinated.initialGrindSize, 11);
  assert.equal((await loadOrderBeans(repository, 0)).beans.decaf.initialGrindSize, 17);
});

test('orders snapshot the initial setting for their caffeine level without choosing an actual grind', async () => {
  assert.deepEqual(await loadOrderBeans(both(), 2), {
    beans: { caffeinated: { id: peru.id, name: 'Peru', url: null, initialGrindSize: 12 } },
  });

  // The half-caff grind belongs to the pair of beans, so half-caff orders save a snapshot of their blend.
  assert.deepEqual(await loadOrderBeans(both(), 1), {
    beans: {
      caffeinated: { id: peru.id, name: 'Peru', url: null },
      decaf: { id: swiss.id, name: 'Swiss Decaf', url: null },
    },
    halfCaffBlend: {
      id: blendId(peru.id, swiss.id), caffeinatedBeanId: peru.id, decafBeanId: swiss.id,
      initialGrindSize: null,
    },
  });
  const blend = { id: blendId(peru.id, swiss.id), type: 'halfCaffBlend', caffeinatedBeanId: peru.id, decafBeanId: swiss.id, grindSize: 13 };
  const otherDecaf = { ...swiss, id: 'other-decaf' };
  const otherBlend = { ...blend, id: blendId(peru.id, otherDecaf.id), decafBeanId: otherDecaf.id, initialGrindSize: 9 };
  const pointer = { caffeinatedBeanId: peru.id, decafBeanId: swiss.id };
  assert.equal((await loadOrderBeans(repositoryWith(pointer, peru, swiss, otherDecaf, blend, otherBlend), 1)).halfCaffBlend.initialGrindSize, 13);
  const otherPointer = { ...pointer, decafBeanId: otherDecaf.id };
  assert.deepEqual((await loadOrderBeans(repositoryWith(otherPointer, peru, swiss, otherDecaf, blend, otherBlend), 1)).halfCaffBlend, {
    id: otherBlend.id, caffeinatedBeanId: peru.id, decafBeanId: otherDecaf.id, initialGrindSize: 9,
  });
  assert.deepEqual(await loadOrderBeans(both(), 0), {
    beans: { decaf: { id: swiss.id, name: 'Swiss Decaf', url: null, initialGrindSize: 16 } },
  });
});

test('offers multiple beans and snapshots the requested bean or half-caff pair', async () => {
  const secondCaffeinated = { ...peru, id: 'kenya', name: 'Kenya', initialGrindSize: 14 };
  const secondDecaf = { ...swiss, id: 'mexico-decaf', name: 'Mexico Decaf', initialGrindSize: 18 };
  const repository = repositoryWith({
    caffeinatedBeanIds: [peru.id, secondCaffeinated.id],
    decafBeanIds: [swiss.id, secondDecaf.id],
  }, peru, secondCaffeinated, swiss, secondDecaf);
  const exposed = (await getCurrentBeans(repository)).jsonBody.beans;
  assert.deepEqual(exposed.caffeinated.map(({ id }) => id), [peru.id, secondCaffeinated.id]);
  assert.deepEqual(exposed.decaf.map(({ id }) => id), [swiss.id, secondDecaf.id]);

  assert.deepEqual((await loadOrderBeans(repository, 2, { caffeinated: secondCaffeinated.id })).beans.caffeinated, {
    id: secondCaffeinated.id, name: 'Kenya', url: null, initialGrindSize: 14,
  });
  assert.deepEqual((await loadOrderBeans(repository, 0, { decaf: secondDecaf.id })).beans.decaf, {
    id: secondDecaf.id, name: 'Mexico Decaf', url: null, initialGrindSize: 18,
  });
  assert.deepEqual((await loadOrderBeans(repository, 1, {
    caffeinated: secondCaffeinated.id, decaf: secondDecaf.id,
  })).beans, {
    caffeinated: { id: secondCaffeinated.id, name: 'Kenya', url: null },
    decaf: { id: secondDecaf.id, name: 'Mexico Decaf', url: null },
  });
  assert.equal(await loadOrderBeans(repository, 2, { caffeinated: 'not-current' }), null);
});

test('levels needing a bean that is not current are unavailable', async () => {
  const caffOnly = repositoryWith({ caffeinatedBeanId: peru.id }, peru);
  assert.ok(await loadOrderBeans(caffOnly, 2));
  assert.equal(await loadOrderBeans(caffOnly, 1), null);
  assert.equal(await loadOrderBeans(caffOnly, 0), null);
  const decafOnly = repositoryWith({ decafBeanId: swiss.id }, swiss);
  assert.ok(await loadOrderBeans(decafOnly, 0));
  assert.equal(await loadOrderBeans(decafOnly, 1), null);
  assert.equal(await loadOrderBeans(decafOnly, 2), null);
  // With no current beans, ordering still works without bean details; half-caff orders can still get a grind size.
  assert.deepEqual(await loadOrderBeans(repositoryWith({}), 2), { beans: {} });
  assert.deepEqual(await loadOrderBeans(repositoryWith({}), 1), {
    beans: {}, halfCaffBlend: { id: null, caffeinatedBeanId: null, decafBeanId: null, initialGrindSize: null },
  });
});

test('database failures propagate instead of hiding an outage', async () => {
  await assert.rejects(getCurrentBeans({
    async read() { throw new Error('Database unavailable'); },
    async listBlends() { return []; },
  }), /Database unavailable/);
});
