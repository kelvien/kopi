'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Container, Group, NativeSelect, PasswordInput, Stack, Text, Title } from '@mantine/core';
import { apiConfigured, fetchAdminOrders, updateAdminOrderStatus } from '../api-client';

const coffeeBrown = '#795332';
const passcodeKey = 'kopi-admin-passcode';
const statuses = [
  { value: 'received', label: 'Received', color: 'gray' },
  { value: 'preparing', label: 'Preparing', color: 'orange' },
  { value: 'ready', label: 'Ready', color: 'green' },
  { value: 'picked-up', label: 'Picked up', color: 'blue' },
  { value: 'cancelled', label: 'Cancelled', color: 'red' },
];
const coffees = { latte: 'Latte', cortado: 'Cortado' };
const caffeineLevels = ['Decaf', '50% caffeine', '100% caffeine'];
const flavors = {
  'brown-sugar': 'Brown sugar',
  'cinnamon-coffee-cake': 'Cinnamon coffee cake',
  gingerbread: 'Gingerbread',
};

function describe(order) {
  const parts = [coffees[order.coffee] ?? order.coffee, caffeineLevels[order.caffeine]];
  if (order.creamer) parts.push(`${flavors[order.creamer.flavor] ?? order.creamer.flavor} ${order.creamer.amount}%`);
  return parts.join(' · ');
}

export default function AdminApp() {
  const [passcode, setPasscode] = useState('');
  const [draft, setDraft] = useState('');
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState({});

  // Keep the passcode only for this browser tab session.
  useEffect(() => {
    setPasscode(sessionStorage.getItem(passcodeKey) ?? '');
  }, []);

  const signOut = useCallback((message = '') => {
    sessionStorage.removeItem(passcodeKey);
    setPasscode('');
    setOrders(null);
    setError(message);
  }, []);

  const load = useCallback(async (code, signal) => {
    setLoading(true);
    setError('');
    try {
      setOrders(await fetchAdminOrders(code, signal));
    } catch (loadError) {
      if (loadError.name === 'AbortError') return;
      if (loadError.status === 401) signOut(loadError.message);
      else setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [signOut]);

  useEffect(() => {
    if (!passcode || !apiConfigured) return;
    const controller = new AbortController();
    load(passcode, controller.signal);
    return () => controller.abort();
  }, [passcode, load]);

  function signIn(event) {
    event.preventDefault();
    const code = draft.trim();
    if (!code) return;
    sessionStorage.setItem(passcodeKey, code);
    setDraft('');
    setError('');
    setPasscode(code);
  }

  async function changeStatus(id, status) {
    setSaving((current) => ({ ...current, [id]: true }));
    setError('');
    try {
      const updated = await updateAdminOrderStatus(passcode, id, status);
      setOrders((current) => current.map((order) => (order.id === id ? updated : order)));
    } catch (saveError) {
      if (saveError.status === 401) signOut(saveError.message);
      else setError(saveError.message);
    } finally {
      setSaving((current) => ({ ...current, [id]: false }));
    }
  }

  return (
    <Container size="sm" py="xl">
      <Stack gap="lg">
        <Group justify="space-between">
          <Title order={1}>Orders</Title>
          {passcode && (
            <Group gap="xs">
              <Button variant="light" color={coffeeBrown} loading={loading} onClick={() => load(passcode)}>Refresh</Button>
              <Button variant="subtle" color="gray" onClick={() => signOut()}>Sign out</Button>
            </Group>
          )}
        </Group>
        {!apiConfigured && <Alert color="yellow">The API is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {!passcode ? (
          <form onSubmit={signIn}>
            <Stack gap="sm">
              <PasswordInput
                label="Admin passcode"
                name="passcode"
                autoComplete="current-password"
                required
                value={draft}
                onChange={(event) => setDraft(event.currentTarget.value)}
              />
              <Button type="submit" color={coffeeBrown}>Sign in</Button>
            </Stack>
          </form>
        ) : orders && (
          orders.length === 0 ? <Text c="dimmed">No orders in the last 30 days.</Text> : (
            <Stack gap="sm">
              {orders.map((order) => {
                const status = statuses.find((option) => option.value === order.status);
                return (
                  <Card key={order.id} withBorder padding="md">
                    <Group justify="space-between" align="flex-start" wrap="nowrap">
                      <Stack gap={2}>
                        <Group gap="xs">
                          <Text fw={600}>{order.name}</Text>
                          <Badge color={status?.color ?? 'gray'} variant="light">{status?.label ?? order.status}</Badge>
                        </Group>
                        <Text size="sm">{describe(order)}</Text>
                        <Text size="xs" c="dimmed">
                          {order.phone} · {new Date(order.createdAt).toLocaleString()} · #{order.id.slice(0, 8)}
                        </Text>
                      </Stack>
                      <NativeSelect
                        aria-label={`Status for ${order.name}'s order`}
                        data={statuses.map(({ value, label }) => ({ value, label }))}
                        value={order.status}
                        disabled={saving[order.id]}
                        onChange={(event) => changeStatus(order.id, event.currentTarget.value)}
                      />
                    </Group>
                  </Card>
                );
              })}
            </Stack>
          )
        )}
      </Stack>
    </Container>
  );
}
