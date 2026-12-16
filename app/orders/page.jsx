'use client';

import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Container, Divider, Group, Stack, Table, Text, VisuallyHidden } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { checkPhone, completeCustomerOrder, fetchActiveOrders, fetchShopStatus } from '../api-client';
import CoffeeOverlay, { brewingMessage, coffeeWaveDurationMs, useCoffeeCover } from '../coffee-overlay';
import DevPhoneReset from '../dev-phone-reset';
import OrderConfirmation, { useOrderNotifications } from '../order-confirmation';
import { clearStoredPhone, getStoredCustomer } from '../phone-cookie';
import BeachMug from './beach-mug';
import CancelOrder from './cancel-order';
import { describeOrder } from './describe-order';
import OrderReceipt from './order-receipt';

const coffeeBrown = '#795332';
const notificationsEnabledLabel = 'No need to go nuts refreshing. We will keep you posted.';
const statusLabels = { received: 'Received', preparing: 'Preparing', ready: 'Ready' };
const statusColors = { received: 'gray', preparing: 'orange', ready: 'green' };

export default function OrdersPage() {
  const [customer, setCustomer] = useState(null);
  const [access, setAccess] = useState(null);
  const [orders, setOrders] = useState(null);
  const [customerOrder, setCustomerOrder] = useState(null);
  const [shop, setShop] = useState(null);
  const [notice, setNotice] = useState('');
  const [queueError, setQueueError] = useState('');
  const [completionError, setCompletionError] = useState('');
  const [completing, setCompleting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : coffeeWaveDurationMs;
  const { stage: overlayStage, uncover, leave } = useCoffeeCover(duration);
  const { phone = null, passcode = null } = customer ?? {};
  const isAdmin = access?.isAdmin;
  const pageError = queueError || access?.error;
  // Wait for access and the queue to rule out redirects, then show the appropriate view.
  const ready = access !== null && (Boolean(queueError)
    || (orders !== null && (customerOrder?.status === 'picked-up' || shop !== null)));
  const pickedUp = ready && customerOrder?.status === 'picked-up';
  const shopOpen = shop?.status?.open === true;
  const shopClosed = !pickedUp && shop?.status?.open === false;
  const ownQueueOrder = orders?.find((order) => order.mine);
  const { notifyState, notifyError, notifyMe } = useOrderNotifications({
    phone, passcode, customerOrder: ready ? customerOrder : null,
  });
  const enablingNotifications = notifyState === 'enabling';
  const notificationsEnabled = notifyState === 'enabled';
  const showNotify = ['supported', 'enabling', 'enabled', 'denied'].includes(notifyState);
  const notifyLabel = notificationsEnabled ? notificationsEnabledLabel
    : enablingNotifications ? 'Turning on notifications…' : 'Notify me on order updates';

  useEffect(() => {
    const stored = getStoredCustomer();
    if (stored) setCustomer(stored);
    else leave('/start/');
  }, [leave]);

  useEffect(() => {
    if (!phone || isAdmin !== undefined) return undefined;
    const controller = new AbortController();
    checkPhone(phone, passcode, controller.signal).then(({ isAdmin: admin = false }) => {
      if (!controller.signal.aborted) setAccess({ isAdmin: admin });
    }).catch((checkError) => {
      if (controller.signal.aborted) return;
      if (checkError.status === 400 || checkError.status === 403) {
        clearStoredPhone();
        leave('/start/');
      } else {
        setAccess({ error: checkError.message || 'Could not verify your phone number. Please try again.' });
      }
    });
    return () => controller.abort();
  }, [phone, passcode, isAdmin, attempt, leave]);

  useEffect(() => {
    if (ready) uncover();
  }, [ready, uncover]);

  // Refresh shop availability with the queue; a pickup receipt doesn't need it.
  useEffect(() => {
    if (!phone) return undefined;
    const controller = new AbortController();
    setLoading(true);
    fetchActiveOrders(phone, passcode, controller.signal).then(async (current) => {
      if (controller.signal.aborted) return;
      if (!current.customerOrder) {
        leave('/');
        return;
      }
      setOrders(current.orders);
      setCustomerOrder(current.customerOrder);
      setQueueError('');
      setCompletionError('');
      if (current.customerOrder.status !== 'picked-up') {
        await fetchShopStatus(controller.signal).then((status) => {
          if (!controller.signal.aborted) setShop({ status });
        }, (error) => {
          if (!controller.signal.aborted) setShop({ error: error.message });
        });
      }
    }, (loadError) => {
      if (controller.signal.aborted) return;
      if (loadError.status === 400 || loadError.status === 403) {
        clearStoredPhone();
        leave('/start/');
      } else {
        setQueueError(loadError.message || 'Could not load orders. Please try again.');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [phone, passcode, attempt, leave]);

  async function completeOrder() {
    if (!phone || !customerOrder) return;
    setCompleting(true);
    setCompletionError('');
    try {
      await completeCustomerOrder(phone, passcode, customerOrder.number);
      leave('/');
    } catch (completionRequestError) {
      setCompletionError(completionRequestError.message || 'Could not complete your order. Please try again.');
      if (completionRequestError.status === 409) setAttempt((value) => value + 1);
    } finally {
      setCompleting(false);
    }
  }

  function onCancelDone(outcome) {
    if (outcome === 'cancelled') leave('/');
    else if (outcome === 'signed-out') {
      clearStoredPhone();
      leave('/start/');
    } else {
      setNotice('This order can no longer be cancelled. It may have been picked up or cancelled already.');
      setAttempt((value) => value + 1);
    }
  }

  const cancelButton = ownQueueOrder && (
    <CancelOrder
      key={`${ownQueueOrder.number}-${ownQueueOrder.createdAt}`}
      phone={phone}
      passcode={passcode}
      order={ownQueueOrder}
      onDone={onCancelDone}
    />
  );

  return (
    <main className="app-shell">
      {ready && <DevPhoneReset isAdmin={isAdmin} />}
      <Container className="app-shell__main" size="sm" py="xl" w="100%">
        <Stack gap="lg">
          <header className="greeting">
            <h1 className="greeting__text">
              {pickedUp
                ? 'Your patience is strong. Your coffee will be, too.'
                : ready && shopClosed ? 'Gone nuts. Back soon.' : 'Brewing patience…'}
            </h1>
          </header>
          {ready && !pickedUp && (
            <OrderConfirmation
              phone={phone}
              notifyState={notifyState}
              notifyError={notifyError}
            />
          )}
          {ready && pageError && (
            <Alert color="red" role="alert">{pageError} {queueError && orders && 'Your order status may be out of date.'}</Alert>
          )}
          {!ready || orders === null ? null : pickedUp ? (
            <OrderReceipt
              phone={phone}
              passcode={passcode}
              order={customerOrder}
              onOrderUpdated={setCustomerOrder}
              completionError={completionError}
            />
          ) : (
            <>
              {shop?.error && (
                <Alert color="red" role="alert">Could not check whether the shop is open: {shop.error}</Alert>
              )}
              {shopClosed && (
                <Stack gap="sm">
                  <Alert color="yellow" title="The shop is closed" role="status">
                    {customerOrder.status === 'received' && 'Your order may not be prepared until the shop reopens. '}
                    {shop.status.message && <> {shop.status.message}</>}
                    {!shop.status.message && customerOrder.status !== 'received' && 'Check again soon.'}
                  </Alert>
                  <Group justify="center"><BeachMug /></Group>
                </Stack>
              )}
              {!shopOpen && customerOrder && (
                <Stack gap="xs">
                  <Group justify="space-between">
                    <Text>Your order {customerOrder.number}</Text>
                    <Badge color={statusColors[customerOrder.status]} variant="light">{statusLabels[customerOrder.status]}</Badge>
                  </Group>
                  <Group gap="xs">
                    <Text size="sm">{describeOrder(customerOrder)}</Text>
                    {cancelButton}
                  </Group>
                </Stack>
              )}
              {shopOpen && (
                <Table className="orders-table" striped highlightOnHover horizontalSpacing={6} verticalSpacing="sm" aria-label="Active orders, oldest first">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th scope="col">Order #</Table.Th>
                      <Table.Th scope="col">Order</Table.Th>
                      <Table.Th scope="col">Status</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {orders.map((order, index) => (
                      <Table.Tr key={`${order.createdAt}-${index}`} data-mine={order.mine || undefined}>
                        <Table.Td className="orders-table__number">
                          {order.number ?? '—'}{order.mine && <Text span size="sm" c="dimmed"> (you)</Text>}
                        </Table.Td>
                        <Table.Td>
                          {order === ownQueueOrder ? (
                            <Group gap="xs">
                              <span>{describeOrder(order)}</span>
                              {cancelButton}
                            </Group>
                          ) : describeOrder(order)}
                        </Table.Td>
                        <Table.Td>
                          <Badge
                            color={statusColors[order.status]}
                            variant="light"
                            size="sm"
                            h="auto"
                            mih="var(--badge-height)"
                            maw="100%"
                            px={5}
                            styles={{ label: { whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.2 } }}
                          >
                            {statusLabels[order.status]}
                          </Badge>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}
              {notice && <Alert color="yellow" role="status">{notice}</Alert>}
            </>
          )}
        </Stack>
      </Container>
      {ready && (
        <footer className={`order-footer${showNotify ? ' order-footer--with-notify' : ''}`}>
          <Container size="xs">
            {pickedUp ? (
              <Button
                type="button"
                fullWidth
                color={coffeeBrown}
                loading={completing}
                disabled={completing}
                aria-busy={completing}
                onClick={completeOrder}
              >
                See you latte
              </Button>
            ) : (
              <Stack gap="xs">
                {showNotify && (
                  <>
                    <Button
                      type="button"
                      fullWidth
                      color={coffeeBrown}
                      disabled={notifyState !== 'supported'}
                      loading={enablingNotifications}
                      aria-busy={enablingNotifications}
                      h="auto"
                      mih="var(--button-height)"
                      px="xs"
                      py={4}
                      styles={{ label: { whiteSpace: 'normal', textAlign: 'center', lineHeight: 1.25 } }}
                      onClick={notifyMe}
                    >
                      {notifyLabel}
                    </Button>
                    <VisuallyHidden role="status">{notificationsEnabled ? notificationsEnabledLabel : ''}</VisuallyHidden>
                    <Divider label="or" />
                  </>
                )}
                <Button
                  type="button"
                  fullWidth
                  variant="light"
                  color={coffeeBrown}
                  loading={loading}
                  disabled={!phone}
                  onClick={() => setAttempt((value) => value + 1)}
                >
                  {shopClosed ? 'Refresh order status' : 'Refresh order queue'}
                </Button>
              </Stack>
            )}
          </Container>
        </footer>
      )}
      {overlayStage !== 'hidden' && (
        <CoffeeOverlay
          stage={overlayStage}
          duration={duration}
          label={overlayStage === 'full' ? 'Loading the order queue...' : ''}
          message={overlayStage === 'full' ? brewingMessage : null}
        />
      )}
    </main>
  );
}
