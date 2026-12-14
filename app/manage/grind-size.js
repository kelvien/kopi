export function adjustGrindSize(value, step) {
  const text = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const size = Number(text);
  const adjusted = size + step;
  if (!Number.isFinite(size) || !Number.isFinite(adjusted)) return null;
  const decimals = Math.min(text.split('.')[1]?.length ?? 0, 100);
  return String(Number(adjusted.toFixed(decimals)));
}
