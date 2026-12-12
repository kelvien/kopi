import test from 'node:test';
import assert from 'node:assert/strict';
import { findCustomer } from '../src/allowed-phones.js';
import { loadOrderBeans } from '../src/beans.js';
import {
  addPhone, createBean, getMenu, removePhone, setCurrentBean, setHalfCaffBlend, updateBean,
} from '../src/menu-admin.js';
import { memoryRepositories } from './memory-repositories.js';

const menuRepository = () => memoryRepositories().menu;

test('adds and edits typed beans, keeping only the grind sizes for the type', async () => {
  const menu = menuRepository();
  assert.equal((await createBean({ name: 'Peru Medium' }, menu)).status, 400);
  const created = await createBean({
    name: 'Peru Medium', url: 'https://example.com/peru', caffeine: 'caffeinated', fullCaffGrindSize: '12', decafGrindSize: '16',
  }, menu);
  assert.equal(created.status, 201);
  assert.equal(created.jsonBody.bean.id, 'peru-medium');
  assert.equal(created.jsonBody.bean.fullCaffGrindSize, 12);
  assert.equal(created.jsonBody.bean.decafGrindSize, null);
  assert.equal((await createBean({ name: 'Peru  medium', caffeine: 'decaf' }, menu)).status, 409);
  assert.equal((await createBean({ name: 'Bad', caffeine: 'decaf', url: 'http://example.com' }, menu)).status, 400);

  const updated = await updateBean('peru-medium', { name: 'Peru Decaf', caffeine: 'decaf', decafGrindSize: 'fine' }, menu);
  assert.equal(updated.jsonBody.bean.name, 'Peru Decaf');
  assert.equal(updated.jsonBody.bean.caffeine, 'decaf');
  assert.equal(updated.jsonBody.bean.url, null);
  assert.equal(updated.jsonBody.bean.fullCaffGrindSize, null);
  assert.equal(updated.jsonBody.bean.decafGrindSize, 'fine');
  assert.equal((await updateBean('current-beans', { name: 'X', caffeine: 'decaf' }, menu)).status, 404);
});

test('beans saved before types show no type and drop the old half-caff decaf link and grind when edited', async () => {
  const menu = menuRepository();
  await menu.upsert({
    id: 'house', type: 'bean', name: 'House', decafBeanTypeId: 'local-test-decaf', decafGrindSize: 9, halfCaffGrindSize: 7,
  });
  assert.equal((await getMenu(menu)).jsonBody.beans.find((bean) => bean.id === 'house').caffeine, null);
  await updateBean('house', { name: 'House', caffeine: 'caffeinated' }, menu);
  const saved = await menu.read('house');
  assert.equal(saved.decafBeanTypeId, undefined);
  assert.equal(saved.decafGrindSize, undefined);
  // The half-caff grind is entered per order now, so beans drop it when edited.
  assert.equal(saved.halfCaffGrindSize, undefined);
});

test('sets and clears the current caffeinated and decaf beans separately', async () => {
  const menu = menuRepository();
  await createBean({ name: 'Peru', caffeine: 'caffeinated', fullCaffGrindSize: 11 }, menu);
  assert.deepEqual((await getMenu(menu)).jsonBody.currentBeanIds, { caffeinated: 'local-test-bean', decaf: 'local-test-decaf' });

  assert.equal((await setCurrentBean({ caffeine: 'caffeinated', beanId: 'missing' }, menu)).status, 404);
  assert.equal((await setCurrentBean({ caffeine: 'decaf', beanId: 'peru' }, menu)).status, 400);
  assert.equal((await setCurrentBean({ caffeine: 'other', beanId: 'peru' }, menu)).status, 400);
  const switched = await setCurrentBean({ caffeine: 'caffeinated', beanId: 'peru' }, menu);
  assert.deepEqual(switched.jsonBody.currentBeanIds, { caffeinated: 'peru', decaf: 'local-test-decaf' });
  assert.equal((await loadOrderBeans(menu, 2)).caffeinated.fullCaffGrindSize, 11);

  const cleared = await setCurrentBean({ caffeine: 'decaf', beanId: null }, menu);
  assert.deepEqual(cleared.jsonBody.currentBeanIds, { caffeinated: 'peru', decaf: null });
  assert.equal(await loadOrderBeans(menu, 0), null);

  // A current bean can't change type until it's off the menu.
  assert.equal((await updateBean('peru', { name: 'Peru', caffeine: 'decaf' }, menu)).status, 409);
});

test('adds and removes allowed phones with names', async () => {
  const menu = menuRepository();
  assert.equal((await addPhone({ phone: '123' }, menu)).status, 400);
  assert.equal((await addPhone({ phone: '+1 202 555 0123', name: 'Dup' }, menu)).status, 409);
  const added = await addPhone({ phone: '+1 (999) 888-7777', name: ' Alex ' }, menu);
  assert.equal(added.status, 201);
  assert.deepEqual(await findCustomer('+19998887777', menu), { name: 'Alex', phone: '+19998887777' });

  assert.equal((await removePhone('19998887777', menu)).status, 200);
  assert.equal(await findCustomer('+19998887777', menu), null);
  assert.equal((await removePhone('19998887777', menu)).status, 404);
});

test('rejects phone changes when the allow-list changed concurrently', async () => {
  const menu = menuRepository();
  const stale = await menu.read('allowed-phones');
  await addPhone({ phone: '+19998887777', name: 'A' }, menu);
  const racing = { ...menu, read: async () => stale };
  assert.equal((await addPhone({ phone: '+18887776666', name: 'B' }, racing)).status, 409);
});

test('half-caff blends set a grind size for each caffeinated and decaf pair', async () => {
  const menu = menuRepository();
  await createBean({ name: 'Swiss', caffeine: 'decaf' }, menu);
  const blend = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf', grindSize: '13' };
  assert.deepEqual((await setHalfCaffBlend(blend, menu)).jsonBody.blend, { ...blend, grindSize: 13 });
  await setHalfCaffBlend({ ...blend, decafBeanId: 'swiss', grindSize: 'fine' }, menu);
  await setHalfCaffBlend({ ...blend, grindSize: 14 }, menu);
  assert.deepEqual((await getMenu(menu)).jsonBody.blends, [
    { ...blend, grindSize: 14 },
    { ...blend, decafBeanId: 'swiss', grindSize: 'fine' },
  ]);
  assert.equal((await loadOrderBeans(menu, 1)).halfCaffGrindSize, 14);

  assert.equal((await setHalfCaffBlend({ ...blend, caffeinatedBeanId: 'swiss' }, menu)).status, 400);
  assert.equal((await setHalfCaffBlend({ ...blend, decafBeanId: 'missing' }, menu)).status, 404);
  assert.equal((await setHalfCaffBlend({ ...blend, decafBeanId: 'current-beans' }, menu)).status, 404);
  assert.equal((await setHalfCaffBlend({ ...blend, grindSize: 'x'.repeat(41) }, menu)).status, 400);
  assert.equal((await setHalfCaffBlend({ grindSize: 1 }, menu)).status, 400);
});
