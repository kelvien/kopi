export const creamerLabel = (flavor) => `${flavor.flavor} (${flavor.manufacturer})`;

export function selectedCreamerId(flavors, selected) {
  if (flavors.length === 1) return flavors[0].id;
  return flavors.some((flavor) => flavor.id === selected) ? selected : '';
}
