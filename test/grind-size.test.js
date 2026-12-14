import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustGrindSize } from '../app/manage/grind-size.js';

test('grind controls adjust the displayed size in both directions', () => {
  assert.deepEqual([-2, -1, 1, 2].map((step) => adjustGrindSize('12', step)), ['10', '11', '13', '14']);
  assert.equal(adjustGrindSize(adjustGrindSize('12', 2), 1), '15');
  assert.equal(adjustGrindSize('17', -1), '16');
  assert.equal(adjustGrindSize('0', -1), '-1');
});

test('grind adjustments preserve decimal sizes without floating-point artifacts', () => {
  assert.equal(adjustGrindSize('4.1', -2), '2.1');
  assert.equal(adjustGrindSize(' 12.50 ', 1), '13.5');
  assert.equal(adjustGrindSize('-0.5', 1), '0.5');
});

test('empty and named grind settings cannot be adjusted numerically', () => {
  for (const value of ['', ' ', 'fine', '12 clicks', '1.2.3', 'Infinity', '9'.repeat(400)]) {
    assert.equal(adjustGrindSize(value, 1), null);
  }
});
