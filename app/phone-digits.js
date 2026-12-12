export function updatePhoneDigits(digits, index, text) {
  if (!/^[+\d\s().-]*$/.test(text)) return { error: 'Enter digits only.' };
  const entered = text.replace(/\D/g, '');
  const start = entered.length === 11 ? 0 : index;
  if (entered.length > 11 - start) return { error: 'Enter exactly 11 digits.' };

  const next = [...digits];
  if (!entered) next[index] = '';
  else [...entered].forEach((digit, offset) => { next[start + offset] = digit; });
  return { digits: next, focusIndex: entered ? Math.min(start + entered.length, 10) : null };
}
