'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Container, Stack, TextInput } from '@mantine/core';
import { apiConfigured, checkPhone } from './api-client';
import { getStoredPhone, storePhone } from './phone-cookie';

export default function Page() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (getStoredPhone()) router.replace('/order/');
  }, [router]);

  async function enter(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      await checkPhone(phone);
      storePhone(phone);
      router.push('/order/');
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <main className="entry-page">
      <Container component="form" onSubmit={enter} size="xs" className="entry-page__form">
        <Stack>
          <TextInput
            label="WhatsApp phone number"
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="+12345678900"
            description="Include country and area code, e.g. +12345678900."
            required
            pattern="\+[0-9]{11}"
            value={phone}
            onChange={(event) => setPhone(event.currentTarget.value)}
          />
          {!apiConfigured && <Alert color="yellow">Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Button type="submit" color="#795332" loading={loading} disabled={!apiConfigured}>Continue</Button>
        </Stack>
      </Container>
    </main>
  );
}
