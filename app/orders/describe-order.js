const caffeineLabels = ['Decaf', 'Half-caffeinated', 'Full-caff'];
const coffeeLabels = { latte: 'Latte', cortado: 'Cortado' };
const flavorLabels = {
  'brown-sugar': 'Brown sugar',
  'cinnamon-coffee-cake': 'Cinnamon coffee cake',
  gingerbread: 'Gingerbread',
};

export function describeCreamer(creamer) {
  const name = creamer.name || flavorLabels[creamer.flavor] || creamer.flavor;
  return creamer.manufacturer ? `${name} (${creamer.manufacturer})` : name;
}

export function describeOrder(order) {
  const drink = `${caffeineLabels[order.caffeine]} ${coffeeLabels[order.coffee]}`;
  if (!order.creamer) return drink;
  return `${drink} with ${describeCreamer(order.creamer)} creamer (sweet level ${order.creamer.amount}%)`;
}
