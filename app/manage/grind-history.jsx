import { useEffect, useState } from 'react';
import { Alert, Stack, Table, Text } from '@mantine/core';
import { fetchAdminGrindHistory } from '../api-client';
import {
  shotResultLabels, shotScoreLabel, shotScoreResult, stepRuleOfThumb, suggestFromResults, suggestFromScore, suggestGrindAdjustment,
} from './grind-size';

export function useGrindHistory(admin, orderId, onUnauthorized) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminGrindHistory(admin, orderId, controller.signal).then((value) => {
      if (!controller.signal.aborted) {
        if (!Array.isArray(value.recent) || !Array.isArray(value.profiles) || !value.grinder?.id) {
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
const resultText = { good: 'Good', 'too-fast': 'too fast', 'too-slow': 'too slow' };
const fixText = { 'too-fast': 'finer', 'too-slow': 'coarser' };
const direction = (steps) => `${steps > 0 ? 'up' : 'down'} ${Math.abs(steps)}`;

export function AdjustmentGuide({ records, lastGood }) {
  const scored = suggestFromScore(records, lastGood);
  if (scored.reason === 'good') {
    return (
      <Alert color="green" title={`Good shot at grind ${scored.latest.grindSize}`}>
        <Text size="sm">The slider was set to Good. Keep this grind.</Text>
      </Alert>
    );
  }
  if (scored.latest) {
    const result = shotScoreResult(scored.score);
    const adjustment = `${scored.steps} step${scored.steps === 1 ? '' : 's'} ${result === 'too-fast' ? 'finer' : 'coarser'}`;
    if (scored.grindSize !== undefined) {
      return (
        <Alert color="blue" title={`Suggested grind: ${scored.grindSize} (${scored.sizeSteps > 0 ? 'up' : 'down'} ${Math.abs(scored.sizeSteps)})`}>
          <Text size="sm">
            Rated {shotScoreLabel(scored.score)} at grind {scored.latest.grindSize}. Adjust {adjustment};
            {' '}past grind results show which numeric direction moves this grinder {result === 'too-fast' ? 'finer' : 'coarser'}.
          </Text>
        </Alert>
      );
    }
    return (
      <Alert color="blue" title={`Suggested adjustment: ${adjustment}`}>
        <Text size="sm">
          Rated {shotScoreLabel(scored.score)} at grind {scored.latest.grindSize}. The grinder’s numeric direction
          isn’t established yet; the suggestion is physical steps, not a target grind number.
        </Text>
      </Alert>
    );
  }

  const suggestion = suggestGrindAdjustment(records);
  const rated = suggestFromResults(records, lastGood);
  if (suggestion.steps && !(rated.latest?.at > suggestion.latest.at)) {
    const { latest, targetSeconds, steps, secondsPerStep, grindSize } = suggestion;
    return (
      <Alert color="blue" title={`Suggested grind: ${grindSize} (${direction(steps)})`}>
        <Text size="sm">
          The latest timed shot ran {seconds(latest.shotSeconds)} at grind {latest.grindSize}; Good shots average {seconds(targetSeconds)}.
          Recent shots change about {seconds(Math.abs(secondsPerStep))} per grind step,
          so {steps > 0 ? 'increase' : 'decrease'} by {Math.abs(steps)}.
        </Text>
      </Alert>
    );
  }
  if (rated.latest && rated.reason !== 'good') {
    const { latest, other } = rated;
    const latestText = `Grind ${latest.grindSize} was ${resultText[latest.result]}`;
    if (rated.steps) {
      return (
        <Alert color="blue" title={`Suggested grind: ${rated.grindSize} (${direction(rated.steps)})`}>
          <Text size="sm">
            {rated.basis === 'good'
              ? `${latestText} and grind ${other.grindSize} was Good, so go back to ${other.grindSize}.`
              : `${latestText} and grind ${other.grindSize} was ${resultText[other.result]}, so the right grind is between them.`}
            {' '}Record shot times for a more precise suggestion.
          </Text>
        </Alert>
      );
    }
    return (
      <Alert color="yellow" title={`Grind ${fixText[latest.result]}`}>
        <Text size="sm">
          {rated.reason === 'between'
            ? `${latestText} and grind ${other.grindSize} was ${resultText[other.result]}, so the right grind is between them. Try a half step toward ${other.grindSize} if your grinder allows it.`
            : `${latestText}, so grind ${fixText[latest.result]}. ${stepRuleOfThumb} Rate and time the next shot so grind history can narrow it down.`}
        </Text>
      </Alert>
    );
  }
  return (
    <>
      {lastGood && (
        <Alert color="green" title={`Latest Good grind: ${lastGood.grindSize}`}>
          <Text size="sm">
            Latest Good shot from another order with this grinder and bean or exact blend,
            recorded {new Date(lastGood.at).toLocaleString()}.
          </Text>
        </Alert>
      )}
      {records.length > 0 && <AdjustmentNotes suggestion={suggestion} rated={rated} />}
    </>
  );
}

function AdjustmentNotes({ suggestion, rated }) {
  if (rated.reason === 'good' && !(suggestion.latest?.at > rated.latest.at)) {
    return <Text size="sm" c="dimmed">The latest rated shot at grind {rated.latest.grindSize} was Good. Keep that grind.</Text>;
  }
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
  return (
    <Text size="sm" c="dimmed">
      {latestText} Record shot times at different grind sizes to estimate how far to adjust.
    </Text>
  );
}

export default function GrindHistory({ history, error, showProfile = true, showGuide = true }) {
  if (error) return <Alert color="red" role="alert">Could not load grind history: {error}</Alert>;
  if (!history) return <Text size="sm" c="dimmed" role="status">Loading grind history...</Text>;
  const { recent: records, lastGood } = history;

  return (
    <Stack gap="xs">
      {showProfile && <Text size="sm" c="dimmed">Grinder profile: {history.grinder.name}</Text>}
      {showGuide && <AdjustmentGuide records={records} lastGood={lastGood} />}
      {!lastGood && records.length > 0 && (
        <Text size="sm" c="dimmed">
          No Good shot recorded for this grinder and bean or blend yet.
        </Text>
      )}
      {records.length > 0 ? (
        <>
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
                  <Table.Td>
                    {record.shotScore != null
                      ? shotScoreLabel(record.shotScore)
                      : shotResultLabels[record.result] ?? 'Not rated'}
                  </Table.Td>
                  <Table.Td>{record.shotSeconds != null ? seconds(record.shotSeconds) : '—'}</Table.Td>
                  <Table.Td>{new Date(record.at).toLocaleString()}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </>
      ) : !lastGood && (
        <Text size="sm" c="dimmed">
          No grind results for this grinder and bean or blend yet. Mark an order Ready to record the grind used.
        </Text>
      )}
    </Stack>
  );
}
