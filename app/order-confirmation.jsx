'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Group, Stack, Text } from '@mantine/core';
import { enableOrderNotifications, orderNotificationSupport, resubscribeOrder } from './order-notifications';

// Keep only this browser's receipt across client navigation, never the shared queue's orders.
let receivedOrder = null;

export function rememberOrder(order, phone) {
  receivedOrder = { id: order.id, number: order.number, phone };
}

// Shows the just-placed order above the Refresh button. Customers whose order was placed elsewhere (e.g. in
// Safari before opening Kopi from the iPhone Home Screen) can still turn on notifications for it while it's
// received or being prepared. Renders only the button otherwise.
export default function OrderConfirmation({ phone, passcode = null, customerOrder = null, refresh }) {
  const notifiable = ['received', 'preparing'].includes(customerOrder?.status);
  const queueNumber = notifiable ? customerOrder.number ?? null : undefined;
  const receipt = receivedOrder?.phone === phone ? receivedOrder : null;
  const order = useMemo(() => (
    phone && queueNumber !== undefined ? { number: queueNumber, phone, passcode } : null
  ), [phone, passcode, queueNumber]);
  const [notifyState, setNotifyState] = useState('unsupported');
  const [notifyError, setNotifyError] = useState('');

  useEffect(() => {
    if (!order) return undefined;
    let active = true;
    setNotifyError('');
    setNotifyState(orderNotificationSupport());
    resubscribeOrder(order).then((enabled) => {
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
      await enableOrderNotifications(order);
      setNotifyState('enabled');
    } catch (error) {
      setNotifyState(error.code === 'denied' ? 'denied' : 'supported');
      if (error.code !== 'denied') setNotifyError(error.message || 'Could not turn on notifications. Please try again.');
    }
  }

  if (!order && !receipt) return <Group justify="flex-end">{refresh}</Group>;

  const showNotify = ['supported', 'enabling', 'enabled', 'denied'].includes(notifyState);
  const notifyLabel = { enabling: 'Turning on notifications…', enabled: 'We’ll notify you when your coffee is being prepared and when it’s ready.', denied: 'Notifications blocked' }[notifyState]
    ?? 'Notify me on order updates';
  return (
    <Stack gap="xs" role="status">
      {receipt && <Text fw={700}>Your order {receipt.number ?? receipt.id.slice(0, 8)} is received.</Text>}
      {order && showNotify && (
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
      {order && notifyState === 'denied' && <Text>Notifications are blocked. Allow them in your browser settings to be notified.</Text>}
      {order && notifyState === 'ios-home-screen' && (
        <Text>To be notified on iPhone, tap Share, then Add to Home Screen, and open Kopi from its icon.</Text>
      )}
      {order && notifyState === 'ios-update' && (
        <Text>To be notified on iPhone, update to iOS 16.4 or later.</Text>
      )}
      {order && notifyError && <Text role="alert">{notifyError}</Text>}
      <Group justify="flex-end" mt="md">{refresh}</Group>
    </Stack>
  );
}

