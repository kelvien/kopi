'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Alert, Button, Container, Stack } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { apiConfigured, checkPhone, fetchActiveOrders, fetchShopStatus } from './api-client';
import CoffeeOverlay, { brewingMessage, coffeeWaveDurationMs, useCoffeeCover } from './coffee-overlay';
import DevPhoneReset from './dev-phone-reset';
import OrderApp from './order-app';
import { clearStoredPhone, getStoredCustomer, storeCustomer } from './phone-cookie';
import PullToRefresh from './pull-to-refresh';

export default function OrderPage() {
  const pageRef = useRef(null);
  const [customer, setCustomer] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [shop, setShop] = useState(null);
  const [shopAttempt, setShopAttempt] = useState(0);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : coffeeWaveDurationMs;
  // Covered while loading, then the brewing message stays up briefly before draining.
  const { stage: overlayStage, uncover, leave } = useCoffeeCover(duration);
  const ready = Boolean(error || (customer && (!apiConfigured || shop)));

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

  useEffect(() => {
    if (!customer || !apiConfigured) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetchShopStatus(signal).then((status) => {
      if (!signal.aborted) setShop({ status, attempt: shopAttempt });
    }).catch((err) => {
      if (!signal.aborted) setShop({ error: err.message, attempt: shopAttempt });
    });
    return () => controller.abort();
  }, [customer, shopAttempt]);

  return (
    <div className="order-page" ref={pageRef}>
      <PullToRefresh pageRef={pageRef} />
      <div className="order-wordmark">
        <Image src="/favicon.png" alt="" width={40} height={40} loading="eager" unoptimized />
        <span>KOPI</span>
      </div>
      <DevPhoneReset isAdmin={customer?.isAdmin} />
      {customer ? (
        <OrderApp
          phone={customer.phone}
          passcode={customer.passcode}
          name={customer.name}
          shop={shop}
          refreshingShop={shop?.attempt !== shopAttempt}
          refreshShopStatus={() => setShopAttempt((value) => value + 1)}
        />
      ) : (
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
