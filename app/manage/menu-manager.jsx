'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Anchor, Badge, Button, Card, Group, Loader, Select, Stack, Text, TextInput, Title } from '@mantine/core';
import {
  addAdminPhone,
  createAdminBean,
  fetchAdminMenu,
  removeAdminPhone,
  setAdminCurrentBean,
  updateAdminBean,
} from '../api-client';

const coffeeBrown = '#795332';
const emptyBean = { name: '', url: '', decafBeanTypeId: '', fullCaffGrindSize: '', halfCaffGrindSize: '', decafGrindSize: '' };
const grindFields = [
  ['fullCaffGrindSize', '100% grind'],
  ['halfCaffGrindSize', '50% grind'],
  ['decafGrindSize', 'Decaf grind'],
];

const toDraft = (bean) => Object.fromEntries(Object.keys(emptyBean).map((key) => [key, bean[key] == null ? '' : String(bean[key])]));

function BeanForm({ initial, submitLabel, onSubmit, onCancel, decafOptions }) {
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
        <Select
          label="Half caff is mixed with (decaf bean)"
          placeholder="None"
          clearable
          data={decafOptions}
          value={draft.decafBeanTypeId || null}
          onChange={(value) => setDraft((current) => ({ ...current, decafBeanTypeId: value ?? '' }))}
        />
        <Group grow gap="xs">
          {grindFields.map(([key, label]) => <TextInput key={key} label={label} maxLength={40} {...field(key)} />)}
        </Group>
        <Group gap="xs">
          <Button type="submit" size="xs" color={coffeeBrown} loading={busy}>{submitLabel}</Button>
          {onCancel && <Button size="xs" variant="subtle" color="gray" onClick={onCancel}>Cancel</Button>}
        </Group>
      </Stack>
    </form>
  );
}

export default function MenuManager({ passcode, onUnauthorized }) {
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

  async function makeCurrent(id) {
    setSwitching(id);
    await run(async () => {
      const currentBeanId = await setAdminCurrentBean(passcode, id);
      setMenu((current) => ({ ...current, currentBeanId }));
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
  const decafOptions = (excludeId) => (menu?.beans ?? [])
    .filter((bean) => bean.id !== excludeId)
    .map((bean) => ({ value: bean.id, label: bean.name }));

  if (!menu) return error ? <Alert color="red" role="alert">{error}</Alert> : <Loader color={coffeeBrown} />;

  return (
    <Stack gap="lg">
      {error && <Alert color="red" role="alert">{error}</Alert>}

      <Stack gap="sm">
        <Title order={2}>Coffee beans</Title>
        {menu.beans.length === 0 && <Text c="dimmed">No beans yet. Add one below.</Text>}
        {menu.beans.map((bean) => {
          const current = bean.id === menu.currentBeanId;
          return (
            <Card key={bean.id} withBorder padding="md">
              {editing === bean.id ? (
                <BeanForm
                  initial={toDraft(bean)}
                  submitLabel="Save"
                  decafOptions={decafOptions(bean.id)}
                  onSubmit={(draft) => saveBean(bean.id, draft)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <Group justify="space-between" align="flex-start" wrap="nowrap">
                  <Stack gap={2}>
                    <Group gap="xs">
                      {bean.url ? <Anchor href={bean.url} target="_blank" rel="noreferrer" fw={600}>{bean.name}</Anchor> : <Text fw={600}>{bean.name}</Text>}
                      {current && <Badge color="green" variant="light">Current</Badge>}
                    </Group>
                    {bean.decafBeanTypeId && <Text size="sm">Half caff mixed with {nameOf(bean.decafBeanTypeId)}</Text>}
                    <Text size="sm" c="dimmed">
                      {grindFields.map(([key, label]) => `${label} ${bean[key] ?? '—'}`).join(' · ')}
                    </Text>
                  </Stack>
                  <Group gap="xs" wrap="nowrap">
                    {!current && (
                      <Button size="xs" color={coffeeBrown} loading={switching === bean.id} disabled={switching !== null} onClick={() => makeCurrent(bean.id)}>
                        Make current
                      </Button>
                    )}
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
            <BeanForm initial={emptyBean} submitLabel="Add bean" onSubmit={addBean} decafOptions={decafOptions(null)} />
          </Stack>
        </Card>
      </Stack>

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
    </Stack>
  );
}
