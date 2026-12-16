'use client';

import { useState } from 'react';
import { Button } from '@mantine/core';
import { cancelOrder } from '../api-client';
import CancelOrderDialog from '../cancel-order-dialog';

// Cancels the customer's own order after they confirm. order is the caller's own queue row.
// onDone(outcome) runs with 'cancelled', 'changed' (it can no longer be cancelled), or 'signed-out' (phone rejected).
export default function CancelOrder({ phone, passcode, order, onDone }) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = order.number ? `order ${order.number}` : 'your order';

  function open() {
    setError('');
    setOpened(true);
  }

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await cancelOrder(phone, passcode, order.number ?? null);
      setOpened(false);
      onDone('cancelled');
    } catch (requestError) {
      const rejectedPhone = requestError.status === 403
        || (requestError.status === 400 && /phone number/i.test(requestError.message));
      if (rejectedPhone || requestError.status === 409) {
        setOpened(false);
        onDone(rejectedPhone ? 'signed-out' : 'changed');
      } else {
        setError(requestError.message || 'Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        size="xs"
        variant="subtle"
        color="red"
        h="auto"
        mih="var(--button-height)"
        maw="100%"
        px="xs"
        py={4}
        styles={{ label: { whiteSpace: 'normal', textAlign: 'center' } }}
        onClick={open}
      >
        Cancel my order
      </Button>
      <CancelOrderDialog
        opened={opened}
        title="Cancel your order?"
        onClose={() => setOpened(false)}
        onConfirm={confirm}
        keepLabel="Keep my order"
        busy={busy}
        error={error}
      >
        Are you sure you want to cancel {label}? You can order again afterwards.
      </CancelOrderDialog>
    </>
  );
}
