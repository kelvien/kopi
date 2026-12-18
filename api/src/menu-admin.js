import { allowedPhonesId, normalizePhone } from './allowed-phones.js';
import { orderCounterId } from './orders.js';
import { creamerType } from './creamers.js';
import { isBeanColor } from './bean-colors.js';
import { readShopSettings, shopStatusId } from './shop.js';
import { originalGrinder, readGrinders, resolveGrinder, unknownGrinder } from './grinders.js';
import {
  archivedBeanIds, beanCaffeine, beanCaffeineTypes, beanCountry, beanInitialGrindSize, beanSubtext, beanType, blendId, blendInitialGrindSize,
  blendType, currentBeanId, currentBeanIds, legacyGrindKeys, maxBeanCountryLength, maxSubtextLength, maxSubtextItems,
} from './beans.js';


const reservedIds = new Set([currentBeanId, allowedPhonesId, orderCounterId, shopStatusId]);
const conflict = { status: 409, jsonBody: { error: 'The menu changed while saving. Refresh and try again.' } };

function withInitialGrind(document, grinderId, size) {
  if (grinderId !== originalGrinder.id) {
    return { ...document, initialGrinds: { ...document.initialGrinds, [grinderId]: size } };
  }
  const updated = { ...document, initialGrindSize: size };
  for (const key of legacyGrindKeys) delete updated[key];
  return updated;
}

function adminBean(document, grinderId) {
  return {
    id: document.id,
    name: document.name ?? '',
    url: document.url ?? null,
    country: beanCountry(document),
    color: isBeanColor(document.color) ? document.color : null,
    subtext: beanSubtext(document),
    // null until an admin chooses the type; until then the bean counts as caffeinated.
    caffeine: beanCaffeineTypes.includes(document.caffeine) ? document.caffeine : null,
    initialGrindSize: beanInitialGrindSize(document, grinderId),
  };
}

function adminCreamer(document) {
  const archived = document.archived === true;
  return {
    id: document.id,
    flavor: document.flavor ?? '',
    manufacturer: document.manufacturer ?? '',
    available: !archived && document.available === true,
    archived,
  };
}

function adminPhones(document) {
  if (!Array.isArray(document?.phones)) return [];
  return document.phones
    .filter((entry) => entry && typeof entry === 'object' && typeof entry.phone === 'string')
    .map((entry) => ({
      phone: entry.phone,
      name: typeof entry.name === 'string' ? entry.name : '',
      isAdmin: entry.isAdmin === true,
    }));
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
  if (!beanCaffeineTypes.includes(body.caffeine)) return { error: 'Choose whether the bean is caffeinated or decaf.' };
  const { value: initialGrindSize, error } = parseInitialGrindSize(body);
  if (error) return { error };
  const country = beanCountry(body);
  if (body.country != null && (typeof body.country !== 'string' || (!country && body.country.trim()))) {
    return { error: `Country of origin must be text of at most ${maxBeanCountryLength} characters.` };
  }
  const color = body.color === '' ? null : body.color;
  if (color != null && !isBeanColor(color)) {
    return { error: 'Choose a soft card color or leave it unset for a random color.' };
  }
  // Omitted subtext keeps the saved items; null or [] clears them.
  let subtext;
  if (body.subtext !== undefined) {
    const items = body.subtext ?? [];
    if (!Array.isArray(items) || items.length > maxSubtextItems
      || items.some((item) => typeof item !== 'string' || item.trim().length > maxSubtextLength)) {
      return { error: `Subtext can have up to ${maxSubtextItems} items of at most ${maxSubtextLength} characters each.` };
    }
    subtext = beanSubtext({ subtext: items });
  }
  return { bean: {
    name, url, caffeine: body.caffeine, initialGrindSize,
    ...(body.country !== undefined && { country }),
    ...(color !== undefined && { color }),
    ...(subtext && { subtext }),
  } };
}

// Grind sizes are optional numbers or short text; numeric text is saved as a number.
export function parseGrindSize(value) {
  if (value == null || value === '') return { value: null };
  if (typeof value === 'number' && Number.isFinite(value)) return { value };
  if (typeof value === 'string' && value.trim().length <= 40) {
    const text = value.trim();
    if (!text) return { value: null };
    return { value: /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text };
  }
  return { error: 'Grind sizes must be numbers or text of at most 40 characters.' };
}

function parseInitialGrindSize(body) {
  return parseGrindSize(body.initialGrindSize !== undefined ? body.initialGrindSize : body.grindSize);
}

const adminBlend = (document, grinderId) => ({
  caffeinatedBeanId: document.caffeinatedBeanId,
  decafBeanId: document.decafBeanId,
  initialGrindSize: blendInitialGrindSize(document, grinderId),
  archived: document.archived === true,
});

// Sets the initial grind size for one caffeinated + decaf pair.
export async function setHalfCaffBlend(body, repository, settings) {
  if (!body || typeof body !== 'object' || typeof body.caffeinatedBeanId !== 'string' || typeof body.decafBeanId !== 'string') {
    return { status: 400, jsonBody: { error: 'Choose a caffeinated and a decaf bean.' } };
  }
  const { value: initialGrindSize, error } = parseInitialGrindSize(body);
  if (error) return { status: 400, jsonBody: { error } };
  const [caffeinated, decaf, grinder] = await Promise.all([
    reservedIds.has(body.caffeinatedBeanId) ? undefined : repository.read(body.caffeinatedBeanId),
    reservedIds.has(body.decafBeanId) ? undefined : repository.read(body.decafBeanId),
    resolveGrinder(settings, body.grinderId),
  ]);
  if (caffeinated?.type !== beanType || decaf?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
  if (caffeinated.caffeine !== 'caffeinated' || decaf.caffeine !== 'decaf') {
    return { status: 400, jsonBody: { error: 'A blend needs one caffeinated and one decaf bean.' } };
  }
  if (!grinder) return unknownGrinder;
  const id = blendId(caffeinated.id, decaf.id);
  const existing = await repository.read(id);
  if (existing?.type === blendType && existing.archived === true) {
    return { status: 409, jsonBody: { error: 'Restore this blend before editing it.' } };
  }
  const blend = withInitialGrind({
    ...existing, id, type: blendType, caffeinatedBeanId: caffeinated.id, decafBeanId: decaf.id,
  }, grinder.id, initialGrindSize);
  try {
    if (existing) await repository.replace(blend, existing._etag);
    else await repository.create(blend);
  } catch (saveError) {
    if (saveError.code === 404 || saveError.code === 409 || saveError.code === 412) return conflict;
    throw saveError;
  }
  return { status: 200, jsonBody: { blend: adminBlend(blend, grinder.id) } };
}

export async function setHalfCaffBlendArchived(caffeinatedBeanId, decafBeanId, body, repository) {
  if (typeof caffeinatedBeanId !== 'string' || typeof decafBeanId !== 'string') {
    return { status: 400, jsonBody: { error: 'Choose a caffeinated and a decaf bean.' } };
  }
  const archived = body?.archived;
  if (typeof archived !== 'boolean') return { status: 400, jsonBody: { error: 'Archived must be true or false.' } };
  const id = blendId(caffeinatedBeanId, decafBeanId);
  const existing = await repository.read(id);
  if (existing?.type !== blendType) return { status: 404, jsonBody: { error: 'Half-caff blend not found.' } };
  if ((existing.archived === true) !== archived) {
    try {
      await repository.replace({ ...existing, archived }, existing._etag);
    } catch (saveError) {
      if (saveError.code === 404 || saveError.code === 412) return conflict;
      throw saveError;
    }
  }
  return { status: 200, jsonBody: { archived } };
}

export async function removeHalfCaffBlend(caffeinatedBeanId, decafBeanId, repository) {
  if (typeof caffeinatedBeanId !== 'string' || typeof decafBeanId !== 'string') {
    return { status: 400, jsonBody: { error: 'Choose a caffeinated and a decaf bean.' } };
  }
  const id = blendId(caffeinatedBeanId, decafBeanId);
  const existing = await repository.read(id);
  if (existing?.type !== blendType) return { status: 404, jsonBody: { error: 'Half-caff blend not found.' } };
  try {
    await repository.delete(id, existing._etag);
  } catch (deleteError) {
    if (deleteError.code === 404 || deleteError.code === 412) return conflict;
    throw deleteError;
  }
  return { status: 200, jsonBody: { caffeinatedBeanId, decafBeanId } };
}

export async function getMenu(repository, settings) {
  const [beans, blends, pointer, phones, flavors, grinders, shop] = await Promise.all([
    repository.listBeans(),
    repository.listBlends(),
    repository.read(currentBeanId),
    settings.read(allowedPhonesId),
    repository.listCreamers(),
    readGrinders(settings),
    readShopSettings(settings),
  ]);
  return {
    status: 200,
    jsonBody: {
      beans: beans.map((bean) => adminBean(bean, grinders.activeGrinderId)).sort((a, b) => a.name.localeCompare(b.name)),
      blends: blends.map((blend) => adminBlend(blend, grinders.activeGrinderId)),
      currentBeanIds: currentBeanIds(pointer),
      archivedBeanIds: archivedBeanIds(pointer),
      ...grinders,
      phones: adminPhones(phones),
      shop,
      flavors: flavors.map(adminCreamer)
        .sort((a, b) => a.flavor.localeCompare(b.flavor) || a.manufacturer.localeCompare(b.manufacturer)),
    },
  };
}

export function validateCreamer(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'The request body must be an object.' };
  const flavor = typeof body.flavor === 'string' ? body.flavor.trim() : '';
  const manufacturer = typeof body.manufacturer === 'string' ? body.manufacturer.trim() : '';
  if (!flavor || flavor.length > 120) return { error: 'Creamer flavor is required and must be at most 120 characters.' };
  if (!manufacturer || manufacturer.length > 120) return { error: 'Manufacturer is required and must be at most 120 characters.' };
  if (typeof body.available !== 'boolean') return { error: 'Availability must be true or false.' };
  return { creamer: { flavor, manufacturer, available: body.available } };
}

export async function createCreamer(body, repository) {
  const { creamer, error } = validateCreamer(body);
  if (error) return { status: 400, jsonBody: { error } };
  const flavorSlug = slugify(creamer.flavor);
  const manufacturerSlug = slugify(creamer.manufacturer);
  if (!flavorSlug || !manufacturerSlug) return { status: 400, jsonBody: { error: 'Choose a different flavor or manufacturer.' } };
  const document = { id: `creamer--${flavorSlug}--${manufacturerSlug}`, type: creamerType, ...creamer };
  try {
    await repository.create(document);
  } catch (createError) {
    if (createError.code === 409) return { status: 409, jsonBody: { error: 'This creamer flavor and manufacturer already exist.' } };
    throw createError;
  }
  return { status: 201, jsonBody: { flavor: adminCreamer(document) } };
}

export async function updateCreamer(id, body, repository) {
  const existing = typeof id === 'string' ? await repository.read(id) : undefined;
  if (existing?.type !== creamerType) return { status: 404, jsonBody: { error: 'Creamer flavor not found.' } };
  if (existing.archived === true) return { status: 409, jsonBody: { error: 'Restore this flavor before editing it.' } };
  const { creamer, error } = validateCreamer(body);
  if (error) return { status: 400, jsonBody: { error } };
  return saveCreamer(existing, creamer, repository);
}

async function saveCreamer(existing, changes, repository) {
  const updated = { ...existing, ...changes };
  try {
    await repository.replace(updated, existing._etag);
  } catch (saveError) {
    if (saveError.code === 412 || saveError.code === 404) return conflict;
    throw saveError;
  }
  return { status: 200, jsonBody: { flavor: adminCreamer(updated) } };
}

export async function setCreamerAvailability(id, body, repository) {
  if (typeof body?.available !== 'boolean') return { status: 400, jsonBody: { error: 'Availability must be true or false.' } };
  const existing = typeof id === 'string' ? await repository.read(id) : undefined;
  if (existing?.type !== creamerType) return { status: 404, jsonBody: { error: 'Creamer flavor not found.' } };
  if (existing.archived === true) return { status: 409, jsonBody: { error: 'Restore this flavor before changing availability.' } };
  const { creamer, error } = validateCreamer({ ...existing, available: body.available });
  if (error) return { status: 400, jsonBody: { error } };
  return saveCreamer(existing, creamer, repository);
}

export async function setCreamerArchived(id, body, repository) {
  if (typeof body?.archived !== 'boolean') return { status: 400, jsonBody: { error: 'Archived must be true or false.' } };
  const existing = typeof id === 'string' ? await repository.read(id) : undefined;
  if (existing?.type !== creamerType) return { status: 404, jsonBody: { error: 'Creamer flavor not found.' } };
  if ((existing.archived === true) === body.archived) return { status: 200, jsonBody: { flavor: adminCreamer(existing) } };
  return saveCreamer(existing, { archived: body.archived, available: false }, repository);
}

export async function createBean(body, repository, settings) {
  const { bean, error } = validateBean(body);
  if (error) return { status: 400, jsonBody: { error } };
  const id = slugify(bean.name);
  if (!id || reservedIds.has(id)) return { status: 400, jsonBody: { error: 'Choose a different bean name.' } };
  const grinder = await resolveGrinder(settings, body.grinderId);
  if (!grinder) return unknownGrinder;
  const { initialGrindSize, ...details } = bean;
  const updated = withInitialGrind({ id, type: beanType, ...details }, grinder.id, initialGrindSize);
  try {
    await repository.create(updated);
  } catch (createError) {
    if (createError.code === 409) return { status: 409, jsonBody: { error: 'A bean with this name already exists.' } };
    throw createError;
  }
  return { status: 201, jsonBody: { bean: adminBean(updated, grinder.id) } };
}

export async function updateBean(id, body, repository, settings) {
  const existing = typeof id === 'string' && !reservedIds.has(id) ? await repository.read(id) : undefined;
  if (existing?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
  const { bean, error } = validateBean(body);
  if (error) return { status: 400, jsonBody: { error } };
  if (bean.caffeine !== beanCaffeine(existing)) {
    const ids = currentBeanIds(await repository.read(currentBeanId));
    if (Object.values(ids).some((currentIds) => currentIds.includes(id))) {
      return { status: 409, jsonBody: { error: 'Take this bean off the current menu before changing its type.' } };
    }
  }
  const grinder = await resolveGrinder(settings, body.grinderId);
  if (!grinder) return unknownGrinder;
  // Drop the retired half-caff decaf link; retain legacy settings unless editing the original grinder.
  const { _rid, _self, _etag, _attachments, _ts, decafBeanTypeId, ...rest } = existing;
  const { initialGrindSize, ...details } = bean;
  return saveBeanGrind(repository, existing, { ...rest, ...details }, grinder.id, initialGrindSize);
}

export async function setBeanGrindSize(id, body, repository, settings) {
  const existing = typeof id === 'string' && !reservedIds.has(id) ? await repository.read(id) : undefined;
  if (existing?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
  if (!beanCaffeineTypes.includes(body?.caffeine) || body.caffeine !== beanCaffeine(existing)) {
    return { status: 400, jsonBody: { error: "This bean doesn't match the order's caffeine type." } };
  }
  const { value: initialGrindSize, error } = parseInitialGrindSize(body);
  if (error || initialGrindSize == null) {
    return { status: 400, jsonBody: { error: error ?? 'A grind size is required.' } };
  }
  const grinder = await resolveGrinder(settings, body.grinderId);
  if (!grinder) return unknownGrinder;
  const { _rid, _self, _etag, _attachments, _ts, decafBeanTypeId, ...rest } = existing;
  return saveBeanGrind(repository, existing, rest, grinder.id, initialGrindSize);
}

async function saveBeanGrind(repository, existing, document, grinderId, size) {
  const updated = withInitialGrind(document, grinderId, size);
  try {
    await repository.replace(updated, existing._etag);
  } catch (saveError) {
    if (saveError.code === 412) return conflict;
    throw saveError;
  }
  return { status: 200, jsonBody: { bean: adminBean(updated, grinderId) } };
}

// Archive membership and menu selection live in the same item so they change together.
async function saveBeanMenu(repository, pointer, ids, archivedIds) {
  const document = {
    id: currentBeanId,
    caffeinatedBeanIds: ids.caffeinated,
    decafBeanIds: ids.decaf,
    archivedBeanIds: archivedIds,
  };
  try {
    if (pointer) await repository.replace(document, pointer._etag);
    else await repository.create(document);
  } catch (error) {
    if (error.code === 404 || error.code === 409 || error.code === 412) return false;
    throw error;
  }
  return true;
}

export async function setBeanArchived(id, body, repository) {
  const archived = body?.archived;
  if (typeof archived !== 'boolean') return { status: 400, jsonBody: { error: 'Archived must be true or false.' } };
  const bean = typeof id === 'string' && !reservedIds.has(id) ? await repository.read(id) : undefined;
  if (bean?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
  const pointer = await repository.read(currentBeanId);
  const ids = currentBeanIds(pointer);
  let archivedIds = archivedBeanIds(pointer);
  if (archivedIds.includes(id) !== archived) {
    archivedIds = archived ? [...archivedIds, id] : archivedIds.filter((archivedId) => archivedId !== id);
    for (const type of beanCaffeineTypes) ids[type] = ids[type].filter((beanId) => beanId !== id);
    if (!(await saveBeanMenu(repository, pointer, ids, archivedIds))) return conflict;
  }
  return { status: 200, jsonBody: { currentBeanIds: ids, archivedBeanIds: archivedIds } };
}

// Adds or removes one bean from its type's current menu. The old request shape
// still replaces that type's menu with one bean (or clears it when beanId is null).
export async function setCurrentBean(body, repository) {
  const caffeine = body?.caffeine;
  if (!beanCaffeineTypes.includes(caffeine)) {
    return { status: 400, jsonBody: { error: 'Choose caffeinated or decaf.' } };
  }
  const beanId = typeof body.beanId === 'string' ? body.beanId : null;
  if (body.beanId != null && beanId === null) {
    return { status: 400, jsonBody: { error: 'Choose a valid bean.' } };
  }
  if (typeof body.selected !== 'undefined' && typeof body.selected !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Menu selection must be true or false.' } };
  }
  if (beanId !== null) {
    const bean = !reservedIds.has(beanId) ? await repository.read(beanId) : undefined;
    if (bean?.type !== beanType) return { status: 404, jsonBody: { error: 'Bean not found.' } };
    if (beanCaffeine(bean) !== caffeine) {
      return { status: 400, jsonBody: { error: `This bean isn't ${caffeine === 'decaf' ? 'decaf' : 'caffeinated'}.` } };
    }
  }
  if (typeof body.selected === 'boolean' && beanId === null) {
    return { status: 400, jsonBody: { error: 'Choose a bean to add or remove.' } };
  }
  const pointer = await repository.read(currentBeanId);
  const ids = currentBeanIds(pointer);
  const archivedIds = archivedBeanIds(pointer);
  if (body.selected !== false && archivedIds.includes(beanId)) {
    return { status: 409, jsonBody: { error: 'Restore this bean before adding it to the menu.' } };
  }
  if (typeof body.selected === 'boolean') {
    ids[caffeine] = body.selected
      ? [...new Set([...ids[caffeine], beanId])]
      : ids[caffeine].filter((id) => id !== beanId);
  } else {
    ids[caffeine] = beanId ? [beanId] : [];
  }
  if (!(await saveBeanMenu(repository, pointer, ids, archivedIds))) return conflict;
  return { status: 200, jsonBody: { currentBeanIds: ids } };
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

function parseCustomerName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name.length <= 80 && Array.from(name).length >= 3
    ? { name }
    : { error: 'Name must be between 3 and 80 characters.' };
}

export async function addPhone(body, repository) {
  const phone = normalizePhone(body?.phone);
  if (!phone) {
    return { status: 400, jsonBody: { error: 'Enter + followed by 11 digits, e.g. +12345678900.' } };
  }
  if (body?.isAdmin !== undefined && typeof body.isAdmin !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Admin access must be true or false.' } };
  }
  const { name, error } = parseCustomerName(body?.name);
  if (error) return { status: 400, jsonBody: { error } };
  const existing = await repository.read(allowedPhonesId);
  const phones = Array.isArray(existing?.phones) ? existing.phones : [];
  if (phones.some((entry) => normalizePhone(typeof entry === 'string' ? entry : entry?.phone) === phone)) {
    return { status: 409, jsonBody: { error: 'This phone number is already allowed.' } };
  }
  const next = [...phones, { phone, name, isAdmin: body.isAdmin === true }];
  if (!(await savePhones(repository, existing, next))) return conflict;
  return { status: 201, jsonBody: { phones: adminPhones({ phones: next }) } };
}

export async function updatePhone(digits, body, repository) {
  const phone = normalizePhone(`+${digits}`);
  if (body?.isAdmin !== undefined && typeof body.isAdmin !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Admin access must be true or false.' } };
  }
  const { name, error } = parseCustomerName(body?.name);
  if (error) return { status: 400, jsonBody: { error } };
  const existing = await repository.read(allowedPhonesId);
  const phones = Array.isArray(existing?.phones) ? existing.phones : [];
  const current = phones.find((entry) => normalizePhone(entry?.phone) === phone);
  if (!phone || !current) {
    return { status: 404, jsonBody: { error: 'Phone number not found.' } };
  }
  const next = phones.map((entry) => (normalizePhone(entry?.phone) === phone
    ? { phone, name, isAdmin: body.isAdmin ?? (entry.isAdmin === true) }
    : entry));
  if (!(await savePhones(repository, existing, next))) return conflict;
  return { status: 200, jsonBody: { phones: adminPhones({ phones: next }) } };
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
