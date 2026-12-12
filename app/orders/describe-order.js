const caffeineLabels = ['Decaf', 'Half-caffeinated', 'Full-caff'];
const coffeeLabels = { latte: 'Latte', cortado: 'Cortado' };
const flavorLabels = {
  'brown-sugar': 'Brown sugar',
  'cinnamon-coffee-cake': 'Cinnamon coffee cake',
  gingerbread: 'Gingerbread',
};

export function describeOrder(order) {
  const drink = `${caffeineLabels[order.caffeine]} ${coffeeLabels[order.coffee]}`;
  if (!order.creamer) return drink;
  return `${drink} with ${flavorLabels[order.creamer.flavor]} creamer (sweet level ${order.creamer.amount}%)`;
}
