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

const oppositeResult = { 'too-fast': 'too-slow', 'too-slow': 'too-fast' };
export const shotResultLabels = { good: 'Good shot', 'too-fast': 'Too fast', 'too-slow': 'Too slow' };
export const stepRuleOfThumb = 'Move 1 step if the shot was a little off, 2–3 if it was clearly off, and 4–5 only if it gushed or choked.';

export function shotScoreResult(score) {
  return score === 0 ? 'good' : score < 0 ? 'too-fast' : 'too-slow';
}

export function shotScoreLabel(score) {
  const label = shotResultLabels[shotScoreResult(score)];
  return score === 0 ? label : `${label} (${Math.abs(score)}/5)`;
}

export function grindRecommendation(records, lastGood) {
  const scored = suggestFromScore(records, lastGood);
  const suggestion = suggestGrindAdjustment(records);
  const rated = suggestFromResults(records, lastGood);
  const useTimed = Boolean(suggestion.steps && !(rated.latest?.at > suggestion.latest.at));
  let direction = null;
  if (scored.latest && scored.reason !== 'good') direction = scored.score < 0 ? 'finer' : 'coarser';
  else if (!scored.latest && useTimed) direction = suggestion.steps * suggestion.secondsPerStep > 0 ? 'finer' : 'coarser';
  else if (!scored.latest && rated.latest?.result === 'too-fast') direction = 'finer';
  else if (!scored.latest && rated.latest?.result === 'too-slow') direction = 'coarser';
  return { scored, suggestion, rated, useTimed, direction };
}

export function finerGrindStep({ recent, lastGood }) {
  const scored = suggestFromScore(recent, lastGood);
  if (scored.sizeSteps) return Math.sign(scored.sizeSteps) * (scored.score < 0 ? 1 : -1);

  const timed = suggestGrindAdjustment(recent);
  const rated = suggestFromResults(recent, lastGood);
  if (timed.steps && !(rated.latest?.at > timed.latest.at)) return Math.sign(timed.secondsPerStep);
  if (rated.reason === 'good') {
    const previous = recent.find((shot) => shot.result in oppositeResult
      && numericSize(shot.grindSize) !== null && numericSize(shot.grindSize) !== rated.latest.size);
    if (!previous) return null;
    const towardGood = Math.sign(rated.latest.size - numericSize(previous.grindSize));
    return previous.result === 'too-fast' ? towardGood : -towardGood;
  }
  if (rated.other) {
    const towardOther = Math.sign(rated.other.size - rated.latest.size);
    return rated.latest.result === 'too-fast' ? towardOther : -towardOther;
  }
  return null;
}

export function suggestFromScore(records, lastGood) {
  const shots = [...(records ?? []), ...(lastGood ? [lastGood] : [])];
  const latestIndex = shots.findIndex((record) => Number.isInteger(record.shotScore) && record.shotScore >= -5 && record.shotScore <= 5);
  if (latestIndex === -1) return { reason: 'no-score' };
  const latest = { ...shots[latestIndex], size: numericSize(shots[latestIndex].grindSize) };
  if (latest.shotScore === 0) return { reason: 'good', latest };

  const result = shotScoreResult(latest.shotScore);
  const reference = shots.slice(latestIndex + 1).find((record) => {
    const size = numericSize(record.grindSize);
    if (latest.size === null || size === null || size === latest.size) return false;
    if (record.result === 'good' || record.result === oppositeResult[result]) return true;
    return Number.isInteger(record.shotScore)
      && Math.abs(record.shotScore) < Math.abs(latest.shotScore);
  });
  const steps = Math.abs(latest.shotScore);
  if (!reference) {
    return { latest, score: latest.shotScore, steps, direction: result === 'too-fast' ? 'finer' : 'coarser' };
  }
  const sizeDirection = Math.sign(numericSize(reference.grindSize) - latest.size);
  const sizeSteps = sizeDirection * steps;
  return {
    basis: 'observed-direction',
    latest,
    other: reference,
    score: latest.shotScore,
    steps,
    sizeSteps,
    grindSize: adjustGrindSize(latest.grindSize, sizeSteps),
  };
}

// Suggests a grind from Good / Too fast / Too slow ratings alone, so it works without shot times.
// Grinders number their sizes in either direction, so the direction comes from recorded results.
export function suggestFromResults(records, lastGood) {
  const rated = [...(records ?? []), ...(lastGood ? [lastGood] : [])]
    .map((record) => ({ ...record, size: numericSize(record.grindSize) }))
    .filter((record) => record.size !== null && (record.result === 'good' || record.result in oppositeResult));
  const latest = rated[0];
  if (!latest) return { reason: 'no-results' };
  if (latest.result === 'good') return { reason: 'good', latest };
  const good = rated.find((record) => record.result === 'good' && record.size !== latest.size);
  if (good) {
    return { basis: 'good', latest, other: good, steps: Number((good.size - latest.size).toFixed(6)), grindSize: String(good.grindSize).trim() };
  }
  const opposite = rated.find((record) => record.result === oppositeResult[latest.result] && record.size !== latest.size);
  if (!opposite) return { reason: 'no-direction', latest };
  const gap = opposite.size - latest.size;
  if (Math.abs(gap) < 2) return { reason: 'between', latest, other: opposite };
  const steps = Math.sign(gap) * Math.round(Math.abs(gap) / 2);
  return { basis: 'between', latest, other: opposite, steps, grindSize: adjustGrindSize(latest.grindSize, steps) };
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
