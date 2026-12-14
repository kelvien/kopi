const allowed = /^[+\d\s().-]*$/;

// The phone field starts with the US/Canada country code so most customers only type 10 digits.
export const defaultCountryCode = '1';

// Formats up to 11 digits as 1 (234) 567-8901, never ending on a separator so Backspace always removes a digit.
export function formatPhone(digits) {
  if (!digits) return '';
  const country = digits.slice(0, 1);
  const area = digits.slice(1, 4);
  const prefix = digits.slice(4, 7);
  const line = digits.slice(7, 11);
  let text = country;
  if (area) text += ` (${area}`;
  if (prefix) text += `) ${prefix}`;
  if (line) text += `-${line}`;
  return text;
}

// The caret position just after the given number of digits in formatted text.
function caretAfterDigits(text, count) {
  if (count <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (/\d/.test(text[index]) && (seen += 1) === count) return index + 1;
  }
  return text.length;
}

// Applies an edit to the phone field. Returns { digits, display, caret } or { error } (keeping the old value).
export function editPhone(previous, value, caret = value.length, inputType = '') {
  if (!allowed.test(value)) return { error: 'Enter digits only.' };
  let digits = value.replace(/\D/g, '');
  let before = value.slice(0, caret).replace(/\D/g, '').length;
  // Deleting a separator alone would change nothing, so delete the neighbouring digit instead.
  if (digits === previous && value.length < formatPhone(previous).length) {
    if (inputType === 'deleteContentBackward' && before > 0) {
      digits = digits.slice(0, before - 1) + digits.slice(before);
      before -= 1;
    } else if (inputType === 'deleteContentForward') {
      digits = digits.slice(0, before) + digits.slice(before + 1);
    }
  }
  if (digits.length > 11) return { error: 'Enter exactly 11 digits.' };
  const display = formatPhone(digits);
  return { digits, display, caret: caretAfterDigits(display, before) };
}

// A pasted full number replaces the field instead of being inserted into it.
// A 10-digit number without a country code gets the default one.
export function pastedPhone(text) {
  if (!allowed.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  if (digits.length === 10 && !text.trim().startsWith('+')) return defaultCountryCode + digits;
  return digits.length === 11 ? digits : null;
}
