'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Container, Group, MultiSelect, PasswordInput, Stack, Tabs, Text, Title } from '@mantine/core';
import { apiConfigured, fetchAdminOrders, updateAdminOrderStatus } from '../api-client';
import MenuManager from './menu-manager';

const coffeeBrown = '#795332';
const passcodeKey = 'kopi-admin-passcode';
const statuses = [
  { value: 'received', label: 'Received', color: 'gray' },
  { value: 'preparing', label: 'Preparing', color: 'orange' },
  { value: 'ready', label: 'Ready', color: 'green' },
  { value: 'picked-up', label: 'Picked up', color: 'blue' },
  { value: 'cancelled', label: 'Cancelled', color: 'red' },
];
const flow = ['received', 'preparing', 'ready', 'picked-up'];
const labelOf = (value) => statuses.find((option) => option.value === value)?.label ?? value;

// Buttons for moving an order one step back or forward, or cancelling it.
function actionsFor(status) {
  if (status === 'cancelled') return [{ status: 'received', label: 'Reopen', variant: 'default' }];
  const index = flow.indexOf(status);
  const actions = [];
  if (index > 0) actions.push({ status: flow[index - 1], label: `← ${labelOf(flow[index - 1])}`, variant: 'default' });
  if (index >= 0 && index < flow.length - 1) {
    actions.push({ status: flow[index + 1], label: `${labelOf(flow[index + 1])} →`, variant: 'filled', color: coffeeBrown });
  }
  actions.push({ status: 'cancelled', label: 'Cancel', variant: 'light', color: 'red' });
  return actions;
}

const coffees = { latte: 'Latte', cortado: 'Cortado' };
const caffeineLevels = ['Decaf', '50% caffeine', '100% caffeine'];
const flavors = {
  'brown-sugar': 'Brown sugar',
  'cinnamon-coffee-cake': 'Cinnamon coffee cake',
  gingerbread: 'Gingerbread',
};

function formatDuration(ms) {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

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
  const [tab, setTab] = useState('orders');
  // Show newly placed orders by default; an empty filter shows every status.
  const [statusFilter, setStatusFilter] = useState(['received']);
  const visibleOrders = orders && (statusFilter.length
    ? orders.filter((order) => statusFilter.includes(order.status))
    : orders);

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
          <Title order={1}>Manage</Title>
          {passcode && (
            <Group gap="xs">
              {tab === 'orders' && (
                <Button variant="light" color={coffeeBrown} loading={loading} onClick={() => load(passcode)}>Refresh</Button>
              )}
              <Button variant="subtle" color="gray" onClick={() => signOut()}>Sign out</Button>
            </Group>
          )}
        </Group>
        {!apiConfigured && <Alert color="yellow">The API is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {passcode && (
          <Tabs value={tab} onChange={setTab} color={coffeeBrown}>
            <Tabs.List>
              <Tabs.Tab value="orders">Orders</Tabs.Tab>
              <Tabs.Tab value="menu">Menu &amp; customers</Tabs.Tab>
            </Tabs.List>
          </Tabs>
        )}
        {passcode && tab === 'menu' ? <MenuManager passcode={passcode} onUnauthorized={signOut} /> : !passcode ? (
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
            <>
              <MultiSelect
                label="Filter by status"
                placeholder={statusFilter.length ? undefined : 'All statuses'}
                data={statuses.map(({ value, label }) => ({
                  value,
                  label: `${label} (${orders.filter((order) => order.status === value).length})`,
                }))}
                value={statusFilter}
                onChange={setStatusFilter}
                clearable
              />
              {visibleOrders.length === 0 && <Text c="dimmed">No orders match this filter.</Text>}
              <Stack gap="sm">
                {visibleOrders.map((order) => {
                  const status = statuses.find((option) => option.value === order.status);
                  return (
                    <Card key={order.id} withBorder padding="md">
                      <Stack gap="sm">
                        <Group justify="space-between" align="flex-start" wrap="nowrap">
                          <Stack gap={2}>
                            <Group gap="xs">
                              <Text fw={600}>{order.name}</Text>
                              <Badge color={status?.color ?? 'gray'} variant="light">{status?.label ?? order.status}</Badge>
                            </Group>
                            <Text size="sm">{describe(order)}</Text>
                            {order.bean && (
                              <Text size="sm">
                                {order.bean.name}
                                {order.bean.grindSize != null && <> · Grind <b>{order.bean.grindSize}</b></>}
                              </Text>
                            )}
                            {order.caffeine === 1 && order.bean?.decafBeanName && (
                              <Text size="sm">Mixed with {order.bean.decafBeanName}</Text>
                            )}
                            {order.prepMs != null && (
                              <Text size="sm" c="dimmed">Prepared in {formatDuration(order.prepMs)}</Text>
                            )}
                            <Text size="xs" c="dimmed">{order.phone} · #{order.id.slice(0, 8)}</Text>
                          </Stack>
                          <Stack component="time" dateTime={order.createdAt} gap={0} align="flex-end">
                            <Text fz="xl" fw={700} lh={1.2} c={coffeeBrown}>
                              {new Date(order.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                            </Text>
                            <Text size="sm" fw={500}>
                              {new Date(order.createdAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                            </Text>
                          </Stack>
                        </Group>
                        <Group gap="xs" aria-label={`Change status for ${order.name}'s order`} role="group">
                          {actionsFor(order.status).map((action) => (
                            <Button
                              key={action.status}
                              size="xs"
                              variant={action.variant}
                              color={action.color}
                              disabled={saving[order.id]}
                              onClick={() => changeStatus(order.id, action.status)}
                            >
                              {action.label}
                            </Button>
                          ))}
                        </Group>
                      </Stack>
                    </Card>
                  );
                })}
              </Stack>
            </>
          )
        )}
      </Stack>
    </Container>
  );
}
