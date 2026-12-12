'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Container, Stack } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { checkPhone, fetchActiveOrders } from './api-client';
import CoffeeOverlay, {
  brewingHoldMs, brewingMessage, carryCoffeeOver, clearCoffeeCarryOver,
} from './coffee-overlay';
import DevPhoneReset from './dev-phone-reset';
import OrderApp from './order-app';
import { clearStoredPhone, getStoredCustomer, storeCustomer } from './phone-cookie';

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
    // This page always starts covered, so a carried-over flag isn't needed here.
    clearCoffeeCarryOver();
    const stored = getStoredCustomer();
    if (!stored) {
      carryCoffeeOver();
      router.replace('/start/');
      return;
    }
    const controller = new AbortController();
    setError('');
    checkPhone(stored.phone, controller.signal).then(async ({ name = null }) => {
      if (controller.signal.aborted) return;
      const current = name === stored.name ? stored : storeCustomer(stored.phone, name);
      // Customers with an order in progress go straight to the queue. If the check fails, show the
      // form anyway: the API still rejects a second order.
      const orders = await fetchActiveOrders(current.phone, controller.signal).catch(() => []);
      if (controller.signal.aborted) return;
      if (orders.some((order) => order.mine)) {
        carryCoffeeOver();
        router.replace('/orders/');
        return;
      }
      setCustomer(current);
    }).catch((err) => {
      if (controller.signal.aborted) return;
      if (err.status === 400 || err.status === 403) {
        clearStoredPhone();
        carryCoffeeOver();
        router.replace('/start/');
      } else {
        setError(err.message);
      }
    });
    return () => controller.abort();
  }, [router, attempt]);

  return (
    <>
      <DevPhoneReset />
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
