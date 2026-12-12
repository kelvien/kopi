'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ActionIcon, Alert, Button, Container, Stack } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { checkPhone } from '../api-client';
import CoffeeOverlay, { brewingHoldMs, brewingMessage, carryCoffeeOver } from '../coffee-overlay';
import OrderApp from '../order-app';
import { clearStoredPhone, getStoredCustomer, storeCustomer } from '../phone-cookie';

const drainDurationMs = 700;

export default function OrderPage() {
  const router = useRouter();
  const [customer, setCustomer] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // full while loading, then held for brewingHoldMs so the message can be read → drain → hidden.
  const [overlayStage, setOverlayStage] = useState('full');
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : drainDurationMs;
  const ready = Boolean(customer || error);

  useEffect(() => {
    if (!ready) return undefined;
    let drainTimer;
    const holdTimer = setTimeout(() => {
      setOverlayStage('drain');
      drainTimer = setTimeout(() => setOverlayStage('hidden'), duration);
    }, brewingHoldMs);
    return () => {
      clearTimeout(holdTimer);
      clearTimeout(drainTimer);
    };
  }, [ready, duration]);

  useEffect(() => {
    const stored = getStoredCustomer();
    if (!stored) {
      carryCoffeeOver();
      router.replace('/');
      return;
    }
    const controller = new AbortController();
    setError('');
    checkPhone(stored.phone, controller.signal).then(({ name = null }) => {
      if (controller.signal.aborted) return;
      setCustomer(name === stored.name ? stored : storeCustomer(stored.phone, name));
    }).catch((err) => {
      if (controller.signal.aborted) return;
      if (err.status === 400 || err.status === 403) {
        clearStoredPhone();
        carryCoffeeOver();
        router.replace('/');
      } else {
        setError(err.message);
      }
    });
    return () => controller.abort();
  }, [router, attempt]);

  return (
    <>
      {process.env.NODE_ENV === 'development' && (
        <ActionIcon
          type="button"
          className="dev-phone-reset"
          variant="default"
          size={44}
          aria-label="Clear phone cookie (dev)"
          title="Clear phone cookie (dev)"
          onClick={() => {
            clearStoredPhone();
            router.replace('/');
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15.5 4.5a3 3 0 0 0 4 4 8 8 0 1 1-4-4Z" />
            <path d="M9 10h.01M7 14h.01M12 16h.01M15 12h.01" />
          </svg>
        </ActionIcon>
      )}
      {customer ? <OrderApp phone={customer.phone} name={customer.name} /> : (
        <main className="entry-page">
          <Container size="xs" className="entry-page__form">
            {error ? (
              <Stack>
                <Alert color="red" role="alert">{error}</Alert>
                <Button onClick={() => setAttempt((value) => value + 1)}>Retry</Button>
              </Stack>
            ) : 'Checking phone number...'}
          </Container>
        </main>
      )}
      {overlayStage !== 'hidden' && (
        <CoffeeOverlay
          stage={overlayStage}
          duration={duration}
          label={overlayStage === 'full' ? 'Loading your order page...' : ''}
          message={overlayStage === 'full' ? brewingMessage : null}
        />
      )}
    </>
  );
}
