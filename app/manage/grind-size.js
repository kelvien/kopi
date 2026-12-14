export function adjustGrindSize(value, step) {
  const text = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const size = Number(text);
  const adjusted = size + step;
  if (!Number.isFinite(size) || !Number.isFinite(adjusted)) return null;
  const decimals = Math.min(text.split('.')[1]?.length ?? 0, 100);
  return String(Number(adjusted.toFixed(decimals)));
}

function numericSize(value) {
  const text = String(value ?? '').trim();
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

// Estimates how many grind steps move the latest timed shot to the average time of Good shots,
// using a straight-line fit of shot time against grind size across recent timed shots.
export function suggestGrindAdjustment(records) {
  const timed = (records ?? [])
    .map((record) => ({ ...record, size: numericSize(record.grindSize) }))
    .filter((record) => record.size !== null && typeof record.shotSeconds === 'number' && record.shotSeconds > 0);
  const good = timed.filter((record) => record.result === 'good');
  if (timed.length === 0) return { reason: 'no-times' };
  if (good.length === 0) return { reason: 'no-good-time' };
  const targetSeconds = good.reduce((sum, record) => sum + record.shotSeconds, 0) / good.length;
  const latest = timed[0];
  const offSeconds = targetSeconds - latest.shotSeconds;
  if (Math.abs(offSeconds) < 1) return { reason: 'on-target', targetSeconds, latest };
  const meanSize = timed.reduce((sum, record) => sum + record.size, 0) / timed.length;
  const meanSeconds = timed.reduce((sum, record) => sum + record.shotSeconds, 0) / timed.length;
  const spread = timed.reduce((sum, record) => sum + (record.size - meanSize) ** 2, 0);
  if (spread === 0) return { reason: 'one-size', targetSeconds, latest };
  const secondsPerStep = timed.reduce((sum, record) => sum + (record.size - meanSize) * (record.shotSeconds - meanSeconds), 0) / spread;
  if (Math.abs(secondsPerStep) < 0.1) return { reason: 'no-trend', targetSeconds, latest };
  const steps = Math.round(offSeconds / secondsPerStep);
  if (steps === 0) return { reason: 'on-target', targetSeconds, latest };
  return {
    targetSeconds,
    latest,
    secondsPerStep,
    steps,
    grindSize: adjustGrindSize(latest.grindSize, steps),
  };
}
