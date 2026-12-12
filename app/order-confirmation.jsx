'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Group, Stack, Text } from '@mantine/core';
import { enableOrderNotifications, orderNotificationSupport, resubscribeOrder } from './order-notifications';

// Keep only this browser's receipt across client navigation, never the shared queue's orders.
let receivedOrder = null;

export function rememberOrder(order, phone) {
  receivedOrder = { id: order.id, number: order.number, phone };
}

// Shows the just-placed order above the Refresh button; renders only the button otherwise.
export default function OrderConfirmation({ phone, refresh }) {
  const order = useMemo(() => (receivedOrder?.phone === phone ? receivedOrder : null), [phone]);
  const [notifyState, setNotifyState] = useState('unsupported');
  const [notifyError, setNotifyError] = useState('');

  useEffect(() => {
    if (!order) return undefined;
    let active = true;
    setNotifyState(orderNotificationSupport());
    resubscribeOrder(order.id, order.phone).then((enabled) => {
      if (active && enabled) setNotifyState('enabled');
    }, (error) => {
      if (active) setNotifyError(error.message || 'Could not turn on notifications. Please try again.');
    });
    return () => { active = false; };
  }, [order]);

  async function notifyMe() {
    setNotifyState('enabling');
    setNotifyError('');
    try {
      await enableOrderNotifications(order.id, order.phone);
      setNotifyState('enabled');
    } catch (error) {
      setNotifyState(error.code === 'denied' ? 'denied' : 'supported');
      if (error.code !== 'denied') setNotifyError(error.message || 'Could not turn on notifications. Please try again.');
    }
  }

  if (!order) return <Group justify="flex-end">{refresh}</Group>;

  const showNotify = ['supported', 'enabling', 'enabled', 'denied'].includes(notifyState);
  const notifyLabel = { enabling: 'Turning on notifications…', enabled: 'We’ll notify you when your coffee is being prepared and when it’s ready.', denied: 'Notifications blocked' }[notifyState]
    ?? 'Notify me on order updates';
  return (
    <Stack gap="xs" role="status">
      <Text fw={700}>Your order {order.number ?? order.id.slice(0, 8)} is received.</Text>
      {showNotify && (
        <Button
          fullWidth
          variant="filled"
          color="#795332"
          onClick={notifyMe}
          disabled={notifyState !== 'supported'}
          h="auto"
          py="xs"
          styles={{ label: { whiteSpace: 'normal', textAlign: 'center' } }}
        >
          {notifyLabel}
        </Button>
      )}
      {notifyState === 'denied' && <Text>Notifications are blocked. Allow them in your browser settings to be notified.</Text>}
      {notifyState === 'ios-home-screen' && (
        <Text>To be notified on iPhone, tap Share, then Add to Home Screen, and order from the Kopi icon.</Text>
      )}
      {notifyError && <Text role="alert">{notifyError}</Text>}
      <Group justify="flex-end" mt="md">{refresh}</Group>
    </Stack>
  );
}

