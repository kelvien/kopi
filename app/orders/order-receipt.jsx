'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Container, Divider, Group, Paper, Stack, Text, Textarea } from '@mantine/core';
import { saveCustomerOrderNote } from '../api-client';
import { describeOrder } from './describe-order';
import { formatDuration, formatOrderDate, getReceiptDurations } from './receipt-details';

function ReceiptLine({ label, children }) {
  return (
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <Text c="dimmed">{label}</Text>
      <Text ta="right" fw={500}>{children}</Text>
    </Group>
  );
}

export default function OrderReceipt({ phone, order, onOrderUpdated, onComplete, completing, completionError }) {
  const [note, setNote] = useState(order.customerNote ?? '');
  const [savedNote, setSavedNote] = useState(order.customerNote ?? '');
  const [saving, setSaving] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [noteNotice, setNoteNotice] = useState('');
  const durations = getReceiptDurations(order.statusHistory, order.createdAt);
  const noteIsDirty = note.trim() !== savedNote;

  useEffect(() => {
    const currentNote = order.customerNote ?? '';
    setNote(currentNote);
    setSavedNote(currentNote);
  }, [order.customerNote, order.number]);

  async function saveNote(event) {
    event.preventDefault();
    setSaving(true);
    setNoteError('');
    setNoteNotice('');
    try {
      const customerNote = note.trim();
      const updated = await saveCustomerOrderNote(phone, order.number, customerNote);
      setSavedNote(customerNote);
      setNoteNotice('Note saved.');
      onOrderUpdated(updated);
    } catch (error) {
      setNoteError(error.message || 'Could not save your note. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Stack gap="md">
        <Paper component="section" withBorder shadow="sm" p="lg" className="order-receipt" aria-labelledby="order-receipt-title">
          <Stack gap="md">
            <header className="order-receipt__header">
              <Text fw={700} size="lg">Kopi</Text>
              <Text id="order-receipt-title" fw={700} size="xl">Order receipt</Text>
              <Text c="dimmed">{formatOrderDate(order.createdAt)}</Text>
            </header>
            <Divider />
            <ReceiptLine label="Order number">{order.number ?? '—'}</ReceiptLine>
            <ReceiptLine label="Coffee">{describeOrder(order)}</ReceiptLine>
            <ReceiptLine label="Coffee beans">
              {order.beans.length ? order.beans.join(', ') : 'Details unavailable'}
            </ReceiptLine>
            <Divider />
            <ReceiptLine label="Ordered to preparing">
              {formatDuration(durations.orderedToPreparing) ?? 'Timing unavailable'}
            </ReceiptLine>
            <ReceiptLine label="Preparing to ready">
              {formatDuration(durations.preparingToReady) ?? 'Timing unavailable'}
            </ReceiptLine>
            <ReceiptLine label="Total time">
              {formatDuration(durations.total) ?? 'Timing unavailable'}
            </ReceiptLine>
            <Divider />
            <ReceiptLine label="Total">$0</ReceiptLine>
          </Stack>
        </Paper>

        <Paper component="form" withBorder p="md" onSubmit={saveNote}>
          <Stack gap="sm">
            <Textarea
              label="Optional note"
              description="You can edit this note later."
              value={note}
              onChange={(event) => {
                setNote(event.currentTarget.value);
                setNoteNotice('');
              }}
              maxLength={500}
              autosize
              minRows={2}
            />
            {noteError && <Alert color="red" role="alert">{noteError}</Alert>}
            {noteNotice && <Text size="sm" c="green" role="status">{noteNotice}</Text>}
            <Group justify="flex-end">
              <Button type="submit" variant="light" color="#795332" loading={saving} disabled={!noteIsDirty}>
                Save note
              </Button>
            </Group>
          </Stack>
        </Paper>
        {completionError && <Alert color="red" role="alert">{completionError}</Alert>}
      </Stack>

      <footer className="order-footer">
        <Container size="xs">
          <Button type="button" fullWidth color="#795332" loading={completing} disabled={completing} onClick={onComplete}>
            Make new order
          </Button>
        </Container>
      </footer>
    </>
  );
}
