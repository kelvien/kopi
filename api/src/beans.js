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

export async function getCurrentBean(repository) {
  const document = await repository.read(currentBeanId);
  return { status: 200, jsonBody: { bean: publicBean(document) } };
}
