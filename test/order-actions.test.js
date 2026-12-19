import test from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor, canEditOrderDetails } from '../app/manage/order-actions.js';

test('drink details are editable until an order is cancelled or completed', () => {
  for (const status of ['received', 'preparing', 'ready', 'picked-up']) {
    assert.equal(canEditOrderDetails({ status, isCompleted: false }), true, status);
  }
  assert.equal(canEditOrderDetails({ status: 'cancelled', isCompleted: false }), false);
  assert.equal(canEditOrderDetails({ status: 'picked-up', isCompleted: true }), false);
});

test('completed orders have no status-change or cancel actions', () => {
  assert.deepEqual(actionsFor({ status: 'picked-up', isCompleted: true }), []);
  assert.deepEqual(actionsFor({ status: 'picked-up', isCompleted: true, photoId: 'photo-1' }), []);
});

test('uncompleted and cancelled orders keep their expected actions', () => {
  assert.deepEqual(
    actionsFor({ status: 'picked-up', isCompleted: false }).map((action) => action.label),
    ['← Ready (optional photo)', 'Cancel'],
  );
  assert.deepEqual(
    actionsFor({ status: 'picked-up', isCompleted: false, photoId: 'photo-1' }).map((action) => action.label),
    ['← Ready (keep photo)', 'Cancel'],
  );
  assert.deepEqual(
    actionsFor({ status: 'received', isCompleted: false }).map((action) => action.label),
    ['Preparing →', 'Cancel'],
  );
  assert.deepEqual(
    actionsFor({ status: 'cancelled', isCompleted: false }).map((action) => action.label),
    ['Reopen'],
  );
});
