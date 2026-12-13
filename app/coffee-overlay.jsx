import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { VisuallyHidden } from '@mantine/core';

// Pages start covered in coffee and drain once ready. Set before a client-side redirect so the next
// page keeps the brewing message up briefly instead of uncovering right away. Lost on full page loads.
let carryOver = false;

export const brewingMessage = 'Something is brewing';
// Shared by full-screen rises and drains, including the timers that wait for them.
export const coffeeWaveDurationMs = 1000;
// How long the full coffee stays up before draining, so the brewing message can be read.
export const brewingHoldMs = 400;
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// Two frames ensure the empty state is painted before the fill transition starts.
export const nextPaint = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

// Overlay messages use Sacramento, which swaps in once downloaded. Waves wait for it (up to a limit, so a slow
// or failed download never blocks them) so the message doesn't change font mid-animation.
const fontWaitLimitMs = 2000;
let fontLoad;
export function coffeeFontReady() {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  fontLoad ??= document.fonts.load('1em Sacramento').catch(() => {});
  return Promise.race([fontLoad, wait(fontWaitLimitMs)]);
}
if (typeof document !== 'undefined') coffeeFontReady();

export function carryCoffeeOver() {
  carryOver = true;
}

// For pages that always start covered: drops a carried-over flag so a later page doesn't reuse it.
export function clearCoffeeCarryOver() {
  carryOver = false;
}

export function carriedCoffeeOver() {
  return carryOver;
}

// Page cover that starts full (so it's in the prerendered HTML and nothing flashes before a redirect).
// uncover(holdMs) drains it once holdMs has passed since arrival; leave(path) refills it, then redirects so
// the next page keeps the brewing message up. carried() says whether another page sent the visitor here;
// it's read on arrival, so call it from effects declared after this hook.
export function useCoffeeCover(duration) {
  const router = useRouter();
  const [stage, setStageState] = useState('full');
  const stageRef = useRef('full');
  const mountedAt = useRef(0);
  const carriedRef = useRef(false);
  const timers = useRef([]);
  const uncovering = useRef(false);
  const leaving = useRef(false);
  const setStage = useCallback((next) => { stageRef.current = next; setStageState(next); }, []);

  useEffect(() => {
    mountedAt.current = Date.now();
    carriedRef.current = carriedRef.current || carriedCoffeeOver();
    clearCoffeeCarryOver();
    uncovering.current = false;
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const uncover = useCallback((holdMs = brewingHoldMs) => {
    if (uncovering.current || leaving.current) return;
    uncovering.current = true;
    const remaining = Math.max(0, holdMs - (Date.now() - mountedAt.current));
    timers.current.push(setTimeout(() => {
      if (leaving.current) return;
      setStage('drain');
      timers.current.push(setTimeout(() => { if (!leaving.current) setStage('hidden'); }, duration));
    }, remaining));
  }, [duration, setStage]);

  const leave = useCallback(async (path) => {
    if (leaving.current) return;
    leaving.current = true;
    if (stageRef.current === 'hidden') {
      setStage('empty');
      await nextPaint();
    }
    if (stageRef.current !== 'full') {
      await coffeeFontReady();
      setStage('full');
      await nextPaint();
      await wait(duration);
    }
    carryCoffeeOver();
    router.replace(path);
  }, [duration, router, setStage]);

  const carried = useCallback(() => carriedRef.current, []);

  return { stage, uncover, leave, carried };
}

// Runs a wave around task(): half full while it runs (at least duration + minHoldMs), then fills on success or
// drains on failure. setStage receives empty → checking → success or failure. Resolves to the settled result.
export async function runCoffeeWave({ setStage, duration, task, minHoldMs = 0 }) {
  setStage('empty');
  const outcome = Promise.allSettled([task()]);
  await Promise.all([coffeeFontReady(), nextPaint()]);
  setStage('checking');
  const [[result]] = await Promise.all([outcome, wait(duration + minHoldMs)]);
  setStage(result.status === 'fulfilled' ? 'success' : 'failure');
  await nextPaint();
  await wait(duration);
  return result;
}

// Full-screen latte wave. Stages: checking (half), success/full (full), failure/drain (empty).
export default function CoffeeOverlay({ stage, duration, label, message }) {
  // Page covers are prerendered full, so their message stays hidden until the font is ready.
  const [fontReady, setFontReady] = useState(false);
  useEffect(() => {
    let active = true;
    coffeeFontReady().then(() => { if (active) setFontReady(true); });
    return () => { active = false; };
  }, []);

  return (
    <div
      className="phone-check-overlay"
      data-stage={stage}
      style={{ '--phone-check-duration': `${duration}ms` }}
      role="status"
      aria-live="polite"
    >
      <div className="phone-check-overlay__fill">
        <svg viewBox="0 0 120 24" preserveAspectRatio="none" focusable="false" aria-hidden="true">
          <path className="phone-check-overlay__coffee" d="M0 4q7.5-3 15 0t15 0t15 0t15 0t15 0t15 0t15 0t15 0V24H0Z" />
          <path className="phone-check-overlay__foam" d="M0 4q7.5-3 15 0t15 0t15 0t15 0t15 0t15 0t15 0t15 0V11q-7.5 2-15 0t-15 0t-15 0t-15 0t-15 0t-15 0t-15 0t-15 0Z" />
        </svg>
        {message && <p className="phone-check-overlay__message" data-font-ready={fontReady}>{message}</p>}
      </div>
      {!message && <VisuallyHidden>{label}</VisuallyHidden>}
    </div>
  );
}
