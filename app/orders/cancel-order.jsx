'use client';

import { useState } from 'react';
import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { cancelOrder } from '../api-client';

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
      <Group justify="flex-end">
        <Button variant="subtle" color="red" onClick={open}>Cancel my order</Button>
      </Group>
      <Modal opened={opened} onClose={() => !busy && setOpened(false)} title="Cancel your order?" centered>
        <Stack gap="md">
          <Text>Are you sure you want to cancel {label}? You can order again afterwards.</Text>
          {error && <Alert color="red" role="alert">{error}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setOpened(false)} disabled={busy}>Keep my order</Button>
            <Button color="red" onClick={confirm} loading={busy}>Cancel order</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
