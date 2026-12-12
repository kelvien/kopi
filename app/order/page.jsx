'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Container, Stack } from '@mantine/core';
import { checkPhone } from '../api-client';
import OrderApp from '../order-app';
import { clearStoredPhone, getStoredPhone } from '../phone-cookie';

export default function OrderPage() {
  const router = useRouter();
  const [phone, setPhone] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const storedPhone = getStoredPhone();
    if (!storedPhone) {
      router.replace('/');
      return;
    }
    const controller = new AbortController();
    setError('');
    checkPhone(storedPhone, controller.signal).then(() => setPhone(storedPhone), (err) => {
      if (controller.signal.aborted) return;
      if (err.status === 400 || err.status === 403) {
        clearStoredPhone();
        router.replace('/');
      } else {
        setError(err.message);
      }
    });
    return () => controller.abort();
  }, [router, attempt]);

  if (phone) return <OrderApp phone={phone} />;
  return (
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
  );
}
