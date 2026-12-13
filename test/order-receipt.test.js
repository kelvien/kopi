import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatOrderDate, getReceiptDurations } from '../app/orders/receipt-details.js';

test('calculates ordered, preparation, and total receipt times from the latest order cycle', () => {
  const statusHistory = [
    { status: 'received', at: '2026-12-13T10:00:00.000Z' },
    { status: 'preparing', at: '2026-12-13T10:02:00.000Z' },
    { status: 'ready', at: '2026-12-13T10:08:00.000Z' },
    { status: 'picked-up', at: '2026-12-13T10:10:00.000Z' },
    { status: 'completed', at: '2026-12-13T10:11:00.000Z' },
  ];
  assert.deepEqual(getReceiptDurations(statusHistory, statusHistory[0].at), {
    orderedToPreparing: 2 * 60000,
    preparingToReady: 6 * 60000,
    total: 8 * 60000,
  });
  assert.deepEqual(getReceiptDurations([], statusHistory[0].at), {
    orderedToPreparing: null, preparingToReady: null, total: null,
  });
});

test('formats receipt times and handles unavailable timestamps', () => {
  assert.equal(formatDuration(0), 'less than 1 second');
  assert.equal(formatDuration(65000), '1 min 5 sec');
  assert.equal(formatDuration(3600000), '1 hr');
  assert.equal(formatDuration(-1), null);
  assert.equal(formatOrderDate('invalid'), 'Date unavailable');
  assert.notEqual(formatOrderDate('2026-12-13T10:00:00.000Z'), 'Date unavailable');
});
