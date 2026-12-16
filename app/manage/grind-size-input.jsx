import { useId } from 'react';
import { Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { adjustGrindSize } from './grind-size';

const coffeeBrown = '#795332';

export default function GrindSizeInput({ label = 'Grind size', description, value, onChange, disabled, required, autoFocus, latestGoodSize, finerStep, recommendedDirection }) {
  const id = useId();
  const guided = finerStep !== undefined;
  const adjustment = (step, direction, recommended) => {
    const next = adjustGrindSize(value, step);
    return (
      <Button
        key={step}
        type="button"
        size={recommended ? 'md' : guided ? 'sm' : 'compact-sm'}
        variant="light"
        color={coffeeBrown}
        disabled={disabled || next === null}
        aria-label={direction ? `${direction} ${step > 0 ? '+' : ''}${step}` : `${step > 0 ? 'Increase' : 'Decrease'} grind size by ${Math.abs(step)}`}
        onClick={() => onChange(next)}
      >
        {step > 0 ? '+' : ''}{step}
      </Button>
    );
  };

  const directionRow = (kind) => {
    const finer = kind === 'finer';
    const direction = finer ? 'Finer (slower)' : 'Coarser (faster)';
    const step = finer ? finerStep ?? -1 : -(finerStep ?? -1);
    const recommended = kind === recommendedDirection;
    return (
      <Group key={kind} gap="xs" wrap="nowrap" role="group" aria-label={direction}>
        <Text size="sm" fw={500} style={{ flex: 1 }}>{direction}</Text>
        {adjustment(step, direction, recommended)}
        {adjustment(step * 2, direction, recommended)}
      </Group>
    );
  };
  const directions = recommendedDirection === 'coarser' ? ['coarser', 'finer'] : ['finer', 'coarser'];

  return (
    <Stack gap={guided ? 'xs' : 4}>
      <Text component="label" htmlFor={id} size="sm" fw={500}>{label}</Text>
      <Group gap={4} wrap="nowrap">
        {!guided && [-2, -1].map((step) => adjustment(step))}
        <TextInput
          id={id}
          aria-label={label}
          required={required}
          maxLength={40}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
          data-autofocus={autoFocus || undefined}
          style={{ flex: 1, minWidth: 0 }}
        />
        {!guided && [1, 2].map((step) => adjustment(step))}
      </Group>
      {description && <Text size="xs" c="dimmed">{description}</Text>}
      {guided && (
        <>
          {directions.map(directionRow)}
          {finerStep === null && (
            <Text size="sm" c="dimmed">Assumes lower numbers are finer. Check your grinder’s dial.</Text>
          )}
        </>
      )}
      {value.trim() && adjustGrindSize(value, 1) === null && (
        <Text size="xs" c="dimmed">Enter a numeric size to use the adjustment buttons, or edit the setting manually.</Text>
      )}
      {latestGoodSize != null && (
        <Button
          type="button"
          size="compact-xs"
          variant="subtle"
          color={coffeeBrown}
          disabled={disabled}
          style={{ alignSelf: 'flex-start' }}
          onClick={() => onChange(String(latestGoodSize))}
        >
          Use latest Good size ({latestGoodSize})
        </Button>
      )}
    </Stack>
  );
}
