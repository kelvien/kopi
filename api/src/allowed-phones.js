import { createHash, timingSafeEqual } from 'node:crypto';

export const allowedPhonesId = 'allowed-phones';
export const minPasscodeLength = 8;
const notInClub = { status: 403, jsonBody: { error: 'Your phone number is not part of the Kopi club yet.' } };

// Accept list entries written with spaces, dashes, or parentheses.
export function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[\s().-]/g, '');
  return /^\+\d{11}$/.test(digits) ? digits : null;
}

// ADMIN_PASSCODES holds the admin promo codes, separated by commas.
export function parsePasscodes(setting) {
  if (typeof setting !== 'string') return [];
  return setting.split(',').map((value) => value.trim()).filter((value) => value.length >= minPasscodeLength);
}

const digest = (value) => createHash('sha256').update(value).digest();

// passcodes come from parsePasscodes, so a missing or empty passcode never matches.
export function passcodeMatches(provided, passcodes) {
  const candidate = digest(typeof provided === 'string' ? provided : '');
  // Compare against every passcode so timing doesn't reveal which one matched.
  return passcodes.reduce((found, passcode) => timingSafeEqual(candidate, digest(passcode)) || found, false);
}

export function customerForPhone(phone, document) {
  if (!Array.isArray(document?.phones)) return null;
  const matches = document.phones.filter((entry) => (
    entry && typeof entry === 'object' && !Array.isArray(entry)
    && normalizePhone(entry.phone) === phone
  ));
  if (matches.length !== 1) return null;
  const { name: storedName } = matches[0];
  if (typeof storedName !== 'string') return null;
  const name = storedName.trim();
  if (name.length > 80) return null;
  return { name, phone, isAdmin: matches[0].isAdmin === true };
}

// An admin's number counts as a club member only together with one of the passcodes (the promo code),
// so without it an admin is treated exactly like a number that isn't on the list.
async function memberForPhone(phone, repository, passcode, passcodes) {
  const customer = customerForPhone(phone, await repository.read(allowedPhonesId));
  // Always compare so the response time doesn't reveal which numbers belong to admins.
  const unlocked = passcodeMatches(passcode, passcodes);
  return customer && (!customer.isAdmin || unlocked) ? customer : null;
}

export async function findCustomer(phone, repository, passcode, passcodes = []) {
  const customer = await memberForPhone(phone, repository, passcode, passcodes);
  return customer ? { name: customer.name, phone: customer.phone } : null;
}

export async function isAdminPhone(value, passcode, repository, passcodes = []) {
  const phone = normalizePhone(value);
  if (!phone) return false;
  return (await memberForPhone(phone, repository, passcode, passcodes))?.isAdmin === true;
}

export async function checkPhone(body, repository, passcodes = []) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter an 11-digit phone number with country and area code, e.g. +12345678900.' } };
  }
  const customer = await memberForPhone(phone, repository, body.passcode, passcodes);
  if (!customer) return notInClub;
  const { name, isAdmin } = customer;
  return {
    status: 200,
    jsonBody: name ? { allowed: true, name, isAdmin } : { allowed: true, isAdmin },
  };
}
