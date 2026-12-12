export const currentBeanId = 'current-beans';
export const beanType = 'bean';

// "current-beans" points at one bean item, e.g. { "id": "current-beans", "beanId": "peru-medium" }.
export async function readCurrentBean(repository) {
  const pointer = await repository.read(currentBeanId);
  const beanId = typeof pointer?.beanId === 'string' ? pointer.beanId.trim() : '';
  if (!beanId || beanId === currentBeanId) return undefined;
  const document = await repository.read(beanId);
  return document?.type === beanType ? document : undefined;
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
function grindSize(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && value.trim().length <= 40) return value.trim();
  return null;
}

// Snapshot of the bean saved on each order, including private grind settings.
// decafBean is the decaf bean that half-caff drinks are mixed with, if any.
export function orderBean(document, decafDocument) {
  const bean = publicBean(document);
  if (!bean) return null;
  const decaf = decafDocument?.type === beanType && decafDocument.id !== document.id ? publicBean(decafDocument) : null;
  return {
    id: document.id,
    ...bean,
    fullCaffGrindSize: grindSize(document.fullCaffGrindSize),
    halfCaffGrindSize: grindSize(document.halfCaffGrindSize),
    decafGrindSize: grindSize(document.decafGrindSize),
    ...(decaf && { decafBean: { id: decafDocument.id, name: decaf.name } }),
  };
}

export async function loadOrderBean(repository) {
  const bean = await readCurrentBean(repository);
  const decafId = typeof bean?.decafBeanTypeId === 'string' ? bean.decafBeanTypeId.trim() : '';
  const decaf = decafId && decafId !== currentBeanId ? await repository.read(decafId) : undefined;
  return orderBean(bean, decaf);
}

export async function getCurrentBean(repository) {
  return { status: 200, jsonBody: { bean: publicBean(await readCurrentBean(repository)) } };
}
