'use client';

import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';

export default function CancelOrderDialog({
  opened, title, onClose, onConfirm, keepLabel = 'Keep order', busy = false, error, children,
}) {
  return (
    <Modal opened={opened} onClose={() => !busy && onClose()} title={title} centered>
      <Stack gap="md">
        <Text>{children}</Text>
        {error && <Alert color="red" role="alert">{error}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={busy} data-autofocus>{keepLabel}</Button>
          <Button color="red" onClick={onConfirm} loading={busy}>Cancel order</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
