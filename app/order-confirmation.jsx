'use client';

import { useEffect, useMemo, useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { enableOrderNotifications, orderNotificationSupport, resubscribeOrder } from './order-notifications';

// Keep only this browser's receipt across client navigation, never the shared queue's orders.
let receivedOrder = null;

export function rememberOrder(order, phone) {
  receivedOrder = { id: order.id, number: order.number, phone };
}

export function useOrderNotifications({ phone, passcode, customerOrder }) {
  const notifiable = ['received', 'preparing'].includes(customerOrder?.status);
  const queueNumber = notifiable ? customerOrder.number ?? null : undefined;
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
    if (!order || notifyState !== 'supported') return;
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

  return {
    notifyState: order ? notifyState : 'unsupported',
    notifyError: order ? notifyError : '',
    notifyMe,
  };
}

const notificationMessages = {
  enabled: 'We’ll notify you when your coffee is being prepared and when it’s ready.',
  denied: 'Notifications blocked. Allow them in your browser settings to be notified.',
  'ios-home-screen': 'To be notified on iPhone, tap Share, then Add to Home Screen, and open Kopi from its icon.',
  'ios-update': 'To be notified on iPhone, update to iOS 16.4 or later.',
};

export default function OrderConfirmation({ phone, notifyState, notifyError }) {
  const receipt = receivedOrder?.phone === phone ? receivedOrder : null;
  const message = notificationMessages[notifyState];
  if (!receipt && !message && !notifyError) return null;
  return (
    <Stack gap="xs" role="status">
      {receipt && <Text fw={700}>Your order {receipt.number ?? receipt.id.slice(0, 8)} is received.</Text>}
      {message && <Text>{message}</Text>}
      {notifyError && <Text role="alert">{notifyError}</Text>}
    </Stack>
  );
}

