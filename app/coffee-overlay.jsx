import { VisuallyHidden } from '@mantine/core';

// Pages start covered in coffee and drain once ready. Set before a client-side redirect so the next
// page keeps the brewing message up briefly instead of uncovering right away. Lost on full page loads.
let carryOver = false;

export const brewingMessage = 'Something is brewing';
// How long the full coffee stays up before draining, so the brewing message can be read.
export const brewingHoldMs = 1000;
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// Two frames ensure the empty state is painted before the fill transition starts.
export const nextPaint = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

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

// Full-screen coffee wave. Stages: checking (half), success/full (full), failure/drain (empty).
export default function CoffeeOverlay({ stage, duration, label, message }) {
  return (
    <div
      className="phone-check-overlay"
      data-stage={stage}
      style={{ '--phone-check-duration': `${duration}ms` }}
      role="status"
      aria-live="polite"
    >
      <div className="phone-check-overlay__fill" aria-hidden="true">
        <svg viewBox="0 0 120 40" preserveAspectRatio="none" focusable="false">
          <path d="M0 1q7.5-1 15 0t15 0t15 0t15 0t15 0t15 0t15 0t15 0V40H0Z" />
        </svg>
      </div>
      {message ? <p className="phone-check-overlay__message">{message}</p> : <VisuallyHidden>{label}</VisuallyHidden>}
    </div>
  );
}
