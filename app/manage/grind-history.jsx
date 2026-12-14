import { useEffect, useState } from 'react';
import { Alert, Button, Stack, Table, Text } from '@mantine/core';
import { fetchAdminGrindHistory } from '../api-client';
import { shotResultLabels } from './ready-photo';

const coffeeBrown = '#795332';

export function useGrindHistory(admin, orderId, onUnauthorized) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminGrindHistory(admin, orderId, controller.signal).then((value) => {
      if (!controller.signal.aborted) {
        if (!Array.isArray(value.recent) || !value.grinder?.id) {
          setError('The API needs the latest grind-history update. Update the API and reopen this dialog.');
          return;
        }
        setHistory(value);
      }
    }, (loadError) => {
      if (controller.signal.aborted) return;
      if (loadError.status === 401) onUnauthorized();
      else setError(loadError.message);
    });
    return () => controller.abort();
  }, [admin, orderId, onUnauthorized]);

  return { history, error };
}

export default function GrindHistory({ history, error, onSelect, saving }) {
  if (error) return <Alert color="red" role="alert">Could not load grind history: {error}</Alert>;
  if (!history) return <Text size="sm" c="dimmed" role="status">Loading grind history...</Text>;
  const trials = history.recent;

  return (
    <Stack gap="xs">
      <Text size="sm" c="dimmed">Grinder profile: {history.grinder.name}</Text>
      {history.lastGood ? (
        <Alert color="green" title={`Suggested grind: ${history.lastGood.grindSize}`}>
          <Stack gap="xs">
            <Text size="sm">
              Based on the latest Good shot from another order with this grinder and bean or exact blend,
              recorded {new Date(history.lastGood.at).toLocaleString()}.
            </Text>
            {onSelect && (
              <Button
                type="button"
                size="xs"
                variant="light"
                color={coffeeBrown}
                disabled={saving}
                loading={saving}
                style={{ alignSelf: 'flex-start' }}
                onClick={() => onSelect(String(history.lastGood.grindSize))}
              >
                Use suggested grind
              </Button>
            )}
          </Stack>
        </Alert>
      ) : trials.length > 0 && (
        <Text size="sm" c="dimmed">
          No proven grind suggestion yet. Record a Good shot with this grinder and bean or blend to get a suggestion.
        </Text>
      )}
      {trials.length > 0 ? (
        <>
          <Text size="sm" fw={600}>Recent grind results</Text>
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Grind</Table.Th>
                <Table.Th>Result</Table.Th>
                <Table.Th>Recorded</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {trials.map((trial, index) => (
                <Table.Tr key={`${trial.at}-${index}`}>
                  <Table.Td>{trial.grindSize}</Table.Td>
                  <Table.Td>{shotResultLabels[trial.result] ?? 'Not rated'}</Table.Td>
                  <Table.Td>{new Date(trial.at).toLocaleString()}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </>
      ) : !history.lastGood && (
        <Text size="sm" c="dimmed">
          No grind results for this grinder and bean or blend yet. Mark an order Ready to record the grind used.
        </Text>
      )}
    </Stack>
  );
}
