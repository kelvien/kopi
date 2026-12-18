export const creamerType = 'creamerFlavor';
export const isCreamerId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,139}$/.test(id);

export function publicCreamer(document) {
  if (document?.type !== creamerType || document.archived === true || !isCreamerId(document.id)
    || typeof document.flavor !== 'string' || !document.flavor.trim() || document.flavor.length > 120
    || typeof document.manufacturer !== 'string' || !document.manufacturer.trim() || document.manufacturer.length > 120) return null;
  return { id: document.id, flavor: document.flavor.trim(), manufacturer: document.manufacturer.trim() };
}

export async function getAvailableCreamers(repository) {
  const documents = await repository.listCreamers();
  const flavors = documents.filter((document) => document.available === true).map(publicCreamer).filter(Boolean)
    .sort((a, b) => a.flavor.localeCompare(b.flavor) || a.manufacturer.localeCompare(b.manufacturer));
  return { status: 200, jsonBody: { flavors } };
}

export async function loadOrderCreamer(repository, id) {
  const document = await repository.read(id);
  const creamer = publicCreamer(document);
  return document?.available === true && creamer
    ? { flavor: creamer.id, name: creamer.flavor, manufacturer: creamer.manufacturer }
    : null;
}

// Older orders only have the flavor ID and amount; never resolve snapshots against today's menu.
export function publicOrderCreamer(creamer) {
  if (!creamer || typeof creamer !== 'object') return null;
  return {
    flavor: creamer.flavor,
    amount: creamer.amount,
    ...(typeof creamer.name === 'string' && { name: creamer.name }),
    ...(typeof creamer.manufacturer === 'string' && { manufacturer: creamer.manufacturer }),
  };
}
