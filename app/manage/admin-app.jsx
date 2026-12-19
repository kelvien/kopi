'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert, Badge, Button, Card, Container, Group, Modal, Radio, Select, Stack, Tabs, Text, Textarea, TextInput, Title,
} from '@mantine/core';
import {
  apiConfigured, checkPhone, completeAdminOrder, fetchAdminOrders,
  updateAdminHalfCaffGrind, updateAdminOrderDetails, updateAdminOrderGrind, updateAdminOrderNote, updateAdminOrderStatus,
  updateAdminShotDetails, uploadAdminOrderPhoto,
} from '../api-client';
import CancelOrderDialog from '../cancel-order-dialog';
import EditOrderDialog from './edit-order-dialog';
import MenuManager from './menu-manager';
import ReadyPhotoDialog from './ready-photo';
import ShotRatingInput from './shot-rating-input';
import { finerGrindStep, grindRecommendation, shotResultLabels, shotScoreLabel } from './grind-size';
import GrindHistory, { AdjustmentGuide, useGrindHistory } from './grind-history';
import GrindSizeInput from './grind-size-input';
import { actionsFor, canEditOrderDetails, coffeeBrown, statuses } from './order-actions';
import DevPhoneReset from '../dev-phone-reset';
import { clearStoredPhone, getStoredCustomer } from '../phone-cookie';
import { describeCreamer } from '../orders/describe-order';
import { adminOrderNotifications, orderNotificationSupport } from '../order-notifications';

const maxNoteLength = 500;
const maxCancelReasonLength = 200;
const cancelReasonPresets = ['Ran out of coffee beans', 'Creamer is out', 'Machine is out'];
const otherCancelReason = 'other';
const orderTabs = {
  current: { label: 'Current order', statuses: ['received', 'preparing', 'ready'], empty: 'No current orders.' },
  past: { label: 'Past orders', statuses: ['picked-up', 'cancelled'], empty: 'No past orders yet.', newestFirst: true },
};

const coffees = { latte: 'Latte', cortado: 'Cortado' };
const caffeineLevels = ['Decaf', '50% caffeine', '100% caffeine'];

function orderBean(order) {
  return order.beans.find((bean) => bean.type === (order.caffeine === 0 ? 'decaf' : 'caffeinated'));
}

function canEditOrderGrind(order) {
  return ['received', 'preparing', 'ready', 'picked-up'].includes(order.status)
    && (order.beans.length > 0 || order.recordedGrindSize != null);
}

function orderGrindSize(order) {
  return order.caffeine === 1 ? order.halfCaffGrindSize : orderBean(order)?.grindSize;
}

function startingOrderGrind(order, history) {
  const saved = history && history.grinder.id === order.grinder?.id ? orderGrindSize(order) : null;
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

function OrderGrind({ label, value }) {
  return (
    <Text size="sm">{label} {value == null ? <Text span c="dimmed">not set</Text> : <b>{value}</b>}</Text>
  );
}

function PreparingGrindDialog({ admin, order, saving, error, onClose, onConfirm, onUnauthorized }) {
  const [draft, setDraft] = useState(null);
  const grindHistory = useGrindHistory(admin, order.id, onUnauthorized);
  const { history } = grindHistory;
  const recommendation = history && grindRecommendation(history.recent, history.lastGood);
  const startingGrind = startingOrderGrind(order, history);
  const grindSize = draft ?? String(startingGrind ?? '');
  const canSubmit = !saving && history && !!grindSize.trim();

  async function submit(event) {
    event.preventDefault();
    if (canSubmit) await onConfirm(grindSize.trim(), history.grinder.id);
  }

  return (
    <Modal opened onClose={saving ? () => {} : onClose} title="Preparing" centered>
      <form onSubmit={submit}>
        <Stack gap="sm">
          {history && (
            <>
              <AdjustmentGuide records={history.recent} lastGood={history.lastGood} recommendation={recommendation} />
              <Text size="sm">Grinder profile: <strong>{history.grinder.name}</strong></Text>
              <GrindSizeInput
                label="Grind size to use"
                finerStep={finerGrindStep(history)}
                recommendedDirection={recommendation.direction}
                description={startingGrind == null ? 'No starting size is set. Enter the size you plan to use.' : undefined}
                required
                value={grindSize}
                latestGoodSize={history.lastGood?.grindSize}
                disabled={saving}
                onChange={setDraft}
              />
            </>
          )}
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="subtle" color="gray" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" color={coffeeBrown} loading={saving} disabled={!canSubmit}>Start preparing</Button>
          </Group>
          <Title order={3} size="sm">Grind history</Title>
          <GrindHistory {...grindHistory} showProfile={false} showGuide={false} />
        </Stack>
      </form>
    </Modal>
  );
}

function GrindHistoryDialog({ admin, order, onClose, onUnauthorized }) {
  const grindHistory = useGrindHistory(admin, order.id, onUnauthorized);

  return (
    <Modal opened title="Grind history" onClose={onClose} closeButtonProps={{ 'aria-label': 'Close grind history' }} centered size="lg">
      <Stack gap="sm">
        <Text size="sm" fw={600}>{order.beans.map((bean) => bean.name).join(' + ')}</Text>
        <Text size="sm" c="dimmed">The 10 most recent recorded shots for this bean or exact blend.</Text>
        <GrindHistory {...grindHistory} />
      </Stack>
    </Modal>
  );
}

function EditShotDetailsDialog({ admin, order, saving, error, onClose, onSave, onUnauthorized }) {
  const canEditShot = order.recordedGrindSize != null;
  const previous = order.shotFeedback;
  const [draft, setDraft] = useState(null);
  const [score, setScore] = useState(previous?.shotScore ?? null);
  const [selectedGrinderId, setSelectedGrinderId] = useState(null);
  const { history, error: historyError } = useGrindHistory(admin, order.id, onUnauthorized);
  const previousSize = String(order.recordedGrindSize ?? orderGrindSize(order) ?? '').trim();
  const grindSize = draft ?? previousSize;
  const size = grindSize.trim();
  const correctingRecord = ['ready', 'picked-up'].includes(order.status);
  const defaultGrinderId = correctingRecord ? history?.grinder.id : order.grinder?.id ?? history?.grinder.id;
  const grinderId = selectedGrinderId ?? defaultGrinderId;
  const grinderChanged = grinderId !== defaultGrinderId;
  const sizeChanged = size !== previousSize;
  const scoreChanged = score !== null && score !== previous?.shotScore;
  const canSave = !saving && history && grinderId && (!canEditShot || !!size)
    && (sizeChanged || scoreChanged || grinderChanged);

  async function save(event) {
    event.preventDefault();
    if (!canSave) return;
    await onSave(canEditShot ? {
      grindSize: sizeChanged ? size : undefined,
      grinderId: grinderChanged ? grinderId : undefined,
      shotScore: scoreChanged ? score : undefined,
    } : { grindSize: size || null, grinderId });
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title={canEditShot ? 'Edit shot details' : 'Edit grind'}
      closeOnEscape={!saving}
      closeOnClickOutside={!saving}
      withCloseButton={!saving}
      centered
    >
      <Stack gap="sm">
        {historyError && <Alert color="red" role="alert">Could not load grinder details: {historyError}</Alert>}
        {!history && !historyError && <Text size="sm" c="dimmed" role="status">Loading grinder details...</Text>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {history && (
          <form onSubmit={save}>
            <Stack gap="xs">
              {correctingRecord && (
                <>
                  <Text size="sm">
                    {canEditShot
                      ? "Correct this shot's grind, grinder, or rating without reopening the order or changing menu settings."
                      : "Correct this order's grind record without changing its status, shot rating, or menu settings."}
                  </Text>
                  <Select
                    label="Grinder profile used"
                    data={history.profiles.map(({ id, name }) => ({ value: id, label: name }))}
                    value={grinderId}
                    onChange={setSelectedGrinderId}
                    disabled={saving}
                    allowDeselect={false}
                  />
                </>
              )}
              <GrindSizeInput
                label={order.caffeine === 1 ? 'Half-caff grind size' : 'Grind size'}
                value={grindSize}
                latestGoodSize={grinderId === history.grinder.id ? history.lastGood?.grindSize : undefined}
                onChange={setDraft}
                disabled={saving}
                required={canEditShot}
                description={canEditShot ? undefined : 'Leave blank to clear the saved grind size.'}
              />
              {canEditShot && (
                <>
                  {previous?.shotScore == null && previous?.result && (
                    <Text size="sm">Previous result: {shotResultLabels[previous.result]} (no severity recorded).</Text>
                  )}
                  <ShotRatingInput value={score} setValue={setScore} disabled={saving} />
                </>
              )}
              <Group justify="flex-end">
                <Button type="button" variant="subtle" color="gray" disabled={saving} onClick={onClose}>Cancel</Button>
                <Button type="submit" color={coffeeBrown} loading={saving} disabled={!canSave}>
                  {canEditShot ? 'Save shot details' : 'Save grind'}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Stack>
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

function NewOrderAlerts({ admin, onUnauthorized }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const update = useCallback(async (action, signal) => {
    setError('');
    setLoading(true);
    try {
      const enabled = await adminOrderNotifications(admin, action);
      if (!signal?.aborted) setState(enabled ? 'enabled' : 'disabled');
    } catch (err) {
      if (signal?.aborted) return;
      if (err.status === 401) return onUnauthorized();
      setError(err.message || 'Could not update notifications.');
      setState('retry');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [admin, onUnauthorized]);

  useEffect(() => {
    const support = orderNotificationSupport();
    if (support !== 'supported') {
      setState(support);
      return;
    }
    const controller = new AbortController();
    update('status', controller.signal);
    return () => controller.abort();
  }, [update]);

  if (state === 'unsupported' || (!state && !loading)) return null;
  if (state === 'denied') return <Text size="sm">Allow notifications in your browser settings for new order alerts.</Text>;
  if (state === 'ios-home-screen') return <Text size="sm">For new order alerts, add Kopi to the Home Screen and open it from its icon.</Text>;
  if (state === 'ios-update') return <Text size="sm">Update to iOS 16.4 or later for new order alerts.</Text>;
  const enabled = state === 'enabled';
  const retry = state === 'retry';
  return (
    <Group gap="xs">
      <Button
        variant="light"
        color={coffeeBrown}
        loading={loading}
        aria-busy={loading}
        onClick={() => update(retry ? 'status' : enabled ? 'disable' : 'enable')}
      >
        {!state ? 'Checking notification status' : retry ? 'Retry notification check' : enabled ? 'Turn off new order alerts' : 'Notify me about new orders'}
      </Button>
      {error && <Text role="alert" size="sm" c="red">{error}</Text>}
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
  const [editOrderId, setEditOrderId] = useState(null);
  const [cancelPreset, setCancelPreset] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const chosenCancelReason = cancelPreset === otherCancelReason ? cancelReason.trim() : cancelPreset;
  const [photoAction, setPhotoAction] = useState(null);
  const [preparingOrderId, setPreparingOrderId] = useState(null);
  const [grindDialog, setGrindDialog] = useState(null);
  const photoOrderId = photoAction?.id;
  const photoOrder = orders?.find((order) => order.id === photoOrderId) ?? null;
  const photoGrindSize = photoAction?.ready && photoOrder?.status === 'preparing' ? savedOrderGrindSize(photoOrder) : null;
  const preparingOrder = orders?.find((order) => order.id === preparingOrderId) ?? null;
  const editOrder = orders?.find((order) => order.id === editOrderId && canEditOrderDetails(order)) ?? null;
  const grindOrder = orders?.find((order) => order.id === grindDialog?.id) ?? null;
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
      if (revision === loadRevision.current && !signal?.aborted) {
        setOrders(next);
        setEditOrderId((id) => canEditOrderDetails(next.find((order) => order.id === id)) ? id : null);
      }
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

  async function confirmPreparingGrind(grindSize, grinderId) {
    if (!preparingOrder) return false;
    const { id, caffeine, status } = preparingOrder;
    const updateGrind = caffeine === 1
      ? () => updateAdminHalfCaffGrind(admin, id, grindSize, grinderId)
      : () => updateAdminOrderGrind(admin, id, grindSize, grinderId);
    if (!await saveOrder(id, updateGrind)) return false;
    const started = await changeStatus(id, 'preparing', status);
    if (started) setPreparingOrderId(null);
    return started;
  }

  async function saveShotDetails(details) {
    if (!grindOrder) return;
    const { id, caffeine, recordedGrindSize } = grindOrder;
    const { grindSize, grinderId } = details;
    const saved = await saveOrder(id, () => {
      if (recordedGrindSize != null) return updateAdminShotDetails(admin, id, details);
      return caffeine === 1
        ? updateAdminHalfCaffGrind(admin, id, grindSize, grinderId)
        : updateAdminOrderGrind(admin, id, grindSize, grinderId);
    });
    if (saved) setGrindDialog((current) => current?.id === id && current.mode === 'edit' ? null : current);
  }

  async function saveEditedOrder(details) {
    if (!editOrder) return;
    if (await saveOrder(editOrder.id, () => updateAdminOrderDetails(admin, editOrder.id, details))) {
      setEditOrderId(null);
    }
  }

  function confirmCancellation() {
    if (!orderToCancel) return;
    const { id, status } = orderToCancel;
    const reason = chosenCancelReason;
    setOrderToCancel(null);
    saveOrder(id, () => updateAdminOrderStatus(admin, id, 'cancelled', status, { reason }));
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
              <Tabs.Tab value="barista">Barista</Tabs.Tab>
              <Tabs.Tab value="menu">Menu</Tabs.Tab>
              <Tabs.Tab value="flavors">Flavors</Tabs.Tab>
              <Tabs.Tab value="customers">Customers</Tabs.Tab>
            </Tabs.List>
          </Tabs>
        )}
        {admin && tab === 'barista' && <NewOrderAlerts admin={admin} onUnauthorized={leaveAdmin} />}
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
                  const hasGrindHistory = order.beans.length > 0 || order.recordedGrindSize != null;
                  const actions = actionsFor(order);
                  const canComplete = order.status === 'picked-up' && order.isCompleted === false;
                  const canEditOrder = canEditOrderDetails(order);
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
                                {order.caffeine !== 1 && <OrderGrind label="Grind" value={bean.grindSize} />}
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
                        {(order.photoId || order.status === 'ready' || tab === 'past') && (
                          <Button
                            size="xs"
                            variant="light"
                            color={coffeeBrown}
                            disabled={saving[order.id]}
                            style={{ alignSelf: 'flex-start' }}
                            onClick={() => setPhotoAction({ id: order.id, ready: false })}
                          >
                            {order.photoId ? 'View photo' : 'Add photo'}
                          </Button>
                        )}
                        {order.caffeine === 1 && order.beans.length > 0 && (
                          <OrderGrind label="Half-caff grind" value={order.halfCaffGrindSize} />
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
                        {(hasGrindHistory || canEditOrder) && (
                          <Group gap="xs">
                            {canEditOrder && (
                              <Button
                                size="xs"
                                variant="light"
                                color={coffeeBrown}
                                disabled={saving[order.id]}
                                onClick={() => {
                                  setError('');
                                  setEditOrderId(order.id);
                                }}
                              >
                                Edit order
                              </Button>
                            )}
                            {canEditOrderGrind(order) && (
                              <Button
                                size="xs"
                                variant="light"
                                color={coffeeBrown}
                                disabled={saving[order.id]}
                                onClick={() => {
                                  setError('');
                                  setGrindDialog({ id: order.id, mode: 'edit' });
                                }}
                              >
                                {order.recordedGrindSize != null ? 'Edit shot details' : 'Edit grind'}
                              </Button>
                            )}
                            {hasGrindHistory && (
                              <Button
                                size="xs"
                                variant="subtle"
                                color={coffeeBrown}
                                disabled={saving[order.id]}
                                onClick={() => setGrindDialog({ id: order.id, mode: 'history' })}
                              >
                                Grind history
                              </Button>
                            )}
                          </Group>
                        )}
                        <OrderNote
                          order={order}
                          saving={!!saving[order.id]}
                          onSave={(note) => saveOrder(order.id, () => updateAdminOrderNote(admin, order.id, note))}
                        />
                        {order.cancelReason && (
                          <Text size="sm" c="red">Cancelled: {order.cancelReason}</Text>
                        )}
                        {tab === 'past' && order.customerNote && (
                          <Stack gap={2}>
                            <Text size="sm" fw={600}>Customer note</Text>
                            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{order.customerNote}</Text>
                          </Stack>
                        )}
                        {(actions.length > 0 || canComplete) && (
                          <Group gap="xs" aria-label={`Change status for ${order.name}'s order`} role="group">
                            {actions.map((action) => (
                              <Button
                                key={action.status}
                                size="xs"
                                variant={action.variant}
                                color={action.color}
                                disabled={saving[order.id]}
                                onClick={() => {
                                  if (action.status === 'cancelled') {
                                    setCancelPreset('');
                                    setCancelReason('');
                                    setOrderToCancel(order);
                                  }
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
                            {canComplete && (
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
                        )}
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
        confirmDisabled={!chosenCancelReason}
        details={(
          <Stack gap="xs">
            <Radio.Group
              label="Reason"
              description="Sent to the customer, who can then order something else."
              required
              value={cancelPreset}
              onChange={setCancelPreset}
            >
              <Stack gap="xs" mt="xs">
                {cancelReasonPresets.map((preset) => <Radio key={preset} value={preset} label={preset} />)}
                <Radio value={otherCancelReason} label="Other…" />
              </Stack>
            </Radio.Group>
            {cancelPreset === otherCancelReason && (
              <Textarea
                aria-label="Other reason"
                placeholder="e.g. We're closing early today."
                autosize
                minRows={2}
                maxLength={maxCancelReasonLength}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.currentTarget.value)}
                autoFocus
              />
            )}
          </Stack>
        )}
      >
        {orderToCancel && `Cancel ${orderToCancel.number ? `order ${orderToCancel.number}` : 'the order'} for ${orderToCancel.name}?`}
      </CancelOrderDialog>
      <ReadyPhotoDialog
        order={photoOrder}
        onClose={() => setPhotoAction(null)}
        onUpload={photoAction?.ready || tab === 'past' || (photoOrder?.status === 'ready' && !photoOrder.photoId) ? uploadPhoto : undefined}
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
      {grindOrder && grindDialog.mode === 'history' && (
        <GrindHistoryDialog
          key={grindOrder.id}
          admin={admin}
          order={grindOrder}
          onClose={() => setGrindDialog(null)}
          onUnauthorized={leaveAdmin}
        />
      )}
      {grindOrder && grindDialog.mode === 'edit' && canEditOrderGrind(grindOrder) && (
        <EditShotDetailsDialog
          key={JSON.stringify([
            grindOrder.id, grindOrder.status, grindOrder.grinder?.id, grindOrder.recordedGrindSize,
            orderGrindSize(grindOrder), grindOrder.shotFeedback?.shotScore,
          ])}
          admin={admin}
          order={grindOrder}
          onClose={() => setGrindDialog(null)}
          onSave={saveShotDetails}
          saving={!!saving[grindOrder.id]}
          error={error}
          onUnauthorized={leaveAdmin}
        />
      )}
      {editOrder && (
        <EditOrderDialog
          key={`${editOrder.id}:${editOrder.status}:${editOrder.updatedAt ?? ''}`}
          admin={admin}
          order={editOrder}
          saving={!!saving[editOrder.id]}
          error={error}
          onClose={() => setEditOrderId(null)}
          onSave={saveEditedOrder}
        />
      )}
    </Container>
  );
}
