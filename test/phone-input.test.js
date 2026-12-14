import test from 'node:test';
import assert from 'node:assert/strict';
import { editPhone, formatPhone, pastedPhone } from '../app/phone-input.js';

test('formats digits as they are typed without ending on a separator', () => {
  assert.deepEqual(['', '1', '12', '1234', '12345', '1234567', '12345678', '12345678901'].map(formatPhone), [
    '', '1', '1 (2', '1 (234', '1 (234) 5', '1 (234) 567', '1 (234) 567-8', '1 (234) 567-8901',
  ]);
});

test('accepts typed, autofilled, and pasted numbers and rejects letters or extra digits', () => {
  assert.deepEqual(editPhone('1234', '1 (2345'), { digits: '12345', display: '1 (234) 5', caret: 9 });
  assert.deepEqual(editPhone('', '+1 234-567-8901'), { digits: '12345678901', display: '1 (234) 567-8901', caret: 16 });
  assert.deepEqual(editPhone('123', '1 (23x'), { error: 'Enter digits only.' });
  assert.deepEqual(editPhone('12345678901', '1 (234) 567-89012'), { error: 'Enter exactly 11 digits.' });
  assert.equal(pastedPhone('+1 (234) 567-8901'), '12345678901');
  assert.equal(pastedPhone('234 567'), null);
  assert.equal(pastedPhone('call 12345678901'), null);
});

test('assumes the +1 country code for pasted 10-digit numbers', () => {
  assert.equal(pastedPhone('(234) 567-8901'), '12345678901');
  // An explicit + means the country code is included, so 10 digits are incomplete.
  assert.equal(pastedPhone('+234 567 8901'), null);
});

test('edits in the middle keep the caret next to the edited digit', () => {
  // Typing 9 after the 2 in "1 (234) 5".
  const inserted = editPhone('12345', '1 (2934) 5', 5, 'insertText');
  assert.deepEqual(inserted, { digits: '129345', display: '1 (293) 45', caret: 5 });
});

test('Backspace or Delete next to a separator removes the neighbouring digit', () => {
  // Caret after ") " in "1 (234) 567"; Backspace removes the space.
  const backspace = editPhone('1234567', '1 (234)567', 7, 'deleteContentBackward');
  assert.deepEqual(backspace, { digits: '123567', display: '1 (235) 67', caret: 5 });
  // Caret before ") " in "1 (234) 567"; Delete removes the ")".
  const forward = editPhone('1234567', '1 (234 567', 6, 'deleteContentForward');
  assert.deepEqual(forward, { digits: '123467', display: '1 (234) 67', caret: 6 });
  assert.deepEqual(editPhone('1', '', 0, 'deleteContentBackward'), { digits: '', display: '', caret: 0 });
});
