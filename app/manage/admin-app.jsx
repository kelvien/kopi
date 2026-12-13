'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert, Badge, Button, Card, Container, Group, Stack, Tabs, Text, Textarea, TextInput, Title,
} from '@mantine/core';
import {
  apiConfigured, checkPhone, completeAdminOrder, fetchAdminOrders, photoUrl, updateAdminHalfCaffGrind, updateAdminOrderGrind,
  updateAdminOrderNote, updateAdminOrderStatus, uploadAdminOrderPhoto,
} from '../api-client';
import CancelOrderDialog from '../cancel-order-dialog';
import MenuManager from './menu-manager';
import ReadyPhotoDialog from './ready-photo';
import DevPhoneReset from '../dev-phone-reset';
import { clearStoredPhone, getStoredCustomer } from '../phone-cookie';

const coffeeBrown = '#795332';
const statuses = [
  { value: 'received', label: 'Received', color: 'gray' },
  { value: 'preparing', label: 'Preparing', color: 'orange' },
  { value: 'ready', label: 'Ready', color: 'green' },
  { value: 'picked-up', label: 'Picked up', color: 'blue' },
  { value: 'cancelled', label: 'Cancelled', color: 'red' },
];
const flow = ['received', 'preparing', 'ready', 'picked-up'];
const maxNoteLength = 500;
const orderTabs = {
  current: { label: 'Current order', statuses: ['received', 'preparing', 'ready'], empty: 'No current orders.' },
  past: { label: 'Past orders', statuses: ['picked-up', 'cancelled'], empty: 'No past orders in the last 30 days.', newestFirst: true },
};
const actionLabelOf = (value) => value === 'ready'
  ? 'Ready (optional photo)'
  : statuses.find((option) => option.value === value)?.label ?? value;

// Buttons for moving an order one step back or forward, or cancelling it.
function actionsFor(order) {
  const { status } = order;
  if (status === 'cancelled') return [{ status: 'received', label: 'Reopen', variant: 'default' }];
  const index = flow.indexOf(status);
  const actions = [];
  if (index > 0) {
    const previous = flow[index - 1];
    const keepPhoto = previous === 'ready' && !!order.photoId;
    actions.push({
      status: previous, label: `← ${keepPhoto ? 'Ready (keep photo)' : actionLabelOf(previous)}`, variant: 'default', keepPhoto,
    });
  }
  if (index >= 0 && index < flow.length - 1) {
    actions.push({ status: flow[index + 1], label: `${actionLabelOf(flow[index + 1])} →`, variant: 'filled', color: coffeeBrown });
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

function OrderGrind({ label, value, saving, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  function edit() {
    setText(value == null ? '' : String(value));
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    if (await onSave(text.trim())) setEditing(false);
  }

  if (editing) {
    return (
      <form onSubmit={save}>
        <Group gap="xs" align="flex-end">
          <TextInput label={label} size="xs" maxLength={40} value={text} onChange={(event) => setText(event.currentTarget.value)} data-autofocus />
          <Button type="submit" size="xs" color={coffeeBrown} loading={saving}>Save</Button>
          <Button size="xs" variant="subtle" color="gray" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
        </Group>
      </form>
    );
  }

  return (
    <Group gap="xs">
      <Text size="sm">{label} {value == null ? <Text span c="dimmed">not set</Text> : <b>{value}</b>}</Text>
      <Button size="compact-xs" variant="subtle" color={coffeeBrown} disabled={saving} onClick={edit}>
        {value == null ? 'Set' : 'Edit'}
      </Button>
    </Group>
  );
}

// Notes are only visible to admins.
function OrderNote({ order, saving, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  function edit() {
    setText(order.note ?? '');
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    if (await onSave(text)) setEditing(false);
  }

  if (editing) {
    return (
      <form onSubmit={save}>
        <Stack gap="xs">
          <Textarea
            label="Note (admins only)"
            autosize
            minRows={2}
            maxLength={maxNoteLength}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            data-autofocus
          />
          <Group gap="xs">
            <Button type="submit" size="xs" color={coffeeBrown} loading={saving}>Save note</Button>
            <Button size="xs" variant="subtle" color="gray" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
          </Group>
        </Stack>
      </form>
    );
  }

  return order.note ? (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      <Text size="sm" style={{ whiteSpace: 'pre-wrap', flex: 1 }}>📝 {order.note}</Text>
      <Button size="compact-xs" variant="subtle" color={coffeeBrown} disabled={saving} onClick={edit}>Edit note</Button>
    </Group>
  ) : (
    <Group>
      <Button size="compact-xs" variant="subtle" color={coffeeBrown} disabled={saving} onClick={edit}>Add note</Button>
    </Group>
  );
}

export default function AdminApp() {
  const router = useRouter();
  // The visitor's saved { phone, passcode }, set once the API confirms it has admin access.
  const [admin, setAdmin] = useState(null);
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState({});
  const savingOrder = Object.values(saving).some(Boolean);
  // A late refresh must not overwrite a newer refresh or order save.
  const loadRevision = useRef(0);
  const [tab, setTab] = useState('current');
  const [orderToCancel, setOrderToCancel] = useState(null);
  const [photoAction, setPhotoAction] = useState(null);
  const photoOrderId = photoAction?.id;
  const photoOrder = orders?.find((order) => order.id === photoOrderId) ?? null;
  const orderTab = orderTabs[tab];
  // Current orders are served oldest first (the API's order); past orders show the most recent first.
  const visibleOrders = orders && orderTab && (() => {
    const matching = orders.filter((order) => orderTab.statuses.includes(order.status));
    return orderTab.newestFirst ? matching.reverse() : matching;
  })();

  // Visitors without a saved number enter it first; customers who aren't admins go to the order page.
  useEffect(() => {
    const stored = getStoredCustomer();
    if (!stored) {
      router.replace('/start/');
      return undefined;
    }
    if (!apiConfigured) return undefined;
    const controller = new AbortController();
    checkPhone(stored.phone, stored.passcode, controller.signal).then(({ isAdmin }) => {
      if (controller.signal.aborted) return;
      if (isAdmin) setAdmin({ phone: stored.phone, passcode: stored.passcode });
      else router.replace('/');
    }, (checkError) => {
      if (controller.signal.aborted) return;
      if (checkError.status === 400 || checkError.status === 403) {
        clearStoredPhone();
        router.replace('/start/');
      } else setError(checkError.message);
    });
    return () => controller.abort();
  }, [router]);

  // Admin access was removed meanwhile; the order page rechecks the number.
  const leaveAdmin = useCallback(() => {
    loadRevision.current += 1;
    router.replace('/');
  }, [router]);

  function signOut() {
    loadRevision.current += 1;
    clearStoredPhone();
    router.replace('/start/');
  }

  const load = useCallback(async (credentials, signal) => {
    const revision = ++loadRevision.current;
    setLoading(true);
    setError('');
    try {
      const next = await fetchAdminOrders(credentials, signal);
      if (revision === loadRevision.current && !signal?.aborted) setOrders(next);
    } catch (loadError) {
      if (loadError.name === 'AbortError' || signal?.aborted || revision !== loadRevision.current) return;
      if (loadError.status === 401) leaveAdmin();
      else setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [leaveAdmin]);

  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    load(admin, controller.signal);
    return () => controller.abort();
  }, [admin, load]);

  async function changeStatus(id, status, from = orders?.find((order) => order.id === id)?.status) {
    return saveOrder(id, () => updateAdminOrderStatus(admin, id, status, from));
  }

  function confirmCancellation() {
    if (!orderToCancel) return;
    setOrderToCancel(null);
    changeStatus(orderToCancel.id, 'cancelled', orderToCancel.status);
  }

  // Errors are shown in the photo dialog; returns false if admin access was removed.
  async function uploadPhoto(photo) {
    loadRevision.current += 1;
    const id = photoOrderId;
    try {
      const updated = await uploadAdminOrderPhoto(admin, id, photo);
      setOrders((current) => current.map((order) => (order.id === id ? updated : order)));
      return true;
    } catch (uploadError) {
      if (uploadError.status !== 401) throw uploadError;
      setPhotoAction(null);
      leaveAdmin();
      return false;
    }
  }

  async function markPhotoOrderReady() {
    const id = photoOrderId;
    setPhotoAction(null);
    await changeStatus(id, 'ready');
  }

  // Saves an order change; returns whether it was saved.
  async function saveOrder(id, update) {
    loadRevision.current += 1;
    setSaving((current) => ({ ...current, [id]: true }));
    setError('');
    try {
      const updated = await update();
      setOrders((current) => current.map((order) => (order.id === id ? updated : order)));
      return true;
    } catch (saveError) {
      if (saveError.status === 401) leaveAdmin();
      else if (saveError.status === 409) {
        await load(admin);
        setError(saveError.message);
      } else setError(saveError.message);
      return false;
    } finally {
      setSaving((current) => ({ ...current, [id]: false }));
    }
  }

  return (
    <Container className="manage-page" size="sm" py="xl">
      <DevPhoneReset isAdmin={Boolean(admin)} manage />
      <Stack gap="lg">
        <Group justify="space-between">
          <Title order={1}>Manage</Title>
          {admin && (
            <Group gap="xs">
              {orderTab && (
                <Button variant="light" color={coffeeBrown} loading={loading} disabled={savingOrder || !!photoAction} onClick={() => load(admin)}>Refresh</Button>
              )}
              <Button variant="subtle" color="gray" onClick={signOut}>Sign out</Button>
            </Group>
          )}
        </Group>
        {!apiConfigured && <Alert color="yellow">The API is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {admin && (
          <Tabs value={tab} onChange={setTab} color={coffeeBrown}>
            <Tabs.List>
              {Object.entries(orderTabs).map(([value, { label, statuses: tabStatuses }]) => (
                <Tabs.Tab key={value} value={value}>
                  {label}{orders && ` (${orders.filter((order) => tabStatuses.includes(order.status)).length})`}
                </Tabs.Tab>
              ))}
              <Tabs.Tab value="menu">Menu</Tabs.Tab>
              <Tabs.Tab value="customers">Customers</Tabs.Tab>
            </Tabs.List>
          </Tabs>
        )}
        {admin && !orderTab ? (
          <MenuManager key={tab} section={tab} admin={admin} onUnauthorized={leaveAdmin} />
        ) : !admin ? (
          !error && <Text c="dimmed">Checking admin access...</Text>
        ) : orders && (
          visibleOrders.length === 0 ? <Text c="dimmed">{orderTab.empty}</Text> : (
            <>
              <Stack gap="sm">
                {visibleOrders.map((order) => {
                  const status = statuses.find((option) => option.value === order.status);
                  return (
                    <Card key={order.id} withBorder padding="md">
                      <Stack gap="sm">
                        <Group justify="space-between" align="flex-start" wrap="nowrap">
                          <Stack gap={2}>
                            <Group gap="xs">
                              {order.number && <Text fw={700} c={coffeeBrown}>{order.number}</Text>}
                              <Text fw={600}>{order.name}</Text>
                              <Badge color={status?.color ?? 'gray'} variant="light">{status?.label ?? order.status}</Badge>
                              {order.isCompleted && <Badge color="green" variant="light">Completed</Badge>}
                            </Group>
                            <Text size="sm">{describe(order)}</Text>
                            {order.beans.map((bean) => (
                              <Text key={bean.type} size="sm">
                                {bean.name}{bean.type === 'decaf' && ' (decaf)'}
                                {bean.grindSize != null && !(tab === 'current' && order.caffeine !== 1) && <> · Grind <b>{bean.grindSize}</b></>}
                              </Text>
                            ))}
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
                        {order.photoId && (
                          <Button
                            component="a"
                            href={photoUrl(order.photoId)}
                            target="_blank"
                            rel="noreferrer"
                            size="xs"
                            variant="light"
                            color={coffeeBrown}
                            style={{ alignSelf: 'flex-start' }}
                          >
                            View photo
                          </Button>
                        )}
                        {tab === 'past' && (
                          <Button
                            size="xs"
                            variant="light"
                            color={coffeeBrown}
                            disabled={saving[order.id]}
                            style={{ alignSelf: 'flex-start' }}
                            onClick={() => setPhotoAction({ id: order.id, ready: false })}
                          >
                            {order.photoId ? 'Replace photo' : 'Add photo'}
                          </Button>
                        )}
                        {tab === 'current' && order.caffeine !== 1 && order.beans.length > 0 && (
                          <OrderGrind
                            label="Grind"
                            value={order.beans[0].grindSize}
                            saving={!!saving[order.id]}
                            onSave={(size) => saveOrder(order.id, () => updateAdminOrderGrind(admin, order.id, size || null))}
                          />
                        )}
                        {order.caffeine === 1 && (
                          <OrderGrind
                            label="Half-caff grind"
                            value={order.halfCaffGrindSize}
                            saving={!!saving[order.id]}
                            onSave={(size) => saveOrder(order.id, () => updateAdminHalfCaffGrind(admin, order.id, size || null))}
                          />
                        )}
                        <OrderNote
                          order={order}
                          saving={!!saving[order.id]}
                          onSave={(note) => saveOrder(order.id, () => updateAdminOrderNote(admin, order.id, note))}
                        />
                        {tab === 'past' && order.customerNote && (
                          <Stack gap={2}>
                            <Text size="sm" fw={600}>Customer note</Text>
                            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{order.customerNote}</Text>
                          </Stack>
                        )}
                        <Group gap="xs" aria-label={`Change status for ${order.name}'s order`} role="group">
                          {actionsFor(order).map((action) => (
                            <Button
                              key={action.status}
                              size="xs"
                              variant={action.variant}
                              color={action.color}
                              disabled={saving[order.id]}
                              onClick={() => {
                                if (action.status === 'cancelled') setOrderToCancel(order);
                                else if (action.status === 'ready' && !action.keepPhoto) setPhotoAction({ id: order.id, ready: true });
                                else changeStatus(order.id, action.status);
                              }}
                            >
                              {action.label}
                            </Button>
                          ))}
                          {order.status === 'picked-up' && order.isCompleted === false && (
                            <Button
                              size="xs"
                              color={coffeeBrown}
                              disabled={saving[order.id]}
                              onClick={() => saveOrder(order.id, () => completeAdminOrder(admin, order.id))}
                            >
                              Complete order
                            </Button>
                          )}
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
      <CancelOrderDialog
        opened={!!orderToCancel}
        title="Cancel this order?"
        onClose={() => setOrderToCancel(null)}
        onConfirm={confirmCancellation}
      >
        {orderToCancel && `Cancel ${orderToCancel.number ? `order ${orderToCancel.number}` : 'the order'} for ${orderToCancel.name}?`}
      </CancelOrderDialog>
      <ReadyPhotoDialog
        order={photoOrder}
        onClose={() => setPhotoAction(null)}
        onUpload={uploadPhoto}
        onReady={photoAction?.ready ? markPhotoOrderReady : undefined}
      />
    </Container>
  );
}
