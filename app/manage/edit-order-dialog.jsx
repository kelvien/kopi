'use client';

import { useEffect, useState } from 'react';
import {
  Alert, Button, Checkbox, Group, Modal, NativeSelect, SegmentedControl, Stack, Text,
} from '@mantine/core';
import {
  apiConfigured, fetchAvailableCreamers, fetchCurrentBeans, updateAdminOrderDetails,
} from '../api-client';
import { availableLevels, beanChoices, beansOfType, withRandomBeanColors } from '../bean-options';
import BeanPicker from '../bean-picker';
import { creamerLabel } from '../creamer-options';
import { coffeeBrown } from './order-actions';

const coffeeOptions = [
  { value: 'latte', label: 'Latte' },
  { value: 'cortado', label: 'Cortado' },
];
const caffeineOptions = [
  { label: 'Decaf', value: '0' },
  { label: '50%', value: '1' },
  { label: '100%', value: '2' },
];

export default function EditOrderDialog({ admin, order, saving, error, onClose, onSave }) {
  const [beans, setBeans] = useState(null);
  const [flavors, setFlavors] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [coffee, setCoffee] = useState(order.coffee);
  const [caffeine, setCaffeine] = useState(order.caffeine);
  const [beanSelection, setBeanSelection] = useState(() => Object.fromEntries(
    order.beans.filter((bean) => bean.id).map((bean) => [bean.type, bean.id]),
  ));
  const [withCreamer, setWithCreamer] = useState(Boolean(order.creamer));
  const [creamerFlavor, setCreamerFlavor] = useState(order.creamer?.flavor ?? '');
  const [creamerAmount, setCreamerAmount] = useState(order.creamer?.amount ?? 50);
  const availableCaffeine = availableLevels(beans);
  const { options: beanOptions, selected: selectedBean } = beanChoices(beans, caffeine, beanSelection);
  const requiredBeanTypes = caffeine === 0 ? ['decaf'] : caffeine === 1 ? ['caffeinated', 'decaf'] : ['caffeinated'];
  const needsBeanChoice = beans && requiredBeanTypes.every((type) => beansOfType(beans, type).length > 0);
  const hasBeanChoice = !needsBeanChoice || Boolean(selectedBean);
  const currentFlavorAvailable = flavors?.some(({ id }) => id === order.creamer?.flavor);
  const flavorOptions = [
    ...(order.creamer?.flavor && flavors && !currentFlavorAvailable
      ? [{ value: order.creamer.flavor, label: `${order.creamer.name ?? 'Current flavor'} (unavailable)`, disabled: true }]
      : []),
    ...(flavors ?? []).map((flavor) => ({ value: flavor.id, label: creamerLabel(flavor) })),
  ];
  const canSave = apiConfigured && !saving && !loadError && beans && flavors
    && hasBeanChoice && (!withCreamer || Boolean(creamerFlavor));

  useEffect(() => {
    if (!apiConfigured) return undefined;
    const controller = new AbortController();
    Promise.all([fetchCurrentBeans(controller.signal), fetchAvailableCreamers(controller.signal)]).then(([currentBeans, availableFlavors]) => {
      if (controller.signal.aborted) return;
      const coloredBeans = withRandomBeanColors(currentBeans);
      setBeans(coloredBeans);
      setFlavors(availableFlavors);
      setCaffeine((current) => {
        const levels = availableLevels(coloredBeans);
        return levels.includes(current) ? current : levels[0];
      });
      setBeanSelection((current) => Object.fromEntries(['caffeinated', 'decaf'].map((type) => {
        const options = beansOfType(currentBeans, type);
        const id = options.some((bean) => bean.id === current[type]) ? current[type] : options[0]?.id ?? '';
        return [type, id];
      })));
      setCreamerFlavor((current) => current || availableFlavors[0]?.id || '');
    }).catch((loadFailure) => {
      if (loadFailure.name !== 'AbortError' && !controller.signal.aborted) setLoadError(loadFailure.message);
    });
    return () => controller.abort();
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (!canSave) return;
    await onSave({
      from: order.status,
      coffee,
      caffeine,
      beanIds: selectedBean?.beanIds ?? {},
      creamer: withCreamer ? { flavor: creamerFlavor, amount: creamerAmount } : null,
    });
  }

  return (
    <Modal
      opened
      centered
      title={`Edit ${order.number ? `order ${order.number}` : 'order'}`}
      onClose={saving ? () => {} : onClose}
      closeOnEscape={!saving}
      closeOnClickOutside={!saving}
      withCloseButton={!saving}
      size="sm"
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          {(loadError || error) && <Alert color="red" role="alert">{loadError || error}</Alert>}
          {!beans && !loadError && <Text size="sm" c="dimmed" role="status">Loading today&apos;s menu...</Text>}
          <SegmentedControl
            aria-label="Coffee type"
            color={coffeeBrown}
            data={coffeeOptions}
            value={coffee}
            onChange={setCoffee}
            disabled={!beans || saving}
            fullWidth
          />
          <Stack gap="xs">
            <Text size="sm" fw={500}>Caffeine level</Text>
            <SegmentedControl
              aria-label="Caffeine level"
              color={coffeeBrown}
              data={caffeineOptions.filter(({ value }) => availableCaffeine.includes(Number(value)))}
              value={String(caffeine)}
              onChange={(value) => setCaffeine(Number(value))}
              disabled={!beans || saving}
              fullWidth
            />
          </Stack>
          {beans && (
            needsBeanChoice ? (
              <BeanPicker
                key={caffeine}
                options={beanOptions}
                selected={selectedBean}
                heading={caffeine === 1 ? 'Blended coffee beans' : 'Coffee beans'}
                disabled={saving}
                onSelect={(beanIds) => setBeanSelection((current) => ({ ...current, ...beanIds }))}
              />
            ) : (
              <Text size="sm" c="dimmed">No beans are available for this caffeine level.</Text>
            )
          )}
          <Stack gap="xs">
            <Checkbox
              label="Make it sweet?"
              checked={withCreamer}
              onChange={(event) => setWithCreamer(event.currentTarget.checked)}
              disabled={!flavors || saving}
            />
            {withCreamer && (
              <>
                <NativeSelect
                  label="Flavor"
                  data={[{ value: '', label: 'Choose a flavor', disabled: true }, ...flavorOptions]}
                  value={creamerFlavor}
                  onChange={(event) => setCreamerFlavor(event.currentTarget.value)}
                  disabled={!flavors || saving}
                  required
                />
                <NativeSelect
                  label="Sweetness level"
                  data={[25, 50, 75, 100].map((amount) => ({ value: String(amount), label: `${amount}%` }))}
                  value={String(creamerAmount)}
                  onChange={(event) => setCreamerAmount(Number(event.currentTarget.value))}
                  disabled={saving}
                />
              </>
            )}
          </Stack>
          <Group justify="flex-end">
            <Button type="button" variant="subtle" color="gray" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" color={coffeeBrown} loading={saving} disabled={!canSave}>Save order</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
