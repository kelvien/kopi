'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Anchor, Badge, Button, Card, Group, Loader, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core';
import {
  addAdminPhone,
  createAdminBean,
  fetchAdminMenu,
  removeAdminPhone,
  setAdminCurrentBean,
  updateAdminBean,
} from '../api-client';

const coffeeBrown = '#795332';
const emptyBean = { name: '', url: '', caffeine: '', fullCaffGrindSize: '', halfCaffGrindSize: '', decafGrindSize: '' };
const caffeineTypes = [
  { value: 'caffeinated', label: 'Caffeinated' },
  { value: 'decaf', label: 'Decaf' },
];
// Each bean type only keeps the grind sizes for drinks it goes into.
const grindFields = {
  caffeinated: [['fullCaffGrindSize', '100% grind'], ['halfCaffGrindSize', '50% grind']],
  decaf: [['decafGrindSize', 'Decaf grind'], ['halfCaffGrindSize', '50% grind']],
};
// Beans saved before types existed count as caffeinated until an admin picks a type.
const typeOf = (bean) => bean.caffeine ?? 'caffeinated';

const toDraft = (bean) => Object.fromEntries(Object.keys(emptyBean).map((key) => [key, bean[key] == null ? '' : String(bean[key])]));

function BeanForm({ initial, submitLabel, onSubmit, onCancel }) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const field = (key) => ({
    value: draft[key],
    onChange: (event) => {
      const { value } = event.currentTarget;
      setDraft((current) => ({ ...current, [key]: value }));
    },
  });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      if (await onSubmit(draft)) setDraft(initial);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <Stack gap="xs">
        <TextInput label="Name" required maxLength={120} {...field('name')} />
        <TextInput label="Link (https://, optional)" type="url" {...field('url')} />
        <Stack gap={4}>
          <Text size="sm" fw={500}>Type</Text>
          <SegmentedControl
            data={caffeineTypes}
            value={draft.caffeine || null}
            onChange={(value) => setDraft((current) => ({ ...current, caffeine: value }))}
            aria-label="Bean type"
          />
          {!draft.caffeine && <Text size="xs" c="dimmed">Choose caffeinated or decaf.</Text>}
        </Stack>
        {draft.caffeine && (
          <Group grow gap="xs">
            {grindFields[draft.caffeine].map(([key, label]) => <TextInput key={key} label={label} maxLength={40} {...field(key)} />)}
          </Group>
        )}
        <Group gap="xs">
          <Button type="submit" size="xs" color={coffeeBrown} loading={busy} disabled={!draft.caffeine}>{submitLabel}</Button>
          {onCancel && <Button size="xs" variant="subtle" color="gray" onClick={onCancel}>Cancel</Button>}
        </Group>
      </Stack>
    </form>
  );
}

// section is 'menu' (coffee beans) or 'customers' (allowed phone numbers).
export default function MenuManager({ section, passcode, onUnauthorized }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [switching, setSwitching] = useState(null);
  const [phoneDraft, setPhoneDraft] = useState({ phone: '', name: '' });
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [removing, setRemoving] = useState(null);

  // Runs an API call, reporting errors; returns whether it succeeded.
  const run = useCallback(async (action) => {
    setError('');
    try {
      await action();
      return true;
    } catch (actionError) {
      if (actionError.name === 'AbortError') return false;
      if (actionError.status === 401) onUnauthorized(actionError.message);
      else setError(actionError.message);
      return false;
    }
  }, [onUnauthorized]);

  useEffect(() => {
    const controller = new AbortController();
    run(async () => setMenu(await fetchAdminMenu(passcode, controller.signal)));
    return () => controller.abort();
  }, [passcode, run]);

  const addBean = (draft) => run(async () => {
    const bean = await createAdminBean(passcode, draft);
    setMenu((current) => ({ ...current, beans: [...current.beans, bean].sort((a, b) => a.name.localeCompare(b.name)) }));
  });

  const saveBean = (id, draft) => run(async () => {
    const bean = await updateAdminBean(passcode, id, draft);
    setMenu((current) => ({ ...current, beans: current.beans.map((item) => (item.id === id ? bean : item)) }));
    setEditing(null);
  });

  // Puts a bean on today's menu for its type, or takes it off (beanId null).
  async function setCurrent(caffeine, beanId, busyId) {
    setSwitching(busyId);
    await run(async () => {
      const currentBeanIds = await setAdminCurrentBean(passcode, caffeine, beanId);
      setMenu((current) => ({ ...current, currentBeanIds }));
    });
    setSwitching(null);
  }

  async function addPhone(event) {
    event.preventDefault();
    setPhoneBusy(true);
    const ok = await run(async () => {
      const phones = await addAdminPhone(passcode, phoneDraft.phone, phoneDraft.name);
      setMenu((current) => ({ ...current, phones }));
    });
    if (ok) setPhoneDraft({ phone: '', name: '' });
    setPhoneBusy(false);
  }

  async function removePhone(phone) {
    if (!window.confirm(`Remove ${phone} from the allow-list?`)) return;
    setRemoving(phone);
    await run(async () => {
      const phones = await removeAdminPhone(passcode, phone);
      setMenu((current) => ({ ...current, phones }));
    });
    setRemoving(null);
  }

  const nameOf = (id) => menu?.beans.find((bean) => bean.id === id)?.name ?? id;

  if (!menu) return error ? <Alert color="red" role="alert">{error}</Alert> : <Loader color={coffeeBrown} />;

  return (
    <Stack gap="lg">
      {error && <Alert color="red" role="alert">{error}</Alert>}

      {section === 'menu' && (
        <Stack gap="sm">
          <Title order={2}>Coffee beans</Title>
          <Text size="sm">
            Current caffeinated: <b>{menu.currentBeanIds.caffeinated ? nameOf(menu.currentBeanIds.caffeinated) : 'none'}</b>
            {' · '}
            Current decaf: <b>{menu.currentBeanIds.decaf ? nameOf(menu.currentBeanIds.decaf) : 'none'}</b>
          </Text>
          {menu.beans.length === 0 && <Text c="dimmed">No beans yet. Add one below.</Text>}
          {menu.beans.map((bean) => {
            const type = typeOf(bean);
            const current = menu.currentBeanIds[type] === bean.id;
            return (
              <Card key={bean.id} withBorder padding="md">
                {editing === bean.id ? (
                  <BeanForm
                    initial={toDraft(bean)}
                    submitLabel="Save"
                    onSubmit={(draft) => saveBean(bean.id, draft)}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <Group justify="space-between" align="flex-start" wrap="nowrap">
                    <Stack gap={2}>
                      <Group gap="xs">
                        {bean.url ? <Anchor href={bean.url} target="_blank" rel="noreferrer" fw={600}>{bean.name}</Anchor> : <Text fw={600}>{bean.name}</Text>}
                        {bean.caffeine
                          ? <Badge color={type === 'decaf' ? 'grape' : 'orange'} variant="outline">{type === 'decaf' ? 'Decaf' : 'Caffeinated'}</Badge>
                          : <Badge color="yellow" variant="light">Choose a type</Badge>}
                        {current && <Badge color="green" variant="light">Current</Badge>}
                      </Group>
                      <Text size="sm" c="dimmed">
                        {grindFields[type].map(([key, label]) => `${label} ${bean[key] ?? '—'}`).join(' · ')}
                      </Text>
                    </Stack>
                    <Group gap="xs" wrap="nowrap">
                      <Button
                        size="xs"
                        color={coffeeBrown}
                        variant={current ? 'light' : 'filled'}
                        loading={switching === bean.id}
                        disabled={switching !== null}
                        onClick={() => setCurrent(type, current ? null : bean.id, bean.id)}
                      >
                        {current ? 'Take off menu' : `Make current ${type === 'decaf' ? 'decaf' : 'caffeinated'}`}
                      </Button>
                      <Button size="xs" variant="default" onClick={() => setEditing(bean.id)}>Edit</Button>
                    </Group>
                  </Group>
                )}
              </Card>
            );
          })}
          <Card withBorder padding="md">
            <Stack gap="xs">
              <Text fw={600}>Add a bean</Text>
              <BeanForm initial={emptyBean} submitLabel="Add bean" onSubmit={addBean} />
            </Stack>
          </Card>
        </Stack>

      )}

      {section === 'customers' && (
        <Stack gap="sm">
          <Title order={2}>Allowed phone numbers</Title>
          {menu.phones.length === 0 && <Text c="dimmed">No phone numbers are allowed yet.</Text>}
          {menu.phones.map(({ phone, name }) => (
            <Group key={phone} justify="space-between" wrap="nowrap">
              <Text>{name || <Text span c="dimmed">(no name)</Text>} · {phone}</Text>
              <Button size="xs" variant="light" color="red" loading={removing === phone} onClick={() => removePhone(phone)}>
                Remove
              </Button>
            </Group>
          ))}
          <form onSubmit={addPhone}>
            <Group align="flex-end" gap="xs">
              <TextInput
                label="Phone"
                placeholder="+12345678900"
                type="tel"
                required
                value={phoneDraft.phone}
                onChange={(event) => {
                  const { value } = event.currentTarget;
                  setPhoneDraft((current) => ({ ...current, phone: value }));
                }}
              />
              <TextInput
                label="Name"
                maxLength={80}
                value={phoneDraft.name}
                onChange={(event) => {
                  const { value } = event.currentTarget;
                  setPhoneDraft((current) => ({ ...current, name: value }));
                }}
              />
              <Button type="submit" color={coffeeBrown} loading={phoneBusy}>Add</Button>
            </Group>
          </form>
        </Stack>
      )}
    </Stack>
  );
}
