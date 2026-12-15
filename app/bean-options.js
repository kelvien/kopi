import { beanColors, isBeanColor } from '../api/src/bean-colors.js';

export function beansOfType(beans, type) {
  const entries = beans?.[type];
  return Array.isArray(entries) ? entries : entries ? [entries] : [];
}

export function beanAtScrollPosition(options, scrollLeft, stride) {
  const index = Math.max(0, Math.min(Math.round(scrollLeft / stride), options.length - 1));
  return { index, beanIds: options[index].beanIds };
}

export function beanChoices(beans, caffeine, selection) {
  const types = caffeine === 0 ? ['decaf'] : caffeine === 1 ? ['caffeinated', 'decaf'] : ['caffeinated'];
  const menus = types.map((type) => beansOfType(beans, type));
  if (menus.some((menu) => menu.length === 0)) return { options: [], selected: null };

  const [first, second] = menus;
  const savedBlends = new Set((beans?.blends ?? []).map(({ caffeinatedBeanId, decafBeanId }) => (
    JSON.stringify([caffeinatedBeanId, decafBeanId])
  )));
  const combinations = second
    ? first.flatMap((bean) => second
      .filter((decaf) => savedBlends.has(JSON.stringify([bean.id, decaf.id])))
      .map((decaf) => [bean, decaf]))
    : first.map((bean) => [bean]);
  const preferred = menus.map((menu, index) => menu.find((bean) => bean.id === selection[types[index]]) ?? menu[0]);
  const options = combinations.map((parts) => ({
    id: JSON.stringify(parts.map((bean) => bean.id ?? bean.name)),
    name: parts.map((bean) => bean.name).join(' + '),
    parts,
    beanIds: Object.fromEntries(types.flatMap((type, index) => (
      typeof parts[index].id === 'string' ? [[type, parts[index].id]] : []
    ))),
  }));
  return {
    options,
    selected: options.find(({ parts }) => parts.every((bean, index) => bean === preferred[index])) ?? options[0] ?? null,
  };
}

export function availableLevels(beans) {
  if (!beans) return [0, 1, 2];
  const hasCaffeinated = beansOfType(beans, 'caffeinated').length > 0;
  const hasDecaf = beansOfType(beans, 'decaf').length > 0;
  const hasSavedBlend = Array.isArray(beans.blends) && beans.blends.length > 0;
  if (!hasCaffeinated && !hasDecaf) return [0, 2];
  return [0, 1, 2].filter((level) => (
    (level !== 0 || hasDecaf)
    && (level !== 1 || (hasCaffeinated && hasDecaf && hasSavedBlend))
    && (level !== 2 || hasCaffeinated)
  ));
}
export function beanCardColor(parts) {
  return parts.find(({ color }) => isBeanColor(color))?.color ?? parts[0].randomColor;
}

export function withRandomBeanColors(beans) {
  return {
    ...beans,
    ...Object.fromEntries(['caffeinated', 'decaf'].map((type) => [
      type,
      beansOfType(beans, type).map((bean) => ({
        ...bean,
        randomColor: beanColors[Math.floor(Math.random() * beanColors.length)].value,
      })),
    ])),
  };
}
