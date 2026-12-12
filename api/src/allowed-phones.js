export const allowedPhonesId = 'allowed-phones';

// Accept list entries written with spaces, dashes, or parentheses.
export function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[\s().-]/g, '');
  return /^\+\d{11}$/.test(digits) ? digits : null;
}

export function allowedPhones(document) {
  if (!Array.isArray(document?.phones)) return new Set();
  return new Set(document.phones.map(normalizePhone).filter(Boolean));
}

// A missing or malformed list rejects every order.
export async function isAllowedPhone(phone, repository) {
  return allowedPhones(await repository.read(allowedPhonesId)).has(phone);
}
