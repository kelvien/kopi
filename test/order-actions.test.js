import test from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor } from '../app/manage/order-actions.js';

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
