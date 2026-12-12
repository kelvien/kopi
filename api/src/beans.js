export const currentBeanId = 'current-beans';
export const beanType = 'bean';
export const beanCaffeineTypes = ['caffeinated', 'decaf'];

// Beans saved before caffeine types existed count as caffeinated.
export const beanCaffeine = (document) => (document?.caffeine === 'decaf' ? 'decaf' : 'caffeinated');

// Grind sizes each bean type keeps. The half-caff grind depends on the caffeinated and decaf beans mixed for an
// order, so admins enter it on each half-caff order instead (order.beans.halfCaffGrindSize).
export const grindKeysByType = {
  caffeinated: ['fullCaffGrindSize'],
  decaf: ['decafGrindSize'],
};

// Indexed by order caffeine level: 0 decaf, 1 half caff, 2 full caff.
const beanTypesForLevel = [['decaf'], ['caffeinated', 'decaf'], ['caffeinated']];
export const grindKeyForLevel = ['decafGrindSize', null, 'fullCaffGrindSize'];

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

// Snapshot of the beans an order uses. 100% and decaf orders save the bean's grind size under that level's name;
// half-caff orders save both beans and a halfCaffGrindSize for the mix, which an admin fills in on the order.
export function orderBeans(current, caffeine) {
  const beans = {};
  for (const type of beanTypesForLevel[caffeine]) {
    const bean = publicBean(current[type]);
    if (!bean) continue;
    const key = grindKeyForLevel[caffeine];
    beans[type] = { id: current[type].id, ...bean, ...(key && { [key]: grindSize(current[type][key]) }) };
  }
  if (caffeine === 1) beans.halfCaffGrindSize = null;
  return beans;
}

// Returns null when today's beans don't cover the caffeine level.
export async function loadOrderBeans(repository, caffeine) {
  const current = await readCurrentBeans(repository);
  return isLevelAvailable(current, caffeine) ? orderBeans(current, caffeine) : null;
}

export async function getCurrentBeans(repository) {
  const current = await readCurrentBeans(repository);
  return {
    status: 200,
    jsonBody: { beans: Object.fromEntries(beanCaffeineTypes.map((type) => [type, publicBean(current[type])])) },
  };
}
