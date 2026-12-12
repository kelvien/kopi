import { useEffect, useState } from 'react';
import { VisuallyHidden } from '@mantine/core';

// Set before a client-side redirect so the next page starts covered in coffee and drains,
// instead of cutting from a full overlay to a blank page. Lost on full page loads.
let carryOver = false;

export const brewingMessage = 'Something is brewing';
// How long the full coffee stays up before draining, so the brewing message can be read.
export const brewingHoldMs = 1000;

export function carryCoffeeOver() {
  carryOver = true;
}

// Returns the overlay stage for a page that may receive carried-over coffee: full → drain → hidden.
export function useCoffeeCarryOver(duration) {
  const [stage, setStage] = useState(() => (carryOver ? 'full' : 'hidden'));
  useEffect(() => {
    if (stage !== 'full') return undefined;
    carryOver = false;
    let drainTimer;
    const holdTimer = setTimeout(() => {
      setStage('drain');
      drainTimer = setTimeout(() => setStage('hidden'), duration);
    }, brewingHoldMs);
    return () => {
      clearTimeout(holdTimer);
      clearTimeout(drainTimer);
    };
    // Runs once on mount; later stages must not restart the drain.
  }, []);
  return stage;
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
