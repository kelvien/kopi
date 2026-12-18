import test from 'node:test';
import assert from 'node:assert/strict';
import { findCustomer } from '../src/allowed-phones.js';
import { getCurrentBeans, loadOrderBeans } from '../src/beans.js';
import { setGrinderProfile } from '../src/grinders.js';
import {
  addPhone, createBean, getMenu as loadMenu, removeHalfCaffBlend, removePhone, setCurrentBean, setHalfCaffBlend, updateBean, updatePhone,
  setBeanArchived, setBeanGrindSize, setHalfCaffBlendArchived,
} from '../src/menu-admin.js';
import { memoryRepositories } from './memory-repositories.js';

const menuRepository = () => memoryRepositories().menu;
const getMenu = (menu) => loadMenu(menu, menu);

test('adds and edits typed beans with one grind size', async () => {
  const menu = menuRepository();
  assert.equal((await createBean({ name: 'Peru Medium' }, menu)).status, 400);
  const created = await createBean({
    name: 'Peru Medium', url: 'https://example.com/peru', caffeine: 'caffeinated', initialGrindSize: '12',
  }, menu);
  assert.equal(created.status, 201);
  assert.equal(created.jsonBody.bean.id, 'peru-medium');
  assert.equal(created.jsonBody.bean.initialGrindSize, 12);
  assert.equal((await createBean({ name: 'Peru  medium', caffeine: 'decaf' }, menu)).status, 409);
  assert.equal((await createBean({ name: 'Bad', caffeine: 'decaf', url: 'http://example.com' }, menu)).status, 400);

  const updated = await updateBean('peru-medium', { name: 'Peru Decaf', caffeine: 'decaf', initialGrindSize: 'fine' }, menu);
  assert.equal(updated.jsonBody.bean.name, 'Peru Decaf');
  assert.equal(updated.jsonBody.bean.caffeine, 'decaf');
  assert.equal(updated.jsonBody.bean.url, null);
  assert.equal(updated.jsonBody.bean.initialGrindSize, 'fine');
  assert.equal((await updateBean('current-beans', { name: 'X', caffeine: 'decaf' }, menu)).status, 404);
});

test('saves bean subtext, keeps it when omitted, and rejects long lists or items', async () => {
  const menu = menuRepository();
  const created = await createBean({ name: 'Kenya', caffeine: 'caffeinated', subtext: [' Light roast ', 'light roast', 'Floral'] }, menu);
  assert.deepEqual(created.jsonBody.bean.subtext, ['Light roast', 'Floral']);
  const kept = await updateBean('kenya', { name: 'Kenya AA', caffeine: 'caffeinated' }, menu);
  assert.deepEqual(kept.jsonBody.bean.subtext, ['Light roast', 'Floral']);
  const cleared = await updateBean('kenya', { name: 'Kenya AA', caffeine: 'caffeinated', subtext: null }, menu);
  assert.deepEqual(cleared.jsonBody.bean.subtext, []);
  for (const subtext of ['Nutty', ['x'.repeat(31)], [1], Array(7).fill('Nutty')]) {
    assert.equal((await updateBean('kenya', { name: 'Kenya', caffeine: 'caffeinated', subtext }, menu)).status, 400);
  }
  assert.deepEqual((await menu.read('kenya')).subtext, []);
});

test('publishes the optional country for a current bean without changing order snapshots', async () => {
  const menu = menuRepository();
  const draft = { name: 'House Espresso', caffeine: 'caffeinated' };
  const { jsonBody: { bean } } = await createBean({ ...draft, country: '  Costa   Rica  ' }, menu);
  await setCurrentBean({ beanId: bean.id, caffeine: draft.caffeine }, menu);
  const publicBean = async () => (await getCurrentBeans(menu)).jsonBody.beans.caffeinated[0];

  assert.equal(bean.country, 'Costa Rica');
  assert.equal((await publicBean()).country, 'Costa Rica');
  assert.equal((await loadOrderBeans(menu, 2)).beans.caffeinated.country, undefined);
  assert.equal((await updateBean(bean.id, draft, menu)).jsonBody.bean.country, 'Costa Rica');
  for (const country of [123, 'x'.repeat(61)]) {
    assert.equal((await updateBean(bean.id, { ...draft, country }, menu)).status, 400);
  }
  assert.equal((await updateBean(bean.id, { ...draft, country: '' }, menu)).jsonBody.bean.country, null);
  assert.equal(Object.hasOwn(await publicBean(), 'country'), false);
});

test('saves and publishes only soft bean colors and allows returning to a random color', async () => {
  const menu = menuRepository();
  const draft = { name: 'House Espresso', caffeine: 'caffeinated' };
  const { jsonBody: { bean } } = await createBean({ ...draft, color: 'lavender' }, menu);
  await setCurrentBean({ beanId: bean.id, caffeine: draft.caffeine }, menu);
  const current = async () => (await getCurrentBeans(menu)).jsonBody.beans.caffeinated[0];

  assert.equal(bean.color, 'lavender');
  assert.equal((await current()).color, 'lavender');
  assert.equal((await loadOrderBeans(menu, 2)).beans.caffeinated.color, undefined);
  assert.equal((await updateBean(bean.id, draft, menu)).jsonBody.bean.color, 'lavender');
  assert.equal((await updateBean(bean.id, { ...draft, color: '#ff0000' }, menu)).status, 400);
  assert.equal((await current()).color, 'lavender');
  assert.equal((await updateBean(bean.id, { ...draft, color: '' }, menu)).jsonBody.bean.color, null);
  assert.equal(Object.hasOwn(await current(), 'color'), false);
});

test('updates the initial bean grind for future orders without setting their actual grind', async () => {
  const menu = menuRepository();
  const result = await setBeanGrindSize('local-test-bean', { caffeine: 'caffeinated', initialGrindSize: '13' }, menu);
  assert.equal(result.status, 200);
  const saved = await menu.read('local-test-bean');
  assert.equal(saved.initialGrindSize, 13);
  assert.equal(saved.grindSize, undefined);
  const { caffeinated } = (await loadOrderBeans(menu, 2)).beans;
  assert.equal(caffeinated.initialGrindSize, 13);
  assert.equal(caffeinated.grindSize, undefined);
  assert.equal((await setBeanGrindSize('local-test-bean', { caffeine: 'decaf', grindSize: 13 }, menu)).status, 400);
  assert.equal((await setBeanGrindSize('local-test-bean', { caffeine: 'caffeinated', grindSize: null }, menu)).status, 400);
  assert.equal((await setBeanGrindSize('missing', { caffeine: 'caffeinated', grindSize: 13 }, menu)).status, 404);
});

test('reads old menu grind fields and respects a cleared initial setting', async () => {
  const menu = menuRepository();
  await setHalfCaffBlend({ caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf', grindSize: 13 }, menu);
  const legacy = (await getMenu(menu)).jsonBody;
  assert.equal(legacy.beans.find((bean) => bean.id === 'local-test-bean').initialGrindSize, 12);
  assert.equal(legacy.blends[0].initialGrindSize, 13);
  const update = await updateBean('local-test-bean', {
    name: 'Local Test Roast', caffeine: 'caffeinated', initialGrindSize: null, grindSize: 12,
  }, menu);
  assert.equal(update.jsonBody.bean.initialGrindSize, null);
  assert.equal((await menu.read('local-test-bean')).grindSize, undefined);
  assert.equal((await loadOrderBeans(menu, 2)).beans.caffeinated.initialGrindSize, null);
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
  // Grind sizes named by level are dropped; the bean keeps one initial setting.
  assert.equal(saved.decafGrindSize, undefined);
  assert.equal(saved.halfCaffGrindSize, undefined);
  assert.equal(saved.initialGrindSize, null);
});

test('adds and removes multiple current caffeinated and decaf beans separately', async () => {
  const menu = menuRepository();
  await createBean({ name: 'Peru', caffeine: 'caffeinated', grindSize: 11 }, menu);
  assert.deepEqual((await getMenu(menu)).jsonBody.currentBeanIds, {
    caffeinated: ['local-test-bean'], decaf: ['local-test-decaf'],
  });

  assert.equal((await setCurrentBean({ caffeine: 'caffeinated', beanId: 'missing' }, menu)).status, 404);
  assert.equal((await setCurrentBean({ caffeine: 'decaf', beanId: 'peru' }, menu)).status, 400);
  assert.equal((await setCurrentBean({ caffeine: 'other', beanId: 'peru' }, menu)).status, 400);
  const added = await setCurrentBean({ caffeine: 'caffeinated', beanId: 'peru', selected: true }, menu);
  assert.deepEqual(added.jsonBody.currentBeanIds, {
    caffeinated: ['local-test-bean', 'peru'], decaf: ['local-test-decaf'],
  });
  assert.equal((await loadOrderBeans(menu, 2, { caffeinated: 'peru' })).beans.caffeinated.initialGrindSize, 11);

  const removed = await setCurrentBean({ caffeine: 'caffeinated', beanId: 'local-test-bean', selected: false }, menu);
  assert.deepEqual(removed.jsonBody.currentBeanIds, {
    caffeinated: ['peru'], decaf: ['local-test-decaf'],
  });

  const cleared = await setCurrentBean({ caffeine: 'decaf', beanId: null }, menu);
  assert.deepEqual(cleared.jsonBody.currentBeanIds, { caffeinated: ['peru'], decaf: [] });
  assert.equal(await loadOrderBeans(menu, 0), null);

  // A current bean can't change type until it's off the menu.
  assert.equal((await updateBean('peru', { name: 'Peru', caffeine: 'decaf' }, menu)).status, 409);
});

test('archiving a bean hides it and its blends without losing grind settings or publishing it on restore', async () => {
  const menu = menuRepository();
  const id = 'local-test-bean';
  const decafId = 'local-test-decaf';
  const selection = { caffeine: 'caffeinated', beanId: id };
  await setHalfCaffBlend({ caffeinatedBeanId: id, decafBeanId: decafId, initialGrindSize: 13 }, menu);
  const before = await menu.read(id);

  assert.equal((await setBeanArchived(id, { archived: 'true' }, menu)).status, 400);
  assert.equal((await setBeanArchived('current-beans', { archived: true }, menu)).status, 404);
  assert.deepEqual((await setBeanArchived(id, { archived: true }, menu)).jsonBody, {
    currentBeanIds: { caffeinated: [], decaf: [decafId] },
    archivedBeanIds: [id],
  });
  assert.deepEqual(await menu.read(id), before);
  const listed = (await getCurrentBeans(menu)).jsonBody;
  assert.deepEqual(listed.beans.caffeinated, []);
  assert.deepEqual(listed.blends, []);
  assert.equal(await loadOrderBeans(menu, 2, { caffeinated: id }), null);
  assert.equal((await setCurrentBean({ ...selection, selected: true }, menu)).status, 409);
  assert.equal((await setCurrentBean(selection, menu)).status, 409);
  await setCurrentBean({ caffeine: 'decaf', beanId: decafId, selected: true }, menu);
  assert.deepEqual((await getMenu(menu)).jsonBody.archivedBeanIds, [id]);

  assert.deepEqual((await setBeanArchived(id, { archived: false }, menu)).jsonBody, {
    currentBeanIds: { caffeinated: [], decaf: [decafId] },
    archivedBeanIds: [],
  });
  assert.deepEqual((await getCurrentBeans(menu)).jsonBody.beans.caffeinated, []);
  assert.equal((await setCurrentBean({ ...selection, selected: true }, menu)).status, 200);
  await setBeanArchived(id, { archived: false }, menu);
  assert.equal((await loadOrderBeans(menu, 2)).beans.caffeinated.initialGrindSize, 12);
  assert.equal((await loadOrderBeans(menu, 1)).halfCaffBlend.initialGrindSize, 13);
});

test('a concurrent bean menu change cannot overwrite an archive', async () => {
  const menu = menuRepository();
  const racing = {
    ...menu,
    async replace(document, etag) {
      await setBeanArchived('local-test-bean', { archived: true }, menu);
      return menu.replace(document, etag);
    },
  };
  const result = await setCurrentBean({ caffeine: 'decaf', beanId: 'local-test-decaf', selected: false }, racing);
  assert.equal(result.status, 409);
  const { currentBeanIds, archivedBeanIds } = (await getMenu(menu)).jsonBody;
  assert.deepEqual(currentBeanIds, { caffeinated: [], decaf: ['local-test-decaf'] });
  assert.deepEqual(archivedBeanIds, ['local-test-bean']);
});

test('adds and removes allowed phones with names', async () => {
  const menu = menuRepository();
  assert.equal((await addPhone({ phone: '123' }, menu)).status, 400);
  assert.equal((await addPhone({ phone: '+1 202 555 0123', name: 'Duplicate' }, menu)).status, 409);
  assert.equal((await addPhone({ phone: '+18887776666', name: 'Bad Role', isAdmin: 'yes' }, menu)).status, 400);
  const added = await addPhone({ phone: '+1 (999) 888-7777', name: ' Alex Doe ' }, menu);
  assert.equal(added.status, 201);
  assert.deepEqual(await findCustomer('+19998887777', menu), { name: 'Alex Doe', phone: '+19998887777' });
  assert.equal((await updatePhone('19998887777', { name: 'Alex Doe', isAdmin: true }, menu)).status, 200);
  assert.deepEqual((await getMenu(menu)).jsonBody.phones.find(({ phone }) => phone === '+19998887777'), {
    phone: '+19998887777', name: 'Alex Doe', isAdmin: true,
  });
  assert.equal((await updatePhone('19998887777', { name: 'Alex Smith' }, menu)).status, 200);
  assert.equal((await getMenu(menu)).jsonBody.phones.find(({ phone }) => phone === '+19998887777').isAdmin, true);
  assert.equal((await updatePhone('19998887777', { name: 'Alex Smith', isAdmin: 'yes' }, menu)).status, 400);
  assert.equal((await updatePhone('19998887777', { name: 'Alex Smith', isAdmin: false }, menu)).status, 200);
  assert.equal((await getMenu(menu)).jsonBody.phones.find(({ phone }) => phone === '+19998887777').isAdmin, false);

  assert.equal((await removePhone('19998887777', menu)).status, 200);
  assert.equal(await findCustomer('+19998887777', menu), null);
  assert.equal((await removePhone('19998887777', menu)).status, 404);
});

test('rejects phone changes when the allow-list changed concurrently', async () => {
  const menu = menuRepository();
  const stale = await menu.read('allowed-phones');
  await addPhone({ phone: '+19998887777', name: 'Alex Doe' }, menu);
  const racing = { ...menu, read: async () => stale };
  assert.equal((await addPhone({ phone: '+18887776666', name: 'Bea Smith' }, racing)).status, 409);
  assert.equal((await updatePhone('12025550123', { name: 'New Name' }, racing)).status, 409);
});

test('requires a trimmed name of 3 to 80 characters when adding or editing a customer', async () => {
  const menu = menuRepository();
  for (const name of ['', '  ', 'Al', '  Al  ', 'A\u{1F600}', 'x'.repeat(81), null]) {
    assert.equal((await addPhone({ phone: '+19998887777', name }, menu)).status, 400);
    assert.equal((await updatePhone('12025550123', { name }, menu)).status, 400);
  }
  assert.equal(await findCustomer('+19998887777', menu), null);
  assert.equal((await findCustomer('+12025550123', menu)).name, 'Test Customer');
  assert.equal((await addPhone({ phone: '+19998887777', name: ' Sam ' }, menu)).status, 201);
  assert.equal((await findCustomer('+19998887777', menu)).name, 'Sam');
  assert.equal((await updatePhone('19998887777', { name: ' Rio ' }, menu)).status, 200);
  assert.equal((await findCustomer('+19998887777', menu)).name, 'Rio');
  assert.equal((await updatePhone('19998887777', { name: 'x'.repeat(80) }, menu)).status, 200);
  assert.equal((await findCustomer('+19998887777', menu)).name.length, 80);
  assert.equal((await updatePhone('18887776666', { name: 'New Name' }, menu)).status, 404);
});

test('retains existing blank and short names until that customer is edited', async () => {
  const menu = menuRepository();
  await menu.upsert({ id: 'allowed-phones', phones: [
    { phone: '+12025550123', name: '' },
    { phone: '+19998887777', name: 'Al' },
  ] });
  assert.equal((await addPhone({ phone: '+18887776666', name: 'New Name' }, menu)).status, 201);
  assert.equal((await findCustomer('+12025550123', menu)).name, '');
  assert.equal((await findCustomer('+19998887777', menu)).name, 'Al');
  assert.equal((await updatePhone('19998887777', { name: '  Updated Name  ' }, menu)).status, 200);
  assert.equal((await findCustomer('+19998887777', menu)).name, 'Updated Name');
  assert.equal((await findCustomer('+12025550123', menu)).name, '');
});

test('half-caff blends require explicitly caffeinated and decaf beans', async (t) => {
  for (const [caffeinatedType, decafType] of [
    [undefined, 'decaf'],
    [null, 'decaf'],
    ['unknown', 'decaf'],
    ['decaf', 'decaf'],
    ['caffeinated', undefined],
    ['caffeinated', 'caffeinated'],
  ]) {
    await t.test(`${caffeinatedType} + ${decafType} is rejected`, async () => {
      const menu = menuRepository();
      const caffeinated = await menu.read('local-test-bean');
      const decaf = await menu.read('local-test-decaf');
      await menu.upsert({ ...caffeinated, caffeine: caffeinatedType });
      await menu.upsert({ ...decaf, caffeine: decafType });

      const response = await setHalfCaffBlend({
        caffeinatedBeanId: caffeinated.id, decafBeanId: decaf.id, grindSize: 13,
      }, menu);

      assert.equal(response.status, 400);
      assert.equal(response.jsonBody.error, 'A blend needs one caffeinated and one decaf bean.');
      assert.deepEqual(await menu.listBlends(), []);
    });
  }
});

test('half-caff blends set a grind size for each caffeinated and decaf pair', async () => {
  const menu = menuRepository();
  await createBean({ name: 'Swiss', caffeine: 'decaf' }, menu);
  const blend = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf', initialGrindSize: '13' };
  assert.deepEqual((await setHalfCaffBlend(blend, menu)).jsonBody.blend, { ...blend, initialGrindSize: 13, archived: false });
  await setHalfCaffBlend({ ...blend, decafBeanId: 'swiss', initialGrindSize: 'fine' }, menu);
  await setHalfCaffBlend({ ...blend, initialGrindSize: 14 }, menu);
  assert.deepEqual((await getMenu(menu)).jsonBody.blends, [
    { ...blend, initialGrindSize: 14, archived: false },
    { ...blend, decafBeanId: 'swiss', initialGrindSize: 'fine', archived: false },
  ]);
  assert.equal((await loadOrderBeans(menu, 1)).halfCaffBlend.initialGrindSize, 14);

  assert.equal((await setHalfCaffBlend({ ...blend, caffeinatedBeanId: 'swiss' }, menu)).status, 400);
  assert.equal((await setHalfCaffBlend({ ...blend, decafBeanId: 'missing' }, menu)).status, 404);
  assert.equal((await setHalfCaffBlend({ ...blend, decafBeanId: 'current-beans' }, menu)).status, 404);
  assert.equal((await setHalfCaffBlend({ ...blend, initialGrindSize: 'x'.repeat(41) }, menu)).status, 400);
  assert.equal((await setHalfCaffBlend({ grindSize: 1 }, menu)).status, 400);
});

test('archives only the selected half-caff blend and restores its settings for every grinder', async () => {
  const menu = menuRepository();
  const pair = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf' };
  const otherPair = { ...pair, decafBeanId: 'swiss' };
  const ids = { caffeinated: pair.caffeinatedBeanId, decaf: pair.decafBeanId };
  const archive = (archived) => setHalfCaffBlendArchived(pair.caffeinatedBeanId, pair.decafBeanId, { archived }, menu);
  const { jsonBody: { activeGrinderId: grinderId } } = await setGrinderProfile({ name: 'Other grinder' }, menu, true);
  await createBean({ name: 'Swiss', caffeine: 'decaf' }, menu);
  await setCurrentBean({ caffeine: 'decaf', beanId: otherPair.decafBeanId, selected: true }, menu);
  await setHalfCaffBlend({ ...otherPair, initialGrindSize: 10 }, menu);
  await setHalfCaffBlend({ ...pair, initialGrindSize: 13 }, menu);
  await setHalfCaffBlend({ ...pair, initialGrindSize: 21, grinderId }, menu, menu);

  assert.equal((await archive('true')).status, 400);
  assert.deepEqual((await archive(true)).jsonBody, { archived: true });
  assert.deepEqual((await getMenu(menu)).jsonBody.blends.find(({ decafBeanId }) => decafBeanId === pair.decafBeanId), {
    ...pair, archived: true, initialGrindSize: 21,
  });
  assert.deepEqual((await getCurrentBeans(menu)).jsonBody.blends, [otherPair]);
  assert.equal(await loadOrderBeans(menu, 1, ids), null);
  assert.equal(await loadOrderBeans(menu, 1), null);
  assert.equal((await loadOrderBeans(menu, 1, { ...ids, decaf: otherPair.decafBeanId })).halfCaffBlend.initialGrindSize, 10);
  assert.equal((await setHalfCaffBlend({ ...pair, initialGrindSize: 20 }, menu)).status, 409);

  assert.deepEqual((await archive(false)).jsonBody, { archived: false });
  assert.deepEqual((await getCurrentBeans(menu)).jsonBody.blends, [pair, otherPair]);
  assert.equal((await loadOrderBeans(menu, 1, ids)).halfCaffBlend.initialGrindSize, 13);
  assert.equal((await getMenu(menu)).jsonBody.blends.find(({ decafBeanId }) => decafBeanId === pair.decafBeanId).initialGrindSize, 21);
});

test('rejects archiving a half-caff blend that was changed or removed before the write', async () => {
  const menu = menuRepository();
  const pair = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf' };
  const archive = (repository) => setHalfCaffBlendArchived(pair.caffeinatedBeanId, pair.decafBeanId, { archived: true }, repository);
  assert.equal((await archive(menu)).status, 404);
  await setHalfCaffBlend(pair, menu);
  for (const code of [404, 412]) {
    assert.equal((await archive({
      ...menu, replace: async () => { throw Object.assign(new Error('Changed'), { code }); },
    })).status, 409);
  }
});

test('removes a half-caff blend and its saved grind settings', async () => {
  const menu = menuRepository();
  const blend = { caffeinatedBeanId: 'local-test-bean', decafBeanId: 'local-test-decaf', initialGrindSize: 13 };
  await setHalfCaffBlend(blend, menu);

  assert.equal((await removeHalfCaffBlend(null, blend.decafBeanId, menu)).status, 400);
  assert.equal((await removeHalfCaffBlend('missing', blend.decafBeanId, menu)).status, 404);
  const removed = await removeHalfCaffBlend(blend.caffeinatedBeanId, blend.decafBeanId, menu);
  assert.equal(removed.status, 200);
  assert.deepEqual((await getMenu(menu)).jsonBody.blends, []);
  assert.equal((await loadOrderBeans(menu, 1)).halfCaffBlend.initialGrindSize, null);
  assert.equal((await removeHalfCaffBlend(blend.caffeinatedBeanId, blend.decafBeanId, menu)).status, 404);
});
