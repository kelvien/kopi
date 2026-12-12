'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Badge, Button, Container, Group, Loader, Stack, Table, Text } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { fetchActiveOrders } from '../api-client';
import CoffeeOverlay, {
  brewingHoldMs, brewingMessage, carryCoffeeOver, clearCoffeeCarryOver, wait,
} from '../coffee-overlay';
import DevPhoneReset from '../dev-phone-reset';
import OrderConfirmation from '../order-confirmation';
import { clearStoredPhone, getStoredCustomer } from '../phone-cookie';
import { describeOrder } from './describe-order';

const coffeeBrown = '#795332';
const statusLabels = { received: 'Received', preparing: 'Preparing', ready: 'Ready' };
const statusColors = { received: 'gray', preparing: 'orange', ready: 'green' };

export default function OrdersPage() {
  const router = useRouter();
  const [phone, setPhone] = useState(null);
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : 700;
  // The page starts covered (including in the prerendered HTML) so nothing shows until the customer's
  // order is confirmed: full → drain → hidden. Leaving refills it first so the next page starts covered.
  const [overlayStage, setOverlayStage] = useState('full');
  const stageRef = useRef('full');
  const mountedAt = useRef(0);
  const leaving = useRef(false);
  const setStage = (stage) => { stageRef.current = stage; setOverlayStage(stage); };

  const leave = useCallback(async (path) => {
    if (leaving.current) return;
    leaving.current = true;
    if (stageRef.current !== 'full') {
      setStage('full');
      await wait(duration);
    }
    carryCoffeeOver();
    router.replace(path);
  }, [duration, router]);

  useEffect(() => {
    mountedAt.current = Date.now();
    clearCoffeeCarryOver();
    const customer = getStoredCustomer();
    if (!customer) leave('/start/');
    else setPhone(customer.phone);
  }, [leave]);

  // Uncover once the first load shows the customer's order (or an error), keeping the brewing message up
  // for brewingHoldMs from arrival so it can be read.
  const ready = orders !== null || Boolean(error);
  useEffect(() => {
    if (!ready || stageRef.current !== 'full' || leaving.current) return undefined;
    let drainTimer;
    const holdTimer = setTimeout(() => {
      setStage('drain');
      drainTimer = setTimeout(() => setStage('hidden'), duration);
    }, Math.max(0, brewingHoldMs - (Date.now() - mountedAt.current)));
    return () => {
      clearTimeout(holdTimer);
      clearTimeout(drainTimer);
    };
  }, [ready, duration]);

  // Loads once on arrival and again only when the customer taps Refresh order queue.
  useEffect(() => {
    if (!phone) return undefined;
    const controller = new AbortController();
    setLoading(true);
    fetchActiveOrders(phone, controller.signal).then((current) => {
      if (controller.signal.aborted) return;
      // The queue is only for customers with an order in progress.
      if (!current.some((order) => order.mine)) {
        leave('/');
        return;
      }
      setOrders(current);
      setError('');
    }, (loadError) => {
      if (controller.signal.aborted) return;
      if (loadError.status === 400 || loadError.status === 403) {
        clearStoredPhone();
        leave('/start/');
      } else {
        setError(loadError.message || 'Could not load orders. Please try again.');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [phone, attempt, leave]);

  return (
    <main>
      <DevPhoneReset />
      <Container size="sm" py="xl">
        <Stack gap="lg">
          <header className="greeting">
            <h1 className="greeting__text">Patience is virtue</h1>
          </header>
          <OrderConfirmation
            phone={phone}
            refresh={(
              <Button
                variant="light"
                color={coffeeBrown}
                loading={loading}
                disabled={!phone}
                onClick={() => setAttempt((value) => value + 1)}
              >
                Refresh order queue
              </Button>
            )}
          />
          {error && <Alert color="red" role="alert">{error} {orders && 'The list may be out of date.'}</Alert>}
          {orders === null ? (
            !error && <Group gap="xs"><Loader size="sm" color={coffeeBrown} /><Text>Checking your access and loading orders...</Text></Group>
          ) : (
            <>
              <Table.ScrollContainer minWidth={480}>
                <Table className="orders-table" striped highlightOnHover verticalSpacing="sm" aria-label="Active orders, oldest first">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th scope="col">Order #</Table.Th>
                      <Table.Th scope="col">Name</Table.Th>
                      <Table.Th scope="col">Order</Table.Th>
                      <Table.Th scope="col">Status</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {orders.map((order, index) => (
                      <Table.Tr key={`${order.createdAt}-${index}`} data-mine={order.mine || undefined}>
                        <Table.Td className="orders-table__number">{order.number ?? '—'}</Table.Td>
                        <Table.Td>{order.name}{order.mine && <Text span size="sm" c="dimmed"> (you)</Text>}</Table.Td>
                        <Table.Td>{describeOrder(order)}</Table.Td>
                        <Table.Td className="orders-table__status">
                          <Badge color={statusColors[order.status]} variant="light">{statusLabels[order.status]}</Badge>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </>
          )}
        </Stack>
      </Container>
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
