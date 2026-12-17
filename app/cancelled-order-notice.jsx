'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@mantine/core';

const dismissedKey = 'kopi-dismissed-cancellation';

function noticeId(order) {
  return `${order.number ?? ''}@${order.cancelledAt}`;
}

function readDismissed() {
  try {
    return localStorage.getItem(dismissedKey);
  } catch {
    return null;
  }
}

// Tells the customer the shop cancelled their latest order, and why, until they dismiss it.
export default function CancelledOrderNotice({ order }) {
  const [dismissed, setDismissed] = useState(null);
  const id = order ? noticeId(order) : null;

  useEffect(() => {
    setDismissed(readDismissed());
  }, []);

  if (!order || dismissed === id) return null;

  function dismiss() {
    setDismissed(id);
    try {
      localStorage.setItem(dismissedKey, id);
    } catch {
      // Without storage, the notice is hidden until the page reloads.
    }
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
