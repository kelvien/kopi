import test from 'node:test';
import assert from 'node:assert/strict';
import { findCustomer } from '../src/allowed-phones.js';
import { loadOrderBean } from '../src/beans.js';
import { getLocalRepositories } from '../src/local-repositories.js';
import { addPhone, createBean, getMenu, removePhone, setCurrentBean, updateBean } from '../src/menu-admin.js';

const menuRepository = () => getLocalRepositories({
  KOPI_LOCAL_TEST_DATA: 'true',
  AZURE_FUNCTIONS_ENVIRONMENT: 'Development',
}).COSMOS_MENU_CONTAINER;

test('adds, edits, and switches the current bean', async () => {
  const menu = menuRepository();
  const created = await createBean({ name: 'Peru Medium', url: 'https://example.com/peru', decafGrindSize: '16' }, menu);
  assert.equal(created.status, 201);
  assert.equal(created.jsonBody.bean.id, 'peru-medium');
  assert.equal(created.jsonBody.bean.decafGrindSize, 16);
  assert.equal((await createBean({ name: 'Peru  medium' }, menu)).status, 409);
  assert.equal((await createBean({ name: 'Bad', url: 'http://example.com' }, menu)).status, 400);

  const updated = await updateBean('peru-medium', { name: 'Peru Dark', fullCaffGrindSize: 'fine' }, menu);
  assert.equal(updated.jsonBody.bean.name, 'Peru Dark');
  assert.equal(updated.jsonBody.bean.url, null);
  assert.equal((await updateBean('current-beans', { name: 'X' }, menu)).status, 404);
  assert.equal((await updateBean('peru-medium', { name: 'Peru Dark', decafBeanTypeId: 'peru-medium' }, menu)).status, 400);
  assert.equal((await createBean({ name: 'Blend', decafBeanTypeId: 'missing' }, menu)).status, 400);
  const mixed = await updateBean('local-test-bean', { name: 'Local Test Roast', decafBeanTypeId: 'peru-medium' }, menu);
  assert.equal(mixed.jsonBody.bean.decafBeanTypeId, 'peru-medium');

  assert.equal((await setCurrentBean({ beanId: 'missing' }, menu)).status, 404);
  assert.equal((await setCurrentBean({ beanId: 'peru-medium' }, menu)).status, 200);
  assert.equal((await loadOrderBean(menu)).fullCaffGrindSize, 'fine');
  const { jsonBody } = await getMenu(menu);
  assert.equal(jsonBody.currentBeanId, 'peru-medium');
  assert.deepEqual(jsonBody.beans.map((bean) => bean.id), ['local-test-bean', 'peru-medium']);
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
