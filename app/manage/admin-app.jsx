'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert, Badge, Button, Card, Container, Group, Modal, Stack, Tabs, Text, Textarea, TextInput, Title,
} from '@mantine/core';
import {
  apiConfigured, checkPhone, completeAdminOrder, fetchAdminOrders, photoUrl,
  updateAdminHalfCaffGrind, updateAdminOrderGrind, updateAdminOrderNote, updateAdminOrderStatus, updateAdminShotDetails, uploadAdminOrderPhoto,
} from '../api-client';
import CancelOrderDialog from '../cancel-order-dialog';
import MenuManager from './menu-manager';
import ReadyPhotoDialog from './ready-photo';
import ShotRatingInput from './shot-rating-input';
import { shotResultLabels, shotScoreLabel } from './grind-size';
import GrindHistory, { useGrindHistory } from './grind-history';
import GrindSizeInput from './grind-size-input';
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
  if (status === 'picked-up' && order.isCompleted) {
    actions.push({ status: 'picked-up', label: 'Undo completion', variant: 'default' });
  }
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

function orderBean(order) {
  return order.beans.find((bean) => bean.type === (order.caffeine === 0 ? 'decaf' : 'caffeinated'));
}

function canEditOrderGrind(order) {
  return !order.isCompleted && (order.status === 'received' || order.status === 'preparing');
}

function startingOrderGrind(order, history) {
  const saved = history && history.grinder.id === order.grinder?.id
    ? (order.caffeine === 1 ? order.halfCaffGrindSize : orderBean(order)?.grindSize)
    : null;
  return saved ?? history?.lastGood?.grindSize ?? history?.initialGrindSize;
}

function savedOrderGrindSize(order) {
  if (order.caffeine === 1) {
    const caffeinated = order.beans.find((bean) => bean.type === 'caffeinated');
    const decaf = order.beans.find((bean) => bean.type === 'decaf');
    return caffeinated?.id && decaf?.id ? order.halfCaffGrindSize ?? null : null;
  }
  const bean = orderBean(order);
  return bean?.id ? bean.grindSize ?? null : null;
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

function OrderGrind({ label, value, editable, saving, onSave }) {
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

  if (editable && editing) {
    return (
      <form onSubmit={save}>
        <Group gap="xs" align="flex-end">
          <GrindSizeInput
            label={label}
            description="Changes this order only."
            value={text}
            disabled={saving}
            onChange={setText}
            autoFocus
          />
          <Button type="submit" size="xs" color={coffeeBrown} loading={saving}>Save</Button>
          <Button size="xs" variant="subtle" color="gray" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
        </Group>
      </form>
    );
  }

  return (
    <Group gap="xs">
      <Text size="sm">{label} {value == null ? <Text span c="dimmed">not set</Text> : <b>{value}</b>}</Text>
      {editable && (
        <Button size="compact-xs" variant="subtle" color={coffeeBrown} disabled={saving} onClick={edit}>
          {value == null ? 'Set' : 'Edit'}
        </Button>
      )}
    </Group>
  );
}

function PreparingGrindDialog({ admin, order, saving, error, onClose, onConfirm, onUnauthorized }) {
  const [draft, setDraft] = useState(null);
  const grindHistory = useGrindHistory(admin, order.id, onUnauthorized);
  const { history } = grindHistory;
  const startingGrind = startingOrderGrind(order, history);
  const grindSize = draft ?? String(startingGrind ?? '');
  const canSubmit = !saving && history && !!grindSize.trim();

  async function submit(event) {
    event.preventDefault();
    if (canSubmit) await onConfirm(grindSize.trim(), history.grinder.id);
  }

  return (
    <Modal opened onClose={saving ? () => {} : onClose} title="Record the grind size" centered>
      <form onSubmit={submit}>
        <Stack gap="sm">
          <Text size="sm">Choose the grind size for {order.number ?? 'this order'}. This only changes the order.</Text>
          {history?.initialGrindSize != null && (
            <Text size="sm" c="dimmed">Initial grind size: {history.initialGrindSize}</Text>
          )}
          <GrindSizeInput
            label="Grind size"
            description="If lower numbers mean finer on your grinder: go lower to slow a fast, underextracted shot; go higher to speed up a slow, overextracted shot."
            required
            value={grindSize}
            latestGoodSize={history?.lastGood?.grindSize}
            disabled={saving || !history}
            onChange={setDraft}
            autoFocus
          />
          <GrindHistory {...grindHistory} />
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="subtle" color="gray" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" color={coffeeBrown} loading={saving} disabled={!canSubmit}>Save &amp; start preparing</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function GrindHistoryDialog({ admin, order, saving, error, onClose, onSelect, onUnauthorized }) {
  const [draft, setDraft] = useState(null);
  const grindHistory = useGrindHistory(admin, order.id, onUnauthorized);
  const { history } = grindHistory;
  const grindSize = draft ?? String(startingOrderGrind(order, history) ?? '');

  async function save(event) {
    event.preventDefault();
    if (!saving && history && grindSize.trim()) await onSelect(grindSize.trim(), history.grinder.id);
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title="Grind history"
      closeButtonProps={{ 'aria-label': 'Close grind history' }}
      centered
      size="lg"
    >
      <Stack gap="sm">
        <Text size="sm" fw={600}>{order.beans.map((bean) => bean.name).join(' + ')}</Text>
        <Text size="sm" c="dimmed">The 10 most recent recorded shots for this bean or exact blend.</Text>
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {onSelect && history && (
          <form onSubmit={save}>
            <Stack gap="xs">
              <GrindSizeInput
                value={grindSize}
                latestGoodSize={history.lastGood?.grindSize}
                onChange={setDraft}
                disabled={saving}
                required
                description="Decrease for a fast, underextracted shot; increase for a slow, overextracted shot, if lower numbers mean finer."
              />
              <Button
                type="submit"
                color={coffeeBrown}
                loading={saving}
                disabled={!grindSize.trim()}
                style={{ alignSelf: 'flex-start' }}
              >
                Save grind
              </Button>
            </Stack>
          </form>
        )}
        <GrindHistory {...grindHistory} />
      </Stack>
    </Modal>
  );
}

function EditShotDetailsDialog({ order, saving, error, onClose, onSave }) {
  const previous = order.shotFeedback;
  const previousSize = String(order.recordedGrindSize).trim();
  const [size, setSize] = useState(previousSize);
  const [score, setScore] = useState(previous?.shotScore ?? null);
  const grindSize = size.trim();
  const sizeChanged = grindSize !== previousSize;
  const scoreChanged = score !== null && score !== previous?.shotScore;
  const canSave = !saving && !!grindSize && (sizeChanged || scoreChanged);

  return (
    <Modal opened title="Edit shot details" onClose={onClose} closeOnEscape={!saving} closeOnClickOutside={!saving} withCloseButton={!saving} centered>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (canSave) onSave({
          grindSize: sizeChanged ? grindSize : undefined,
          shotScore: scoreChanged ? score : undefined,
        });
      }}>
        <Stack gap="sm">
          <GrindSizeInput
            label={order.caffeine === 1 ? 'Half-caff grind size' : 'Grind size'}
            description="Corrects this shot's grind in history. Initial grind sizes in Menu stay unchanged."
            value={size}
            onChange={setSize}
            disabled={saving}
            required
          />
          {previous?.shotScore == null && previous?.result && (
            <Text size="sm">Previous result: {shotResultLabels[previous.result]} (no severity recorded).</Text>
          )}
          <ShotRatingInput value={score} setValue={setScore} disabled={saving} />
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Group justify="flex-end">
            <Button type="button" variant="subtle" color="gray" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" color={coffeeBrown} disabled={!canSave} loading={saving}>Save shot details</Button>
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
  const [historyOrderId, setHistoryOrderId] = useState(null);
  const [shotOrderId, setShotOrderId] = useState(null);
  const photoOrderId = photoAction?.id;
  const photoOrder = orders?.find((order) => order.id === photoOrderId) ?? null;
  const photoGrindSize = photoAction?.ready && photoOrder?.status === 'preparing' ? savedOrderGrindSize(photoOrder) : null;
  const preparingOrder = orders?.find((order) => order.id === preparingOrderId) ?? null;
  const historyOrder = orders?.find((order) => order.id === historyOrderId) ?? null;
  const shotOrder = orders?.find((order) => order.id === shotOrderId && order.recordedGrindSize != null);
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

  async function changeStatus(id, status, previous = orders?.find((order) => order.id === id)) {
    return saveOrder(id, () => updateAdminOrderStatus(admin, id, status, previous?.status, { fromCompleted: previous?.isCompleted }));
  }

  async function confirmPreparingGrind(grindSize, grinderId) {
    if (!preparingOrder) return false;
    const { id, caffeine } = preparingOrder;
    const updateGrind = caffeine === 1
      ? () => updateAdminHalfCaffGrind(admin, id, grindSize, grinderId)
      : () => updateAdminOrderGrind(admin, id, grindSize, grinderId);
    if (!await saveOrder(id, updateGrind)) return false;
    const started = await changeStatus(id, 'preparing', preparingOrder);
    if (started) setPreparingOrderId(null);
    return started;
  }

  async function saveHistoryGrind(grindSize, grinderId) {
    if (!historyOrder) return;
    const { id, caffeine } = historyOrder;
    const saved = await saveOrder(id, () => caffeine === 1
      ? updateAdminHalfCaffGrind(admin, id, grindSize, grinderId)
      : updateAdminOrderGrind(admin, id, grindSize, grinderId));
    if (saved) setHistoryOrderId((current) => current === id ? null : current);
  }

  function confirmCancellation() {
    if (!orderToCancel) return;
    setOrderToCancel(null);
    changeStatus(orderToCancel.id, 'cancelled', orderToCancel);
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

  async function markPhotoOrderReady(shotScore, shotSeconds) {
    if (!photoOrder) return false;
    const id = photoOrderId;
    const markedReady = await saveOrder(id, () => updateAdminOrderStatus(admin, id, 'ready', photoOrder.status, {
      shotScore,
      shotSeconds,
      preparedGrindSize: photoGrindSize ?? undefined,
      preparedGrinderId: photoGrindSize != null ? photoOrder.grinder?.id : undefined,
      fromCompleted: photoOrder.isCompleted,
    }));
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
                            {order.grinder && <Text size="xs" c="dimmed">Saved grind profile: {order.grinder.name}</Text>}
                            {order.beans.map((bean) => (
                              <Stack key={bean.type} gap={2}>
                                <Text size="sm">{bean.name}{bean.type === 'decaf' && ' (decaf)'}</Text>
                                {order.caffeine !== 1 && (
                                  <OrderGrind
                                    label="Grind"
                                    value={bean.grindSize}
                                    editable={canEditOrderGrind(order)}
                                    saving={!!saving[order.id]}
                                    onSave={(size) => saveOrder(
                                      order.id,
                                      () => updateAdminOrderGrind(admin, order.id, size || null, order.grinder?.id),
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
                            editable={canEditOrderGrind(order)}
                            saving={!!saving[order.id]}
                            onSave={(size) => saveOrder(
                              order.id,
                              () => updateAdminHalfCaffGrind(admin, order.id, size || null, order.grinder?.id),
                            )}
                          />
                        )}
                        {order.shotFeedback && (
                          <Text size="sm" c="dimmed">
                            Shot result: {[
                              order.shotFeedback.shotScore != null
                                ? shotScoreLabel(order.shotFeedback.shotScore)
                                : shotResultLabels[order.shotFeedback.result],
                              order.shotFeedback.shotSeconds != null && `${order.shotFeedback.shotSeconds}s`,
                            ].filter(Boolean).join(', ')} (grind {order.shotFeedback.grindSize})
                          </Text>
                        )}
                        {order.recordedGrindSize != null && (
                          <Button
                            size="compact-xs"
                            variant="subtle"
                            color={coffeeBrown}
                            disabled={saving[order.id]}
                            style={{ alignSelf: 'flex-start' }}
                            onClick={() => {
                              setError('');
                              setShotOrderId(order.id);
                            }}
                          >
                            Edit shot details
                          </Button>
                        )}
                        {tab === 'current' && order.beans.length > 0 && (
                          <Button
                            size="xs"
                            variant="light"
                            color={coffeeBrown}
                            disabled={saving[order.id]}
                            style={{ alignSelf: 'flex-start' }}
                            onClick={() => {
                              setError('');
                              setHistoryOrderId(order.id);
                            }}
                          >
                            Grind history
                          </Button>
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
                                else if (action.status === 'preparing' && order.status === 'received'
                                  && (order.caffeine === 1 ? order.beans.length > 0 : orderBean(order))) {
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
        grindSize={photoGrindSize}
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
      {historyOrder && (
        <GrindHistoryDialog
          key={historyOrder.id}
          admin={admin}
          order={historyOrder}
          onClose={() => setHistoryOrderId(null)}
          onSelect={canEditOrderGrind(historyOrder) ? saveHistoryGrind : undefined}
          saving={!!saving[historyOrder.id]}
          error={error}
          onUnauthorized={leaveAdmin}
        />
      )}
      {shotOrder && (
        <EditShotDetailsDialog
          key={JSON.stringify([shotOrder.id, shotOrder.recordedGrindSize, shotOrder.shotFeedback?.shotScore])}
          order={shotOrder}
          saving={!!saving[shotOrder.id]}
          error={error}
          onClose={() => setShotOrderId(null)}
          onSave={async (details) => {
            if (await saveOrder(shotOrder.id, () => updateAdminShotDetails(admin, shotOrder.id, details))) {
              setShotOrderId(null);
            }
          }}
        />
      )}
    </Container>
  );
}
