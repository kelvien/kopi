import { allowedPhonesId, normalizePhone } from './allowed-phones.js';
import { beanType, currentBeanId } from './beans.js';

const grindKeys = ['fullCaffGrindSize', 'halfCaffGrindSize', 'decafGrindSize'];
const reservedIds = new Set([currentBeanId, allowedPhonesId]);
const conflict = { status: 409, jsonBody: { error: 'The menu changed while saving. Refresh and try again.' } };

function adminBean(document) {
  return {
    id: document.id,
    name: document.name ?? '',
    url: document.url ?? null,
    decafBeanTypeId: document.decafBeanTypeId ?? null,
    ...Object.fromEntries(grindKeys.map((key) => [key, document[key] ?? null])),
  };
}

function adminPhones(document) {
  if (!Array.isArray(document?.phones)) return [];
  return document.phones
    .filter((entry) => entry && typeof entry === 'object' && typeof entry.phone === 'string')
    .map((entry) => ({ phone: entry.phone, name: typeof entry.name === 'string' ? entry.name : '' }));
}

export function slugify(name) {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

// Returns { bean } with cleaned fields or { error } describing the first invalid field.
export function validateBean(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'The request body must be an object.' };
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 120) return { error: 'Name is required and must be at most 120 characters.' };
  let url = null;
  if (body.url != null && body.url !== '') {
    if (typeof body.url !== 'string') return { error: 'Link must be an https:// URL.' };
    try {
      const parsed = new URL(body.url.trim());
      if (parsed.protocol !== 'https:') throw new Error();
      url = parsed.href;
    } catch {
      return { error: 'Link must be an https:// URL.' };
    }
  }
  let decafBeanTypeId = null;
  if (body.decafBeanTypeId != null && body.decafBeanTypeId !== '') {
    if (typeof body.decafBeanTypeId !== 'string') return { error: 'Choose a decaf bean from the menu.' };
    decafBeanTypeId = body.decafBeanTypeId.trim();
  }
  const bean = { name, url, decafBeanTypeId };
  for (const key of grindKeys) {
    const value = body[key];
    if (value == null || value === '') bean[key] = null;
    else if (typeof value === 'number' && Number.isFinite(value)) bean[key] = value;
    else if (typeof value === 'string' && value.trim().length <= 40) {
      const text = value.trim();
      bean[key] = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
    } else return { error: 'Grind sizes must be numbers or text of at most 40 characters.' };
  }
  return { bean };
}

// The decaf bean must be a different bean on the menu.
async function checkDecafBean(id, decafBeanTypeId, repository) {
  if (!decafBeanTypeId) return null;
  const decaf = decafBeanTypeId !== id && !reservedIds.has(decafBeanTypeId)
    ? await repository.read(decafBeanTypeId)
    : undefined;
  return decaf?.type === beanType ? null : { status: 400, jsonBody: { error: 'Choose a different decaf bean from the menu.' } };
}

export async function getMenu(repository) {
  const [beans, pointer, phones] = await Promise.all([
    repository.listBeans(),
    repository.read(currentBeanId),
    repository.read(allowedPhonesId),
  ]);
  return {
    status: 200,
    jsonBody: {
      beans: beans.map(adminBean).sort((a, b) => a.name.localeCompare(b.name)),
      currentBeanId: typeof pointer?.beanId === 'string' ? pointer.beanId : null,
      phones: adminPhones(phones),
    },
  };
}

export async function createBean(body, repository) {
  const { bean, error } = validateBean(body);
  if (error) return { status: 400, jsonBody: { error } };
  const id = slugify(bean.name);
  if (!id || reservedIds.has(id)) return { status: 400, jsonBody: { error: 'Choose a different bean name.' } };
  const invalidDecaf = await checkDecafBean(id, bean.decafBeanTypeId, repository);
  if (invalidDecaf) return invalidDecaf;
  try {
    await repository.create({ id, type: beanType, ...bean });
  } catch (createError) {
    if (createError.code === 409) return { status: 409, jsonBody: { error: 'A bean with this name already exists.' } };
    throw createError;
  }
  return { status: 201, jsonBody: { bean: adminBean({ id, ...bean }) } };
}

export async function updateBean(id, body, repository) {
  const existing = typeof id === 'string' && !reservedIds.has(id) ? await repository.read(id) : undefined;
  if (existing?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
  const { bean, error } = validateBean(body);
  if (error) return { status: 400, jsonBody: { error } };
  const invalidDecaf = await checkDecafBean(id, bean.decafBeanTypeId, repository);
  if (invalidDecaf) return invalidDecaf;
  const { _rid, _self, _etag, _attachments, _ts, ...rest } = existing;
  const updated = { ...rest, ...bean };
  await repository.upsert(updated);
  return { status: 200, jsonBody: { bean: adminBean(updated) } };
}

export async function setCurrentBean(body, repository) {
  const beanId = typeof body?.beanId === 'string' ? body.beanId : '';
  const bean = beanId && !reservedIds.has(beanId) ? await repository.read(beanId) : undefined;
  if (bean?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
  await repository.upsert({ id: currentBeanId, beanId });
  return { status: 200, jsonBody: { currentBeanId: beanId } };
}

// Saves the allow-list only if nobody else changed it since it was read.
async function savePhones(repository, existing, phones) {
  try {
    if (existing) await repository.replace({ ...existing, phones }, existing._etag);
    else await repository.create({ id: allowedPhonesId, phones });
  } catch (saveError) {
    if (saveError.code === 409 || saveError.code === 412) return false;
    throw saveError;
  }
  return true;
}

export async function addPhone(body, repository) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter + followed by 11 digits, e.g. +12345678900.' } };
  }
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (name.length > 80) return { status: 400, jsonBody: { error: 'Name must be at most 80 characters.' } };
  const existing = await repository.read(allowedPhonesId);
  const phones = Array.isArray(existing?.phones) ? existing.phones : [];
  if (phones.some((entry) => normalizePhone(typeof entry === 'string' ? entry : entry?.phone) === phone)) {
    return { status: 409, jsonBody: { error: 'This phone number is already allowed.' } };
  }
  const next = [...phones, { phone, name }];
  if (!(await savePhones(repository, existing, next))) return conflict;
  return { status: 201, jsonBody: { phones: adminPhones({ phones: next }) } };
}

export async function removePhone(digits, repository) {
  const phone = normalizePhone(`+${digits}`);
  const existing = await repository.read(allowedPhonesId);
  const phones = Array.isArray(existing?.phones) ? existing.phones : [];
  const next = phones.filter((entry) => normalizePhone(typeof entry === 'string' ? entry : entry?.phone) !== phone);
  if (!phone || next.length === phones.length) return { status: 404, jsonBody: { error: 'Phone number not found.' } };
  if (!(await savePhones(repository, existing, next))) return conflict;
  return { status: 200, jsonBody: { phones: adminPhones({ phones: next }) } };
}
