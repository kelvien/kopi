'use client';

import { useState } from 'react';
import { Alert } from '@mantine/core';
import { dismissCancelledOrder } from './api-client';

// Tells the customer the shop cancelled their latest order, and why, until they dismiss it.
// The dismissal is saved on the order, so the notice stays closed on every device.
export default function CancelledOrderNotice({ phone, passcode, order }) {
  const [dismissedAt, setDismissedAt] = useState(null);
  if (!order || dismissedAt === order.cancelledAt) return null;

  function dismiss() {
    setDismissedAt(order.cancelledAt);
    // If saving fails, the notice only comes back on the next visit.
    dismissCancelledOrder(phone, passcode, order.number ?? null).catch(() => {});
  }

  return (
    <Alert
      color="red"
      title={`Your order${order.number ? ` ${order.number}` : ''} was cancelled`}
      role="status"
      withCloseButton
      closeButtonLabel="Dismiss cancellation notice"
      onClose={dismiss}
    >
      Sorry, we had to cancel it
      {order.reason ? <>: <strong>{order.reason}</strong>{/[.!?]$/.test(order.reason) ? '' : '.'}</> : '.'}
      {' '}Feel free to order something else.
    </Alert>
  );
}
