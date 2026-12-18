import { originalGrinder } from './grinders.js';
import { isBeanColor } from './bean-colors.js';

export const currentBeanId = 'current-beans';
export const beanType = 'bean';
// A half-caff blend pairs one caffeinated and one decaf bean with the grind size for that mix.
export const blendType = 'halfCaffBlend';
export const blendId = (caffeinatedBeanId, decafBeanId) => `half-caff--${caffeinatedBeanId}--${decafBeanId}`;
export const beanCaffeineTypes = ['caffeinated', 'decaf'];

// Beans saved before caffeine types existed count as caffeinated.
export const beanCaffeine = (document) => (document?.caffeine === 'decaf' ? 'decaf' : 'caffeinated');

// Read older menu documents without a migration. An explicit null initial setting stays unset.
export const legacyGrindKeys = ['grindSize', 'fullCaffGrindSize', 'decafGrindSize', 'halfCaffGrindSize'];
const legacyGrindKeyByType = { caffeinated: 'fullCaffGrindSize', decaf: 'decafGrindSize' };
export const beanInitialGrindSize = (document, grinderId = originalGrinder.id) => grinderId !== originalGrinder.id
  ? document?.initialGrinds?.[grinderId] ?? null
  : document?.initialGrindSize !== undefined
    ? document.initialGrindSize
    : document?.grindSize ?? document?.[legacyGrindKeyByType[beanCaffeine(document)]] ?? null;
export const blendInitialGrindSize = (document, grinderId = originalGrinder.id) => grinderId !== originalGrinder.id
  ? document?.initialGrinds?.[grinderId] ?? null
  : document?.initialGrindSize !== undefined ? document.initialGrindSize : document?.grindSize ?? null;

// Indexed by order caffeine level: 0 decaf, 1 half caff, 2 full caff.
const beanTypesForLevel = [['decaf'], ['caffeinated', 'decaf'], ['caffeinated']];

function cleanBeanIds(value) {
  const values = Array.isArray(value) ? value : [value];
  return [...new Set(values
    .filter((id) => typeof id === 'string')
    .map((id) => id.trim())
    .filter((id) => id && id !== currentBeanId))];
}

export const archivedBeanIds = (pointer) => cleanBeanIds(pointer?.archivedBeanIds);

// Older pointers with one ID per type (or the original "beanId") remain readable.
export function currentBeanIds(pointer) {
  const archived = new Set(archivedBeanIds(pointer));
  const active = (value) => cleanBeanIds(value).filter((id) => !archived.has(id));
  return {
    caffeinated: active(pointer?.caffeinatedBeanIds !== undefined
      ? pointer.caffeinatedBeanIds
      : pointer?.caffeinatedBeanId !== undefined ? pointer.caffeinatedBeanId : pointer?.beanId),
    decaf: active(pointer?.decafBeanIds !== undefined ? pointer.decafBeanIds : pointer?.decafBeanId),
  };
}

// Returns arrays of valid caffeinated and decaf bean documents.
export async function readCurrentBeans(repository) {
  const ids = currentBeanIds(await repository.read(currentBeanId));
  const documents = await Promise.all(beanCaffeineTypes.map((type) => Promise.all(ids[type].map((id) => repository.read(id)))));
  return Object.fromEntries(beanCaffeineTypes.map((type, index) => [
    type,
    documents[index].filter((document) => document?.type === beanType && beanCaffeine(document) === type),
  ]));
}

// Only expose a display name and an https link from the editable document.
export function publicBean(document) {
  if (!document || typeof document.name !== 'string') return null;
  const name = document.name.trim();
  if (!name || name.length > 120) return null;
  let url = null;
  if (typeof document.url === 'string' && document.url.trim()) {
    try {
      const parsed = new URL(document.url.trim());
      if (parsed.protocol === 'https:') url = parsed.href;
    } catch {
      url = null;
    }
  }
  return { name, url };
}

export const maxSubtextItems = 6;
export const maxSubtextLength = 30;
export const maxBeanCountryLength = 60;

export function beanCountry(document) {
  const country = typeof document?.country === 'string' ? document.country.trim().replace(/\s+/g, ' ') : '';
  return country && country.length <= maxBeanCountryLength ? country : null;
}

// Short labels shown under a bean, such as "Medium roast" or "Nutty", trimmed and without case-insensitive repeats.
export function beanSubtext(document) {
  if (!Array.isArray(document?.subtext)) return [];
  const items = [];
  for (const value of document.subtext) {
    if (typeof value !== 'string') continue;
    const item = value.trim().replace(/\s+/g, ' ');
    if (!item || item.length > maxSubtextLength) continue;
    if (items.some((existing) => existing.toLowerCase() === item.toLowerCase())) continue;
    items.push(item);
    if (items.length === maxSubtextItems) break;
  }
  return items;
}

// Grinder settings are numbers or short labels such as "12" or "fine".
export function grindSize(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && value.trim().length <= 40) return value.trim();
  return null;
}

// With no current beans at all, every level stays available; otherwise each bean the level needs must be current.
export function isLevelAvailable(current, caffeine) {
  const set = beanCaffeineTypes.filter((type) => current[type].some(publicBean));
  return set.length === 0 || beanTypesForLevel[caffeine].every((type) => set.includes(type));
}

// Snapshot the menu starting point separately from the grind chosen during preparation.
export function orderBeans(current, caffeine, selectedIds = {}) {
  const beans = {};
  for (const type of beanTypesForLevel[caffeine]) {
    const available = current[type].filter((bean) => publicBean(bean));
    const document = Object.hasOwn(selectedIds, type)
      ? available.find((bean) => bean.id === selectedIds[type])
      : available[0];
    if (!document && (available.length || Object.hasOwn(selectedIds, type))) return null;
    const bean = publicBean(document);
    if (!bean) continue;
    beans[type] = {
      id: document.id,
      ...bean,
      ...(caffeine !== 1 && { initialGrindSize: grindSize(beanInitialGrindSize(document)) }),
    };
  }
  return beans;
}

// Snapshot of the half-caff blend for the current pair, saved on half-caff orders as order.halfCaffBlend.
// Admins can still change its grind size on the order.
export function orderHalfCaffBlend(current, blend) {
  const caffeinatedBeanId = current.caffeinated?.id ?? null;
  const decafBeanId = current.decaf?.id ?? null;
  return {
    id: caffeinatedBeanId && decafBeanId ? blendId(caffeinatedBeanId, decafBeanId) : null,
    caffeinatedBeanId,
    decafBeanId,
    initialGrindSize: grindSize(blend?.type === blendType ? blendInitialGrindSize(blend) : null),
  };
}

// Returns { beans } (plus halfCaffBlend for half-caff orders), or null when today's beans don't cover the level.
export async function loadOrderBeans(repository, caffeine, selectedIds = {}) {
  const current = await readCurrentBeans(repository);
  if (!isLevelAvailable(current, caffeine)) return null;
  const beans = orderBeans(current, caffeine, selectedIds);
  if (!beans) return null;
  if (caffeine !== 1) return { beans };
  const caffeinated = current.caffeinated.find((bean) => bean.id === beans.caffeinated?.id);
  const decaf = current.decaf.find((bean) => bean.id === beans.decaf?.id);
  const blend = caffeinated && decaf
    ? await repository.read(blendId(caffeinated.id, decaf.id))
    : undefined;
  if (blend?.type === blendType && blend.archived === true) return null;
  return { beans, halfCaffBlend: orderHalfCaffBlend({ caffeinated, decaf }, blend) };
}

export async function getCurrentBeans(repository) {
  const [current, savedBlends] = await Promise.all([
    readCurrentBeans(repository),
    repository.listBlends(),
  ]);
  const availableBeans = Object.fromEntries(beanCaffeineTypes.map((type) => [
    type,
    current[type].filter((bean) => publicBean(bean)),
  ]));
  const savedBlendPairs = new Set(savedBlends
    .filter((blend) => blend?.type === blendType && blend.archived !== true)
    .map((blend) => JSON.stringify([blend.caffeinatedBeanId, blend.decafBeanId])));
  return {
    status: 200,
    jsonBody: {
      beans: Object.fromEntries(beanCaffeineTypes.map((type) => [type, availableBeans[type].flatMap((bean) => {
        const details = publicBean(bean);
        const country = beanCountry(bean);
        return details ? [{
          id: bean.id, ...details, subtext: beanSubtext(bean),
          ...(country && { country }),
          ...(isBeanColor(bean.color) && { color: bean.color }),
        }] : [];
      })])),
      blends: availableBeans.caffeinated.flatMap((caffeinated) => availableBeans.decaf.flatMap((decaf) => (
        savedBlendPairs.has(JSON.stringify([caffeinated.id, decaf.id]))
          ? [{ caffeinatedBeanId: caffeinated.id, decafBeanId: decaf.id }]
          : []
      ))),
    },
  };
}
