export const allowedPhonesId = 'allowed-phones';

// Accept list entries written with spaces, dashes, or parentheses.
export function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[\s().-]/g, '');
  return /^\+\d{11}$/.test(digits) ? digits : null;
}

export function customerForPhone(phone, document) {
  if (!Array.isArray(document?.phones)) return null;
  const matches = document.phones.filter((entry) => (
    entry && typeof entry === 'object' && !Array.isArray(entry)
    && normalizePhone(entry.phone) === phone
  ));
  if (matches.length !== 1) return null;
  const name = matches[0].name;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) return null;
  return { name: name.trim(), phone };
}

export async function findCustomer(phone, repository) {
  return customerForPhone(phone, await repository.read(allowedPhonesId));
}

export async function checkPhone(body, repository) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } };
  }
  if (!(await findCustomer(phone, repository))) {
    return { status: 403, jsonBody: { error: 'This phone number is not approved to place orders.' } };
  }
  return { status: 200, jsonBody: { allowed: true } };
}
