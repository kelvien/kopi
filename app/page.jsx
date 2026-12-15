'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Alert, Button, Container, Stack } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { checkPhone, fetchActiveOrders } from './api-client';
import CoffeeOverlay, { brewingMessage, coffeeWaveDurationMs, useCoffeeCover } from './coffee-overlay';
import DevPhoneReset from './dev-phone-reset';
import OrderApp from './order-app';
import { clearStoredPhone, getStoredCustomer, storeCustomer } from './phone-cookie';

export default function OrderPage() {
  const [customer, setCustomer] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : coffeeWaveDurationMs;
  // Covered while loading, then the brewing message stays up briefly before draining.
  const { stage: overlayStage, uncover, leave } = useCoffeeCover(duration);
  const ready = Boolean(customer || error);

  useEffect(() => {
    if (ready) uncover();
  }, [ready, uncover]);

  useEffect(() => {
    const stored = getStoredCustomer();
    if (!stored) {
      leave('/start/');
      return;
    }
    const controller = new AbortController();
    setError('');
    checkPhone(stored.phone, stored.passcode, controller.signal).then(async ({ name = null, isAdmin = false }) => {
      if (controller.signal.aborted) return;
      const current = name === stored.name ? stored : storeCustomer(stored.phone, name, stored.passcode);
      // Customers with an active order or uncompleted pickup receipt go straight to /orders/.
      // If the check fails, show the form anyway: the API still rejects a second order.
      const { customerOrder } = await fetchActiveOrders(current.phone, current.passcode, controller.signal)
        .catch(() => ({ customerOrder: null }));
      if (controller.signal.aborted) return;
      if (customerOrder) {
        leave('/orders/');
        return;
      }
      setCustomer({ ...current, isAdmin });
    }).catch((err) => {
      if (controller.signal.aborted) return;
      if (err.status === 400 || err.status === 403) {
        clearStoredPhone();
        leave('/start/');
      } else {
        setError(err.message);
      }
    });
    return () => controller.abort();
  }, [leave, attempt]);

  return (
    <div className="order-page">
      <div className="order-wordmark">
        <Image src="/favicon.png" alt="" width={40} height={40} loading="eager" unoptimized />
        <span>KOPI</span>
      </div>
      <DevPhoneReset isAdmin={customer?.isAdmin} />
      {customer ? <OrderApp phone={customer.phone} passcode={customer.passcode} name={customer.name} /> : (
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
    </div>
  );
}
