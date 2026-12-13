'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Container, Stack, TextInput } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { apiConfigured, checkPhone } from '../api-client';
import CoffeeOverlay, {
  brewingHoldMs, brewingMessage, runCoffeeWave, useCoffeeCover,
} from '../coffee-overlay';
import { getStoredCustomer, storeCustomer } from '../phone-cookie';
import { editPhone, formatPhone, pastedPhone } from '../phone-input';

const fillDurationMs = 400;
const carryOverDrainMs = 400;
export default function Page() {
  const router = useRouter();
  const [digits, setDigits] = useState('');
  const input = useRef(null);
  const pendingCaret = useRef(null);
  const [error, setError] = useState('');
  // idle (no overlay) → empty → checking (half) → success (full) or failure (drained).
  const [checkStage, setCheckStage] = useState('idle');
  const submitting = useRef(false);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : fillDurationMs;
  const carryOverDuration = reduceMotion ? 0 : carryOverDrainMs;
  // Covered on arrival so a returning customer never sees the form before going to the order page.
  const { stage: coverStage, uncover, leave, carried } = useCoffeeCover(carryOverDuration);
  const loading = checkStage !== 'idle';
  const phone = `+${digits}`;

  useEffect(() => {
    if (getStoredCustomer()) leave('/');
    // Hold the brewing message when another page sent the visitor here; otherwise uncover right away.
    else uncover(carried() ? brewingHoldMs : 0);
  }, [leave, uncover, carried]);

  // Reformatting moves the caret to the end, so put it back next to the digit being edited.
  useLayoutEffect(() => {
    if (pendingCaret.current === null || document.activeElement !== input.current) return;
    input.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [digits]);

  function changePhone(event) {
    const { value, selectionStart } = event.currentTarget;
    const result = editPhone(digits, value, selectionStart ?? value.length, event.nativeEvent.inputType);
    if (result.error) {
      setError(result.error);
      return;
    }
    pendingCaret.current = result.caret;
    setDigits(result.digits);
    setError('');
  }

  function pastePhone(event) {
    const pasted = pastedPhone(event.clipboardData.getData('text'));
    if (!pasted) return;
    event.preventDefault();
    pendingCaret.current = formatPhone(pasted).length;
    setDigits(pasted);
    setError('');
  }

  async function enter(event) {
    event.preventDefault();
    if (submitting.current) return;
    if (digits.length !== 11) {
      setError('Enter all 11 digits of your phone number.');
      return;
    }
    submitting.current = true;
    setError('');
    const result = await runCoffeeWave({
      setStage: setCheckStage,
      duration,
      task: () => checkPhone(phone).then(({ name }) => storeCustomer(phone, name)),
    });
    if (result.status === 'fulfilled') {
      router.push('/');
      return;
    }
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
          <TextInput
            ref={input}
            label="Phone number"
            description="11 digits including the country code. No plus sign needed."
            placeholder="1 (234) 567-8901"
            leftSection="+"
            leftSectionWidth={26}
            leftSectionProps={{ 'aria-hidden': true }}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            size="md"
            value={formatPhone(digits)}
            disabled={loading}
            onChange={changePhone}
            onPaste={pastePhone}
          />
          <input type="hidden" name="phone" value={phone} />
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
          message={checkStage === 'checking' || checkStage === 'success' ? brewingMessage : undefined}
        />
      )}
      {coverStage !== 'hidden' && (
        <CoffeeOverlay
          stage={coverStage}
          duration={carryOverDuration}
          label=""
          message={coverStage === 'full' ? brewingMessage : null}
        />
      )}
    </main>
  );
}
