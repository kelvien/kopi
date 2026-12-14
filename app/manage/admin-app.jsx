'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert, Badge, Button, Card, Container, Group, Modal, Stack, Switch, Tabs, Text, Textarea, TextInput, Title,
} from '@mantine/core';
import {
  apiConfigured, checkPhone, completeAdminOrder, fetchAdminGrindHistory, fetchAdminOrders, photoUrl, setAdminBeanGrind, setAdminHalfCaffBlend,
  updateAdminHalfCaffGrind, updateAdminOrderGrind, updateAdminOrderNote, updateAdminOrderStatus, uploadAdminOrderPhoto,
} from '../api-client';
import CancelOrderDialog from '../cancel-order-dialog';
import MenuManager from './menu-manager';
import ReadyPhotoDialog, { shotResultLabels } from './ready-photo';
import DevPhoneReset from '../dev-phone-reset';
import { clearStoredPhone, getStoredCustomer } from '../phone-cookie';
import { describeCreamer } from '../orders/describe-order';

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

function needsPreparationGrind(order) {
  if (order.caffeine === 1) return order.beans.length > 0 && order.halfCaffGrindSize == null;
  const type = order.caffeine === 0 ? 'decaf' : 'caffeinated';
  const bean = order.beans.find((entry) => entry.type === type);
  return !!bean && bean.grindSize == null;
}

function savedOrderGrind(order) {
  if (order.caffeine === 1) {
    const caffeinated = order.beans.find((bean) => bean.type === 'caffeinated');
    const decaf = order.beans.find((bean) => bean.type === 'decaf');
    if (!caffeinated?.id || !decaf?.id || order.halfCaffGrindSize == null) return null;
    return {
      caffeinatedId: caffeinated.id,
      decafId: decaf.id,
      size: order.halfCaffGrindSize,
      experimental: order.halfCaffExperimental,
    };
  }
  const type = order.caffeine === 0 ? 'decaf' : 'caffeinated';
  const bean = order.beans.find((entry) => entry.type === type);
  return bean?.id && bean.grindSize != null ? { beanId: bean.id, type, size: bean.grindSize, experimental: bean.experimental } : null;
}

function formatDuration(ms) {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function describe(order) {
  const parts = [coffees[order.coffee] ?? order.coffee, caffeineLevels[order.caffeine]];
  if (order.creamer) parts.push(`${describeCreamer(order.creamer)} ${order.creamer.amount}%`);
  return parts.join(' · ');
}

function OrderGrind({ label, value, experimental: isExperimental = false, saving, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [experimental, setExperimental] = useState(false);

  function edit() {
    setText(value == null ? '' : String(value));
    setExperimental(isExperimental);
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    if (await onSave(text.trim(), experimental)) setEditing(false);
  }

  if (editing) {
    return (
      <form onSubmit={save}>
        <Group gap="xs" align="flex-end">
          <TextInput label={label} size="xs" maxLength={40} value={text} onChange={(event) => setText(event.currentTarget.value)} data-autofocus />
          <Switch
            size="xs"
            label="Experimental"
            checked={experimental}
            disabled={saving}
            onChange={(event) => setExperimental(event.currentTarget.checked)}
          />
          <Button type="submit" size="xs" color={coffeeBrown} loading={saving}>Save</Button>
          <Button size="xs" variant="subtle" color="gray" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
        </Group>
      </form>
    );
  }

  return (
    <Stack gap={2}>
      <Group gap="xs">
        <Text size="sm">{label} {value == null ? <Text span c="dimmed">not set</Text> : <b>{value}</b>}</Text>
        {isExperimental && <Badge color="orange" variant="light">Experimental</Badge>}
        <Button size="compact-xs" variant="subtle" color={coffeeBrown} disabled={saving} onClick={edit}>
          {value == null ? 'Set' : 'Edit'}
        </Button>
      </Group>
      <Switch
        size="xs"
        label="Experimental"
        checked={isExperimental}
        disabled={saving}
        onChange={(event) => {
          const next = event.currentTarget.checked;
          onSave(value == null ? '' : String(value), next);
        }}
      />
    </Stack>
  );
}

function PreparingGrindDialog({ admin, order, saving, error, onClose, onConfirm, onUnauthorized }) {
  const [grindSize, setGrindSize] = useState('');
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const id = order.id;

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminGrindHistory(admin, id, controller.signal).then((value) => {
      if (!controller.signal.aborted) setHistory(value);
    }, (loadError) => {
      if (controller.signal.aborted) return;
      if (loadError.status === 401) onUnauthorized();
      else setHistoryError(loadError.message);
    });
    return () => controller.abort();
  }, [admin, id, onUnauthorized]);

  async function submit(event) {
    event.preventDefault();
    if (grindSize.trim()) await onConfirm(grindSize.trim());
  }

  return (
    <Modal opened onClose={saving ? () => {} : onClose} title="Record the experimental grind" centered>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <Text size="sm">What grind size did you use for {order.number ?? 'this order'}?</Text>
          {historyError ? <Alert color="yellow">Could not load grind history: {historyError}</Alert> : !history ? (
            <Text size="sm" c="dimmed" role="status">Loading grind history…</Text>
          ) : !history.lastGood && !history.experiments.length ? (
            <Text size="sm" c="dimmed">No grind history yet for this bean or blend.</Text>
          ) : (
            <Stack gap={4}>
              {history.lastGood && (
                <Group gap="xs">
                  <Text size="sm"><b>Last good shot:</b> grind {history.lastGood.grindSize}</Text>
                  <Button
                    type="button"
                    size="compact-xs"
                    variant="subtle"
                    color={coffeeBrown}
                    disabled={saving}
                    onClick={() => setGrindSize(String(history.lastGood.grindSize))}
                  >
                    Use this grind
                  </Button>
                </Group>
              )}
              {history.experiments.length > 0 && (
                <>
                  <Text size="sm" fw={600}>Recent experiments</Text>
                  {history.experiments.map((trial, index) => (
                    <Text key={`${trial.at}-${index}`} size="sm" c="dimmed">
                      Grind {trial.grindSize} · {shotResultLabels[trial.result] ?? 'Not rated'} · {new Date(trial.at).toLocaleDateString()}
                    </Text>
                  ))}
                </>
              )}
            </Stack>
          )}
          <TextInput
            label="Grind size"
            maxLength={40}
            required
            value={grindSize}
            onChange={(event) => setGrindSize(event.currentTarget.value)}
            data-autofocus
          />
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Text size="xs" c="dimmed">This grind will be saved as experimental until you finalize it when the coffee is ready.</Text>
          <Group justify="flex-end">
            <Button variant="subtle" color="gray" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" color={coffeeBrown} loading={saving} disabled={!grindSize.trim()}>Save &amp; start preparing</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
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
  const [preparingOrderId, setPreparingOrderId] = useState(null);
  const photoOrderId = photoAction?.id;
  const photoOrder = orders?.find((order) => order.id === photoOrderId) ?? null;
  const photoGrind = photoAction?.ready && photoOrder?.status === 'preparing' ? savedOrderGrind(photoOrder) : null;
  const preparingOrder = orders?.find((order) => order.id === preparingOrderId) ?? null;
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

  async function confirmPreparingGrind(grindSize) {
    if (!preparingOrder) return false;
    const { id, caffeine, status } = preparingOrder;
    const updateGrind = caffeine === 1
      ? () => updateAdminHalfCaffGrind(admin, id, grindSize, true)
      : () => updateAdminOrderGrind(admin, id, grindSize, true);
    if (!await saveOrder(id, updateGrind)) return false;
    const started = await changeStatus(id, 'preparing', status);
    if (started) setPreparingOrderId(null);
    return started;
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

  async function markPhotoOrderReady(finalizedGrind, shotResult) {
    if (!photoOrder) return false;
    const id = photoOrderId;
    const markedReady = await saveOrder(id, async () => {
      if (finalizedGrind) {
        if (photoGrind.beanId) await setAdminBeanGrind(admin, photoGrind.beanId, photoGrind.type, photoGrind.size);
        else await setAdminHalfCaffBlend(admin, photoGrind.caffeinatedId, photoGrind.decafId, photoGrind.size);
      }
      return updateAdminOrderStatus(admin, id, 'ready', photoOrder.status, {
        shotResult,
        finalizedGrind,
        preparedGrindSize: photoGrind?.size,
      });
    });
    if (markedReady) setPhotoAction(null);
    return markedReady;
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
              <Tabs.Tab value="flavors">Flavors</Tabs.Tab>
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
                              <Stack key={bean.type} gap={2}>
                                <Text size="sm">{bean.name}{bean.type === 'decaf' && ' (decaf)'}</Text>
                                {order.caffeine !== 1 && (
                                  <OrderGrind
                                    label="Grind"
                                    value={bean.grindSize}
                                    experimental={bean.experimental}
                                    saving={!!saving[order.id]}
                                    onSave={(size, isExperimental) => saveOrder(
                                      order.id,
                                      () => updateAdminOrderGrind(admin, order.id, size || null, isExperimental),
                                    )}
                                  />
                                )}
                              </Stack>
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
                        {order.caffeine === 1 && order.beans.length > 0 && (
                          <OrderGrind
                            label="Half-caff grind"
                            value={order.halfCaffGrindSize}
                            experimental={order.halfCaffExperimental}
                            saving={!!saving[order.id]}
                            onSave={(size, isExperimental) => saveOrder(
                              order.id,
                              () => updateAdminHalfCaffGrind(admin, order.id, size || null, isExperimental),
                            )}
                          />
                        )}
                        {order.shotFeedback && (
                          <Text size="sm" c="dimmed">
                            Shot result: {shotResultLabels[order.shotFeedback.result]} (grind {order.shotFeedback.grindSize})
                          </Text>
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
                                else if (action.status === 'preparing' && needsPreparationGrind(order)) {
                                  setError('');
                                  setPreparingOrderId(order.id);
                                }
                                else if (action.status === 'ready' && !action.keepPhoto) {
                                  setError('');
                                  setPhotoAction({ id: order.id, ready: true });
                                }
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
        grindSize={photoGrind?.size}
        canFinalize={photoGrind?.experimental === true}
        saveError={error}
      />
      {preparingOrder && (
        <PreparingGrindDialog
          key={preparingOrder.id}
          admin={admin}
          order={preparingOrder}
          saving={!!saving[preparingOrder.id]}
          error={error}
          onClose={() => setPreparingOrderId(null)}
          onConfirm={confirmPreparingGrind}
          onUnauthorized={leaveAdmin}
        />
      )}
    </Container>
  );
}
