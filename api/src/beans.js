import { originalGrinder } from './grinders.js';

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

// "current-beans" points at up to one bean of each type:
// { "id": "current-beans", "caffeinatedBeanId": "peru-medium", "decafBeanId": "swiss-decaf" }.
// An older pointer's "beanId" counts as the caffeinated bean.
export function currentBeanIds(pointer) {
  const clean = (value) => {
    const id = typeof value === 'string' ? value.trim() : '';
    return id && id !== currentBeanId ? id : null;
  };
  return {
    caffeinated: clean(pointer?.caffeinatedBeanId !== undefined ? pointer.caffeinatedBeanId : pointer?.beanId),
    decaf: clean(pointer?.decafBeanId),
  };
}

// Returns { caffeinated, decaf } bean documents; a missing or mismatched bean is undefined.
export async function readCurrentBeans(repository) {
  const ids = currentBeanIds(await repository.read(currentBeanId));
  const documents = await Promise.all(beanCaffeineTypes.map((type) => (ids[type] ? repository.read(ids[type]) : undefined)));
  return Object.fromEntries(beanCaffeineTypes.map((type, index) => {
    const document = documents[index];
    return [type, document?.type === beanType && beanCaffeine(document) === type ? document : undefined];
  }));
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

// Grinder settings are numbers or short labels such as "12" or "fine".
export function grindSize(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && value.trim().length <= 40) return value.trim();
  return null;
}

// With no current beans at all, every level stays available; otherwise each bean the level needs must be current.
export function isLevelAvailable(current, caffeine) {
  const set = beanCaffeineTypes.filter((type) => publicBean(current[type]));
  return set.length === 0 || beanTypesForLevel[caffeine].every((type) => set.includes(type));
}

// Snapshot the menu starting point separately from the grind chosen during preparation.
export function orderBeans(current, caffeine) {
  const beans = {};
  for (const type of beanTypesForLevel[caffeine]) {
    const bean = publicBean(current[type]);
    if (!bean) continue;
    beans[type] = {
      id: current[type].id,
      ...bean,
      ...(caffeine !== 1 && { initialGrindSize: grindSize(beanInitialGrindSize(current[type])), grindSize: null }),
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
    grindSize: null,
  };
}

// Returns { beans } (plus halfCaffBlend for half-caff orders), or null when today's beans don't cover the level.
export async function loadOrderBeans(repository, caffeine) {
  const current = await readCurrentBeans(repository);
  if (!isLevelAvailable(current, caffeine)) return null;
  const beans = orderBeans(current, caffeine);
  if (caffeine !== 1) return { beans };
  const blend = current.caffeinated && current.decaf
    ? await repository.read(blendId(current.caffeinated.id, current.decaf.id))
    : undefined;
  return { beans, halfCaffBlend: orderHalfCaffBlend(current, blend) };
}

export async function getCurrentBeans(repository) {
  const current = await readCurrentBeans(repository);
  return {
    status: 200,
    jsonBody: { beans: Object.fromEntries(beanCaffeineTypes.map((type) => [type, publicBean(current[type])])) },
  };
}
