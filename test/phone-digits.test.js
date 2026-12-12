import test from 'node:test';
import assert from 'node:assert/strict';
import { updatePhoneDigits } from '../app/phone-digits.js';

test('fills digits in place and preserves empty positions', () => {
  const empty = Array(11).fill('');
  const first = updatePhoneDigits(empty, 0, '1');
  const third = updatePhoneDigits(first.digits, 2, '3');
  assert.deepEqual(third.digits.slice(0, 4), ['1', '', '3', '']);
  assert.equal(third.focusIndex, 3);
  assert.deepEqual(updatePhoneDigits(third.digits, 2, '').digits.slice(0, 4), ['1', '', '', '']);
});

test('accepts formatted full numbers and rejects invalid or overflowing pastes', () => {
  const empty = Array(11).fill('');
  const result = updatePhoneDigits(empty, 4, '+1 (234) 567-8900');
  assert.equal(result.digits.join(''), '12345678900');
  assert.equal(result.focusIndex, 10);
  assert.ok(updatePhoneDigits(empty, 0, '123x').error);
  assert.ok(updatePhoneDigits(empty, 0, '123456789001').error);
  assert.ok(updatePhoneDigits(empty, 10, '12').error);
});
