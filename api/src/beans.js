export const currentBeanId = 'current-beans';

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
export function orderBean(document) {
  const bean = publicBean(document);
  if (!bean) return null;
  return {
    ...bean,
    fullCaffGrindSize: grindSize(document.fullCaffGrindSize),
    halfCaffGrindSize: grindSize(document.halfCaffGrindSize),
    decafGrindSize: grindSize(document.decafGrindSize),
  };
}

export async function loadOrderBean(repository) {
  return orderBean(await repository.read(currentBeanId));
}

export async function getCurrentBean(repository) {
  const document = await repository.read(currentBeanId);
  return { status: 200, jsonBody: { bean: publicBean(document) } };
}
