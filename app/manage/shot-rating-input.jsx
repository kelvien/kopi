import { Button, Group, Slider, Stack, Text } from '@mantine/core';
import { shotScoreLabel, shotScoreResult } from './grind-size';

const marks = Array.from({ length: 11 }, (_, index) => ({ value: index - 5 }));
const ratingKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

export default function ShotRatingInput({ value, setValue, disabled, title = 'Shot quality', clearable = false }) {
  const label = value === null ? 'Not rated' : shotScoreLabel(value);

  function selectCenter() {
    if (!disabled) setValue((current) => current ?? 0);
  }

  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>{title}</Text>
      <Text size="sm" c="dimmed">
        Choose how far the shot is from Good. Each step from the middle recommends that many grind steps.
      </Text>
      <Group justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed">-5 Much too fast</Text>
        <Text size="xs" fw={600}>{label}</Text>
        <Text size="xs" c="dimmed">+5 Much too slow</Text>
      </Group>
      <Slider
        min={-5}
        max={5}
        step={1}
        value={value ?? 0}
        marks={marks}
        thumbLabel="Shot quality"
        thumbValueText={label}
        disabled={disabled}
        onPointerDown={selectCenter}
        onKeyDown={(event) => {
          if (ratingKeys.includes(event.key)) selectCenter();
        }}
        onChange={setValue}
      />
      {clearable && value !== null && (
        <Button
          type="button"
          size="compact-xs"
          variant="subtle"
          color="#795332"
          disabled={disabled}
          style={{ alignSelf: 'flex-start' }}
          onClick={() => setValue(null)}
        >
          Clear rating
        </Button>
      )}
      {value !== null && value !== 0 && (
        <Text size="sm" c="dimmed">
          Suggested adjustment: {Math.abs(value)} step{Math.abs(value) === 1 ? '' : 's'}{' '}
          {shotScoreResult(value) === 'too-fast' ? 'finer' : 'coarser'}.
        </Text>
      )}
    </Stack>
  );
}
