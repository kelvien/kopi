import { useEffect, useState } from 'react';
import { Alert, Stack, Table, Text } from '@mantine/core';
import { fetchAdminGrindHistory } from '../api-client';
import { shotResultLabels } from './ready-photo';
import { suggestGrindAdjustment } from './grind-size';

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

const seconds = (value) => `${Number(value.toFixed(1))}s`;

function AdjustmentGuide({ records }) {
  const suggestion = suggestGrindAdjustment(records);
  if (suggestion.reason === 'no-times') {
    return <Text size="sm" c="dimmed">Record shot times when marking orders Ready to see how many grind steps to adjust.</Text>;
  }
  if (suggestion.reason === 'no-good-time') {
    return <Text size="sm" c="dimmed">Record the shot time of a Good shot to set a target time for grind suggestions.</Text>;
  }
  const { latest, targetSeconds } = suggestion;
  const latestText = `The latest timed shot ran ${seconds(latest.shotSeconds)} at grind ${latest.grindSize}; Good shots average ${seconds(targetSeconds)}.`;
  if (suggestion.reason === 'on-target') {
    return <Text size="sm" c="dimmed">{latestText} No grind change needed.</Text>;
  }
  if (suggestion.reason) {
    return (
      <Text size="sm" c="dimmed">
        {latestText} Record shot times at different grind sizes to estimate how far to adjust.
      </Text>
    );
  }
  const { steps, secondsPerStep, grindSize } = suggestion;
  return (
    <Alert color="blue" title={`Suggested grind: ${grindSize} (${steps > 0 ? 'up' : 'down'} ${Math.abs(steps)})`}>
      <Text size="sm">
        {latestText} Recent shots change about {seconds(Math.abs(secondsPerStep))} per grind step,
        so {steps > 0 ? 'increase' : 'decrease'} by {Math.abs(steps)}.
      </Text>
    </Alert>
  );
}

export default function GrindHistory({ history, error }) {
  if (error) return <Alert color="red" role="alert">Could not load grind history: {error}</Alert>;
  if (!history) return <Text size="sm" c="dimmed" role="status">Loading grind history...</Text>;
  const records = history.recent;

  return (
    <Stack gap="xs">
      <Text size="sm" c="dimmed">Grinder profile: {history.grinder.name}</Text>
      {history.lastGood ? (
        <Alert color="green" title={`Latest Good grind: ${history.lastGood.grindSize}`}>
          <Text size="sm">
            Latest Good shot from another order with this grinder and bean or exact blend,
            recorded {new Date(history.lastGood.at).toLocaleString()}.
          </Text>
        </Alert>
      ) : records.length > 0 && (
        <Text size="sm" c="dimmed">
          No Good shot recorded for this grinder and bean or blend yet.
        </Text>
      )}
      {records.length > 0 ? (
        <>
          <AdjustmentGuide records={records} />
          <Text size="sm" fw={600}>Recent grind results</Text>
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Grind</Table.Th>
                <Table.Th>Result</Table.Th>
                <Table.Th>Time</Table.Th>
                <Table.Th>Recorded</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {records.map((record, index) => (
                <Table.Tr key={`${record.at}-${index}`}>
                  <Table.Td>{record.grindSize}</Table.Td>
                  <Table.Td>{shotResultLabels[record.result] ?? 'Not rated'}</Table.Td>
                  <Table.Td>{record.shotSeconds != null ? seconds(record.shotSeconds) : '—'}</Table.Td>
                  <Table.Td>{new Date(record.at).toLocaleString()}</Table.Td>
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
