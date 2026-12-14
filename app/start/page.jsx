'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Container, Stack, TextInput } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { apiConfigured, checkPhone } from '../api-client';
import CoffeeOverlay, {
  brewingHoldMs, brewingMessage, coffeeWaveDurationMs, runCoffeeWave, useCoffeeCover,
} from '../coffee-overlay';
import { getStoredCustomer, storeCustomer } from '../phone-cookie';
import { defaultCountryCode, editPhone, formatPhone, pastedPhone } from '../phone-input';

const checkingMessage = 'Checking if you are on the coffee club...';

export default function Page() {
  const router = useRouter();
  const [digits, setDigits] = useState(defaultCountryCode);
  const input = useRef(null);
  const pendingCaret = useRef(null);
  const [error, setError] = useState('');
  // Admins also enter one of the admin passcodes as a promo code; without it their number is rejected.
  const [showPromo, setShowPromo] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  // idle (no overlay) → empty → checking (half) → success (full) or failure (drained).
  const [checkStage, setCheckStage] = useState('idle');
  const submitting = useRef(false);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : coffeeWaveDurationMs;
  // Covered on arrival so a returning customer never sees the form before going to the order page.
  const { stage: coverStage, uncover, leave, carried } = useCoffeeCover(duration);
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
    const passcode = promoCode.trim() || null;
    const result = await runCoffeeWave({
      setStage: setCheckStage,
      duration,
      minHoldMs: 1000,
      task: async () => {
        const customer = await checkPhone(phone, passcode);
        // Only admins need the promo code again, so nobody else keeps it.
        storeCustomer(phone, customer.name, customer.isAdmin ? passcode : null);
        return customer;
      },
    });
    if (result.status === 'fulfilled') {
      router.push(result.value.isAdmin ? '/manage/' : '/');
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
            <h1 className="greeting__text">Welcome 👋</h1>
          </header>
          <TextInput
            ref={input}
            label="Phone number"
            description="11 digits including the country code (+1 is filled in). No plus sign needed."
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
          {showPromo ? (
            <TextInput
              label="Promo code (optional)"
              type="password"
              size="md"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              value={promoCode}
              disabled={loading}
              onChange={(event) => setPromoCode(event.currentTarget.value)}
            />
          ) : (
            <Button
              type="button"
              variant="subtle"
              color="#795332"
              size="compact-sm"
              className="entry-page__promo"
              disabled={loading}
              onClick={() => setShowPromo(true)}
            >
              Promo code (optional)
            </Button>
          )}
          {!apiConfigured && <Alert color="yellow">Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Button type="submit" color="#795332" loading={loading} disabled={!apiConfigured}>Continue</Button>
        </Stack>
      </Container>
      {loading && (
        <CoffeeOverlay
          stage={checkStage}
          duration={duration}
          label={checkStage === 'success' ? 'Welcome! Getting your coffee ready...' : checkStage === 'failure' ? 'Unable to verify your number.' : checkingMessage}
          message={checkStage === 'checking' ? checkingMessage : checkStage === 'success' ? brewingMessage : undefined}
        />
      )}
      {coverStage !== 'hidden' && (
        <CoffeeOverlay
          stage={coverStage}
          duration={duration}
          label=""
          message={coverStage === 'full' ? brewingMessage : null}
        />
      )}
    </main>
  );
}
