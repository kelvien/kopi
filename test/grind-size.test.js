import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustGrindSize, finerGrindStep, grindRecommendation, shotScoreLabel, shotScoreResult, suggestFromResults, suggestFromScore, suggestGrindAdjustment,
} from '../app/manage/grind-size.js';

test('grind controls adjust the displayed size in both directions', () => {
  assert.deepEqual([-2, -1, 1, 2].map((step) => adjustGrindSize('12', step)), ['10', '11', '13', '14']);
  assert.equal(adjustGrindSize(adjustGrindSize('12', 2), 1), '15');
  assert.equal(adjustGrindSize('17', -1), '16');
  assert.equal(adjustGrindSize('0', -1), '-1');
});

test('grind adjustments preserve decimal sizes without floating-point artifacts', () => {
  assert.equal(adjustGrindSize('4.1', -2), '2.1');
  assert.equal(adjustGrindSize(' 12.50 ', 1), '13.5');
  assert.equal(adjustGrindSize('-0.5', 1), '0.5');
});

test('empty and named grind settings cannot be adjusted numerically', () => {
  for (const value of ['', ' ', 'fine', '12 clicks', '1.2.3', 'Infinity', '9'.repeat(400)]) {
    assert.equal(adjustGrindSize(value, 1), null);
  }
});

const shot = (grindSize, shotSeconds, result = null) => ({ grindSize, shotSeconds, result, at: '2020-01-01T10:00:00.000Z' });

test('grind suggestions say how many steps move the latest timed shot to the Good shot time', () => {
  // Newest first: each grind step down adds about 4 seconds.
  const fast = suggestGrindAdjustment([shot(16, 18, 'too-fast'), shot(14, 26, 'good'), shot(15, 22, 'too-fast')]);
  assert.deepEqual([fast.steps, fast.grindSize, fast.targetSeconds, fast.secondsPerStep], [-2, '14', 26, -4]);
  const slow = suggestGrindAdjustment([shot('11', 38, 'too-slow'), shot('13', 30, 'good'), shot(15, 22, 'too-fast')]);
  assert.deepEqual([slow.steps, slow.grindSize], [2, '13']);
  // Grinders where higher numbers are finer get the opposite direction from the same data.
  assert.equal(suggestGrindAdjustment([shot(10, 18), shot(12, 26, 'good')]).steps, 2);
});

test('grind suggestions explain what is missing instead of guessing', () => {
  assert.equal(suggestGrindAdjustment([]).reason, 'no-times');
  assert.equal(suggestGrindAdjustment([shot(14, null, 'good'), shot('fine', 20, 'good')]).reason, 'no-times');
  assert.equal(suggestGrindAdjustment([shot(14, 20, 'too-fast')]).reason, 'no-good-time');
  assert.equal(suggestGrindAdjustment([shot(14, 20, 'too-fast'), shot(14, 28, 'good')]).reason, 'one-size');
  assert.equal(suggestGrindAdjustment([shot(14, 28.4), shot(15, 28, 'good')]).reason, 'on-target');
  assert.equal(suggestGrindAdjustment([shot(14, 20), shot(16, 20), shot(15, 28, 'good')]).reason, 'no-trend');
});

const rate = (grindSize, result, at = '2020-01-01T10:00:00.000Z') => ({ grindSize, result, shotSeconds: null, at });

test('preparing prioritizes the direction shown in the grind recommendation', () => {
  assert.equal(grindRecommendation([rate(12, 'too-fast')]).direction, 'finer');
  assert.equal(grindRecommendation([{ ...rate(12, 'too-slow'), shotScore: 2 }]).direction, 'coarser');
  assert.equal(grindRecommendation([shot(10, 18), shot(12, 26, 'good')]).direction, 'finer');
  assert.equal(grindRecommendation([shot(12, 26), shot(10, 18, 'good')]).direction, 'coarser');
  assert.equal(grindRecommendation([{ ...rate(12, 'good'), shotScore: 0 }]).direction, null);
  assert.equal(grindRecommendation([]).direction, null);
});

test('preparing maps finer to the direction learned from the grinder’s shots', () => {
  assert.equal(finerGrindStep({ recent: [{ ...rate(16, 'too-fast'), shotScore: -3 }], lastGood: rate(13, 'good') }), -1);
  assert.equal(finerGrindStep({ recent: [rate(15, 'too-slow'), rate(12, 'good')] }), 1);
  assert.equal(finerGrindStep({ recent: [rate(12, 'good'), rate(15, 'too-slow')] }), 1);
  assert.equal(finerGrindStep({ recent: [shot(10, 18), shot(12, 26, 'good')] }), 1);
  assert.equal(finerGrindStep({ recent: [rate(12, 'good')] }), null);
});

test('untimed Too fast and Too slow ratings still suggest how far to adjust', () => {
  // Newest first. A Good shot at another size is the target, in whichever direction the grinder numbers run.
  const backToGood = suggestFromResults([rate(16, 'too-fast'), rate(13, 'good')]);
  assert.deepEqual([backToGood.basis, backToGood.steps, backToGood.grindSize], ['good', -3, '13']);
  assert.equal(suggestFromResults([rate('11', 'too-slow')], rate('15', 'good')).steps, 4);
  // Results on both sides of the right grind split the difference.
  const between = suggestFromResults([rate(16, 'too-fast'), rate(12, 'too-slow')]);
  assert.deepEqual([between.basis, between.steps, between.grindSize], ['between', -2, '14']);
  assert.deepEqual(suggestFromResults([rate(12, 'too-slow'), rate(17, 'too-fast')]).steps, 3);
});

test('untimed ratings explain when they cannot give an exact grind', () => {
  assert.equal(suggestFromResults([rate(14, null), rate('fine', 'good')]).reason, 'no-results');
  assert.equal(suggestFromResults([rate(14, 'good'), rate(16, 'too-fast')]).reason, 'good');
  assert.equal(suggestFromResults([rate(14, 'too-fast'), rate(14, 'good'), rate(15, 'too-fast')]).reason, 'no-direction');
  assert.equal(suggestFromResults([rate(14, 'too-fast'), rate(15, 'too-slow')]).reason, 'between');
});

test('shot score maps slider distance from Good to adjustment severity', () => {
  assert.deepEqual([-5, -1, 0, 1, 5].map(shotScoreResult), [
    'too-fast', 'too-fast', 'good', 'too-slow', 'too-slow',
  ]);
  assert.deepEqual([-3, 0, 2].map(shotScoreLabel), ['Too fast (3/5)', 'Good shot', 'Too slow (2/5)']);
});

test('scored suggestions use severity and learn numeric direction from another result', () => {
  const fast = suggestFromScore([
    { ...rate(16, 'too-fast'), shotScore: -3 },
    { ...rate(13, 'good'), shotScore: 0 },
  ]);
  assert.deepEqual([fast.steps, fast.sizeSteps, fast.grindSize], [3, -3, '13']);

  const slow = suggestFromScore([
    { ...rate(13, 'too-slow'), shotScore: 2 },
    { ...rate(16, 'good'), shotScore: 0 },
  ]);
  assert.deepEqual([slow.steps, slow.sizeSteps, slow.grindSize], [2, 2, '15']);

  const unknownDirection = suggestFromScore([{ ...rate(14, 'too-fast'), shotScore: -4 }]);
  assert.deepEqual([unknownDirection.steps, unknownDirection.direction, unknownDirection.grindSize], [4, 'finer', undefined]);
  assert.equal(suggestFromScore([{ ...rate(14, 'good'), shotScore: 0 }]).reason, 'good');
  assert.equal(suggestFromScore([rate(14, 'too-fast')]).reason, 'no-score');
});
