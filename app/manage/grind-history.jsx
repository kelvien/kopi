import { useEffect, useState } from 'react';
import { Alert, Button, Group, Stack, Table, Text } from '@mantine/core';
import { fetchAdminGrindHistory } from '../api-client';
import { shotResultLabels } from './ready-photo';

const coffeeBrown = '#795332';

export default function GrindHistory({ admin, orderId, onSelect, saving, onUnauthorized }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminGrindHistory(admin, orderId, controller.signal).then((value) => {
      if (!controller.signal.aborted) {
        if (!Array.isArray(value.recent)) {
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

  if (error) return <Alert color="red" role="alert">Could not load grind history: {error}</Alert>;
  if (!history) return <Text size="sm" c="dimmed" role="status">Loading grind history...</Text>;
  const trials = onSelect ? history.experiments : history.recent;

  return (
    <Stack gap="xs">
      {onSelect && history.lastGood && (
        <Group gap="xs">
          <Text size="sm"><b>Last good shot:</b> grind {history.lastGood.grindSize}</Text>
          <Button type="button" size="compact-xs" variant="subtle" color={coffeeBrown} disabled={saving}
            onClick={() => onSelect(String(history.lastGood.grindSize))}
          >
            Use this grind
          </Button>
        </Group>
      )}
      {trials.length > 0 ? (
        <>
          <Text size="sm" fw={600}>{onSelect ? 'Recent experiments' : 'Recent grind results'}</Text>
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
      ) : !(onSelect && history.lastGood) && (
        <Text size="sm" c="dimmed">
          No recorded grind results yet for this bean or blend. Record a shot result when marking an order Ready.
        </Text>
      )}
    </Stack>
  );
}
