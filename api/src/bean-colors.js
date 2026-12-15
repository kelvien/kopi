export const beanColors = [
  { value: 'sand', label: 'Soft sand' },
  { value: 'lavender', label: 'Soft lavender' },
  { value: 'butter', label: 'Butter yellow' },
  { value: 'rose', label: 'Dusty rose' },
  { value: 'peach', label: 'Soft peach' },
  { value: 'sage', label: 'Soft sage' },
  { value: 'sky', label: 'Powder blue' },
  { value: 'mint', label: 'Soft mint' },
  { value: 'lilac', label: 'Dusty lilac' },
  { value: 'oat', label: 'Oat cream' },
  { value: 'clay', label: 'Soft terracotta' },
  { value: 'slate', label: 'Mist gray' },
];

export function isBeanColor(value) {
  return beanColors.some((color) => color.value === value);
}
