export function beansOfType(beans, type) {
  const entries = beans?.[type];
  return Array.isArray(entries) ? entries : entries ? [entries] : [];
}

export function beanChoices(beans, caffeine, selection) {
  const types = caffeine === 0 ? ['decaf'] : caffeine === 1 ? ['caffeinated', 'decaf'] : ['caffeinated'];
  const menus = types.map((type) => beansOfType(beans, type));
  if (menus.some((menu) => menu.length === 0)) return { options: [], selected: null };

  const [first, second] = menus;
  const combinations = second ? first.flatMap((bean) => second.map((decaf) => [bean, decaf])) : first.map((bean) => [bean]);
  const preferred = menus.map((menu, index) => menu.find((bean) => bean.id === selection[types[index]]) ?? menu[0]);
  const options = combinations.map((parts) => ({
    id: JSON.stringify(parts.map((bean) => bean.id ?? bean.name)),
    name: parts.map((bean) => bean.name).join(' + '),
    parts,
    beanIds: Object.fromEntries(types.flatMap((type, index) => (
      typeof parts[index].id === 'string' ? [[type, parts[index].id]] : []
    ))),
  }));
  return { options, selected: options.find(({ parts }) => parts.every((bean, index) => bean === preferred[index])) };
}
