'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Container, Stack } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { apiConfigured, checkPhone } from './api-client';
import CoffeeOverlay, { brewingMessage, useCoffeeCarryOver } from './coffee-overlay';
import { getStoredCustomer, storeCustomer } from './phone-cookie';
import { updatePhoneDigits } from './phone-digits';

const fillDurationMs = 700;
const carryOverDrainMs = 1100;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// Two frames ensure the empty state is painted before the fill transition starts.
const nextPaint = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

export default function Page() {
  const router = useRouter();
  const [digits, setDigits] = useState(() => Array(11).fill(''));
  const inputs = useRef([]);
  const [error, setError] = useState('');
  // idle (no overlay) → empty → checking (half) → success (full) or failure (drained).
  const [checkStage, setCheckStage] = useState('idle');
  const submitting = useRef(false);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : fillDurationMs;
  const carryOverDuration = reduceMotion ? 0 : carryOverDrainMs;
  const carryOverStage = useCoffeeCarryOver(carryOverDuration);
  const loading = checkStage !== 'idle';
  const phone = `+${digits.join('')}`;

  useEffect(() => {
    if (getStoredCustomer()) router.replace('/order/');
  }, [router]);

  function updateDigits(index, text) {
    const result = updatePhoneDigits(digits, index, text);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDigits(result.digits);
    setError('');
    if (result.focusIndex !== null) inputs.current[result.focusIndex]?.focus();
  }

  function handleKeyDown(event, index) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      inputs.current[Math.max(0, Math.min(10, index + direction))]?.focus();
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      const target = digits[index] || index === 0 ? index : index - 1;
      setDigits((current) => current.map((digit, i) => (i === target ? '' : digit)));
      inputs.current[Math.max(0, target - (target === index ? 1 : 0))]?.focus();
      setError('');
    }
  }

  async function enter(event) {
    event.preventDefault();
    if (submitting.current) return;
    if (digits.some((digit) => !digit)) {
      setError('Enter all 11 digits of your phone number.');
      return;
    }
    submitting.current = true;
    setError('');
    setCheckStage('empty');
    await nextPaint();
    setCheckStage('checking');
    const [result] = await Promise.allSettled([
      checkPhone(phone).then(({ name }) => storeCustomer(phone, name)),
      wait(duration),
    ]);
    if (result.status === 'fulfilled') {
      setCheckStage('success');
      await wait(duration);
      router.push('/order/');
      return;
    }
    setCheckStage('failure');
    await wait(duration);
    setError(result.reason.message);
    setCheckStage('idle');
    submitting.current = false;
  }

  return (
    <main className="entry-page">
      <Container component="form" onSubmit={enter} size="xs" className="entry-page__form" aria-busy={loading}>
        <Stack>
          <header className="greeting">
            <h1 className="greeting__text">Welcome</h1>
          </header>
          <fieldset className="phone-input">
            <legend>WhatsApp phone number</legend>
            <p id="phone-description">Enter 11 digits including the country code, e.g. +12345678901.</p>
            <div className="phone-input__row">
              <span aria-hidden="true">+</span>
              <div className="phone-input__digits">
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(element) => { inputs.current[index] = element; }}
                    type="tel"
                    inputMode="numeric"
                    autoComplete={index === 0 ? 'tel' : 'off'}
                    aria-label={`Phone number digit ${index + 1} of 11`}
                    aria-describedby="phone-description"
                    value={digit}
                    disabled={loading}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => updateDigits(index, event.currentTarget.value)}
                    onKeyDown={(event) => handleKeyDown(event, index)}
                    onPaste={(event) => {
                      event.preventDefault();
                      updateDigits(index, event.clipboardData.getData('text'));
                    }}
                  />
                ))}
              </div>
            </div>
            <input type="hidden" name="phone" value={phone} />
          </fieldset>
          {!apiConfigured && <Alert color="yellow">Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Button type="submit" color="#795332" loading={loading} disabled={!apiConfigured}>Continue</Button>
        </Stack>
      </Container>
      {loading && (
        <CoffeeOverlay
          stage={checkStage}
          duration={duration}
          label={checkStage === 'success' ? 'Welcome! Getting your coffee ready...' : checkStage === 'failure' ? 'Unable to verify your number.' : 'Checking your phone number...'}
        />
      )}
      {carryOverStage !== 'hidden' && (
        <CoffeeOverlay
          stage={carryOverStage}
          duration={carryOverDuration}
          label=""
          message={carryOverStage === 'full' ? brewingMessage : null}
        />
      )}
    </main>
  );
}
