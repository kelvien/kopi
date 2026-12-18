'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Anchor, Badge, Button, Card, Checkbox, Group, Loader, Modal, SegmentedControl, Select, Stack, Switch, TagsInput, Text, TextInput, Title } from '@mantine/core';
import { beanColors } from '../../api/src/bean-colors.js';
import {
  addAdminPhone,
  createAdminBean,
  createAdminCreamer,
  createAdminGrinder,
  fetchAdminMenu,
  removeAdminPhone,
  selectAdminGrinder,
  setAdminBeanArchived,
  setAdminCreamerArchived,
  setAdminCurrentBean,
  setAdminCreamerAvailability,
  setAdminHalfCaffBlend,
  setAdminHalfCaffBlendArchived,
  updateAdminBean,
  updateAdminCreamer,
  updateAdminPhone,
  updateAdminShopSettings,
} from '../api-client';

const coffeeBrown = '#795332';
const openingDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const emptyBean = { name: '', url: '', country: '', color: '', caffeine: '', initialGrindSize: '', subtext: [] };
const subtextSuggestions = [
  'Light roast', 'Medium roast', 'Dark roast',
  'Nutty', 'Chocolatey', 'Caramel', 'Fruity', 'Berry', 'Citrus', 'Floral', 'Honey', 'Earthy', 'Spicy', 'Smoky',
];
const maxSubtextItems = 6;
// Text added without a comma keypress (autofill, dictation, blur) can still contain commas.
const cleanSubtext = (items) => items
  .flatMap((item) => item.split(','))
  .map((item) => item.trim())
  .filter((item, index, all) => item && all.findIndex((other) => other.toLowerCase() === item.toLowerCase()) === index);
const emptyFlavor = { flavor: '', manufacturer: '', available: false };
const caffeineTypes = [
  { value: 'caffeinated', label: 'Caffeinated' },
  { value: 'decaf', label: 'Decaf' },
];
// Each bean has one grind size for its own drinks; half-caff grind sizes belong to a blend of two beans.
// Beans saved before types existed count as caffeinated until an admin picks a type.
const typeOf = (bean) => bean.caffeine ?? 'caffeinated';
const flavorName = (flavor) => `${flavor.flavor} (${flavor.manufacturer})`;
const blendKey = (blend) => `${blend.caffeinatedBeanId}:${blend.decafBeanId}`;

const toDraft = (bean) => Object.fromEntries(Object.keys(emptyBean).map((key) => [
  key,
  Array.isArray(emptyBean[key]) ? (Array.isArray(bean[key]) ? bean[key] : []) : bean[key] == null ? '' : String(bean[key]),
]));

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
        <TextInput label="Country of origin (optional)" description="Leave blank to hide the passport stamp." maxLength={60} {...field('country')} />
        <Select
          label="Card color (optional)"
          placeholder="Random soft color"
          data={beanColors}
          value={draft.color || null}
          onChange={(color) => setDraft((current) => ({ ...current, color: color ?? '' }))}
          clearable
          clearButtonProps={{ 'aria-label': 'Use a random soft color' }}
          renderOption={({ option }) => (
            <Group gap="xs"><span className="bean-color-swatch" data-palette={option.value} aria-hidden="true" />{option.label}</Group>
          )}
        />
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
        <TagsInput
          label="Subtext (optional)"
          description={`Pick or type up to ${maxSubtextItems}, such as Medium roast or Nutty. Customers see them when choosing beans.`}
          data={subtextSuggestions}
          maxTags={maxSubtextItems}
          maxLength={30}
          splitChars={[',']}
          acceptValueOnBlur
          clearable
          value={draft.subtext}
          onChange={(value) => setDraft((current) => ({ ...current, subtext: cleanSubtext(value) }))}
        />
        <TextInput
          label="Initial grind size (optional)"
          description="Starting point when there is no Good shot in grind history."
          maxLength={40}
          {...field('initialGrindSize')}
        />
        <Group gap="xs">
          <Button type="submit" size="xs" color={coffeeBrown} loading={busy} disabled={!draft.caffeine}>{submitLabel}</Button>
          {onCancel && <Button size="xs" variant="subtle" color="gray" onClick={onCancel}>Cancel</Button>}
        </Group>
      </Stack>
    </form>
  );
}

function FlavorForm({ initial, submitLabel, onSubmit, onCancel }) {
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
        <TextInput label="Creamer flavor" required maxLength={120} disabled={busy} {...field('flavor')} />
        <TextInput label="Manufacturer" required maxLength={120} disabled={busy} {...field('manufacturer')} />
        <Switch label="Available" checked={draft.available} disabled={busy} onChange={(event) => {
          const { checked } = event.currentTarget;
          setDraft((current) => ({ ...current, available: checked }));
        }} />
        <Group gap="xs">
          <Button type="submit" size="xs" color={coffeeBrown} loading={busy}>{submitLabel}</Button>
          {onCancel && <Button size="xs" variant="subtle" color="gray" disabled={busy} onClick={onCancel}>Cancel</Button>}
        </Group>
      </Stack>
    </form>
  );
}

function MenuArchive({
  title, items, itemName, onRestore, busyId, disabled,
  description = 'Restoring an item does not put it back on the customer menu.',
}) {
  if (!items.length) return null;
  return (
    <Stack gap="xs">
      <Title order={3}>{title}</Title>
      <Text size="sm" c="dimmed">{description}</Text>
      {items.map((item) => (
        <Card key={item.id} withBorder padding="sm">
          <Group justify="space-between">
            <Text>{itemName(item)}</Text>
            <Button size="xs" variant="default" disabled={disabled} loading={busyId === item.id} onClick={() => onRestore(item)}>
              Restore
            </Button>
          </Group>
        </Card>
      ))}
    </Stack>
  );
}

// One caffeinated + decaf pair and the grind size for mixing them.
function BlendRow({ caffeinated, decaf, initialGrindSize, current, onSave, onArchive, archiving, disabled }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    if (await onSave(text.trim())) setEditing(false);
    setBusy(false);
  }

  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" wrap="nowrap" align="center">
        <Stack gap={2}>
          <Group gap="xs">
            <Text fw={600}>{caffeinated.name} + {decaf.name}</Text>
            {current && <Badge color="green" variant="light">Current</Badge>}
          </Group>
          {!editing && (
            <Text size="sm" c="dimmed">Initial grind size: {initialGrindSize == null ? 'not set' : <b>{initialGrindSize}</b>}</Text>
          )}
        </Stack>
        {editing ? (
          <form onSubmit={save}>
            <Group gap="xs" align="flex-end" wrap="nowrap">
              <TextInput
                label="Initial grind size (optional)"
                size="xs"
                maxLength={40}
                value={text}
                onChange={(event) => setText(event.currentTarget.value)}
                data-autofocus
              />
              <Button type="submit" size="xs" color={coffeeBrown} loading={busy} disabled={disabled}>Save</Button>
              <Button size="xs" variant="subtle" color="gray" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
            </Group>
          </form>
        ) : (
          <Group gap="xs" wrap="nowrap">
            <Button
              size="xs"
              variant="default"
              disabled={disabled}
              onClick={() => { setText(initialGrindSize == null ? '' : String(initialGrindSize)); setEditing(true); }}
            >
              {initialGrindSize == null ? 'Set grind' : 'Edit'}
            </Button>
            <Button size="xs" variant="default" loading={archiving} disabled={disabled} onClick={onArchive}>
              Archive
            </Button>
          </Group>
        )}
      </Group>
    </Card>
  );
}

// Picks a caffeinated and a decaf bean that don't have a blend yet, plus the grind size for mixing them.
function AddBlendForm({ caffeinatedBeans, decafBeans, hasBlend, onAdd }) {
  const [selectedCaffeinatedId, setSelectedCaffeinatedId] = useState(null);
  const [selectedDecafId, setSelectedDecafId] = useState(null);
  const [initialGrindSize, setInitialGrindSize] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedBeanId = (beans, id) => {
    if (beans.length === 1) return beans[0].id;
    return beans.find((bean) => bean.id === id)?.id ?? null;
  };
  const caffeinatedBeanId = selectedBeanId(caffeinatedBeans, selectedCaffeinatedId);
  const decafBeanId = selectedBeanId(decafBeans, selectedDecafId);
  const exists = caffeinatedBeanId && decafBeanId && hasBlend(caffeinatedBeanId, decafBeanId);
  const canSubmit = caffeinatedBeanId && decafBeanId && !exists;

  async function submit(event) {
    event.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    if (await onAdd(caffeinatedBeanId, decafBeanId, initialGrindSize.trim())) {
      setSelectedCaffeinatedId(null);
      setSelectedDecafId(null);
      setInitialGrindSize('');
    }
    setBusy(false);
  }

  const options = (beans) => beans.map((bean) => ({ value: bean.id, label: bean.name }));
  return (
    <form onSubmit={submit}>
      <Stack gap="xs">
        <Select
          label="Caffeinated bean"
          placeholder="Choose a bean"
          data={options(caffeinatedBeans)}
          value={caffeinatedBeanId}
          onChange={setSelectedCaffeinatedId}
          readOnly={caffeinatedBeans.length === 1}
          allowDeselect={false}
        />
        <Select
          label="Decaf bean"
          placeholder="Choose a bean"
          data={options(decafBeans)}
          value={decafBeanId}
          onChange={setSelectedDecafId}
          readOnly={decafBeans.length === 1}
          allowDeselect={false}
        />
        <TextInput
          label="Initial grind size (optional)"
          description="Starting point for this pair when there is no Good shot in grind history."
          maxLength={40}
          value={initialGrindSize}
          onChange={(event) => setInitialGrindSize(event.currentTarget.value)}
        />
        {exists && <Text size="xs" c="red">That pair already has a blend. Edit it above.</Text>}
        <Group gap="xs">
          <Button
            type="submit"
            size="xs"
            color={coffeeBrown}
            loading={busy}
            disabled={!canSubmit}
          >
            Add blend
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ShopHours({ shop, busy, onSave }) {
  const [draft, setDraft] = useState(null);
  const schedule = draft ?? shop.schedule;
  const edit = (changes) => setDraft({ ...schedule, ...changes });

  async function saveHours(event) {
    event.preventDefault();
    if (await onSave({ schedule })) setDraft(null);
  }

  return (
    <Card withBorder padding="md">
      <Stack gap="sm">
        <Switch
          label="Shop open"
          description="Turn off to close immediately. Customers can still choose to order for later."
          checked={shop.open}
          disabled={busy}
          onChange={(event) => onSave({ open: event.currentTarget.checked })}
        />
        <form onSubmit={saveHours}>
          <Stack gap="sm">
            <Switch
              label="Use scheduled hours"
              description="When off, the shop is always open while Shop open is on."
              checked={schedule.enabled}
              disabled={busy}
              onChange={(event) => edit({ enabled: event.currentTarget.checked })}
            />
            <Text size="sm" c="dimmed">Time zone: Eastern Time ({shop.timeZone})</Text>
            <Checkbox.Group
              label="Opening days"
              value={schedule.days.map(String)}
              onChange={(days) => edit({ days: days.map(Number) })}
            >
              <Group gap="sm" mt="xs">
                {openingDays.map((day, index) => (
                  <Checkbox key={day} label={day} value={String(index)} disabled={busy} />
                ))}
              </Group>
            </Checkbox.Group>
            <Group gap="sm">
              <TextInput label="Opens at" type="time" required value={schedule.opensAt} disabled={busy}
                onChange={(event) => edit({ opensAt: event.currentTarget.value })} />
              <TextInput label="Closes at" type="time" required value={schedule.closesAt} disabled={busy}
                onChange={(event) => edit({ closesAt: event.currentTarget.value })} />
            </Group>
            <Text size="sm" c="dimmed">A closing time earlier than opening time means the shop closes the next day.</Text>
            <Group>
              <Button type="submit" color={coffeeBrown} disabled={!draft || busy}>Save hours</Button>
            </Group>
          </Stack>
        </form>
      </Stack>
    </Card>
  );
}

// section is 'barista' (shop hours), 'menu' (coffee beans), 'flavors', or 'customers'.
export default function MenuManager({ section, admin, onUnauthorized }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [switching, setSwitching] = useState(null);
  const [savingShop, setSavingShop] = useState(false);
  const [changingGrinder, setChangingGrinder] = useState(false);
  const [grinderName, setGrinderName] = useState('');
  const [phoneDraft, setPhoneDraft] = useState({ phone: '', name: '', isAdmin: false });
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [editingPhone, setEditingPhone] = useState(null);
  const [nameDraft, setNameDraft] = useState('');
  const [isAdminDraft, setIsAdminDraft] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const pendingConfirmation = useRef(null);

  useEffect(() => () => {
    pendingConfirmation.current?.(false);
    pendingConfirmation.current = null;
  }, []);

  function requestConfirmation(details) {
    if (pendingConfirmation.current) return Promise.resolve(false);
    return new Promise((resolve) => {
      pendingConfirmation.current = resolve;
      setConfirmation(details);
    });
  }

  function finishConfirmation(confirmed) {
    const resolve = pendingConfirmation.current;
    pendingConfirmation.current = null;
    setConfirmation(null);
    resolve?.(confirmed);
  }

  function confirmMenuRemoval(name, { archive = false, onMenu = true, lastOption = '' } = {}) {
    return requestConfirmation({
      title: archive ? `Archive ${name}?` : `Take ${name} off the customer menu?`,
      label: archive ? 'Archive' : 'Take off menu',
      description: archive
        ? `${onMenu ? 'Customers will no longer be able to select it. ' : ''}You can restore it later from the archive.`
        : 'Customers will no longer be able to select it. You can add it back later.',
      warning: lastOption,
    });
  }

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
    run(async () => setMenu(await fetchAdminMenu(admin, controller.signal)));
    return () => controller.abort();
  }, [admin, run]);

  const addBean = (draft) => run(async () => {
    const grinderId = menu.activeGrinderId;
    const bean = await createAdminBean(admin, { ...draft, grinderId });
    setMenu((current) => current.activeGrinderId !== grinderId ? current
      : { ...current, beans: [...current.beans, bean].sort((a, b) => a.name.localeCompare(b.name)) });
  });

  async function changeGrinder(update) {
    setChangingGrinder(true);
    const ok = await run(async () => {
      setMenu(await update());
      setEditing(null);
    });
    setChangingGrinder(false);
    return ok;
  }

  const saveBean = (id, draft) => run(async () => {
    const grinderId = menu.activeGrinderId;
    const bean = await updateAdminBean(admin, id, { ...draft, grinderId });
    setMenu((current) => current.activeGrinderId !== grinderId ? current
      : { ...current, beans: current.beans.map((item) => (item.id === id ? bean : item)) });
    setEditing(null);
  });

  const storeFlavor = (flavor) => {
    setMenu((current) => ({
      ...current,
      flavors: [...current.flavors.filter((item) => item.id !== flavor.id), flavor]
        .sort((a, b) => a.flavor.localeCompare(b.flavor) || a.manufacturer.localeCompare(b.manufacturer)),
    }));
  };

  async function changeMenuItem(id, action, archive = false) {
    setSwitching({ id, archive });
    await run(action);
    setSwitching(null);
  }

  const lastFlavorWarning = () => menu.flavors.filter((flavor) => flavor.available).length === 1
    ? 'This will leave no creamer flavors available.'
    : '';

  async function saveFlavor(flavor, draft) {
    if (flavor?.available && !draft.available
      && !await confirmMenuRemoval(flavorName(flavor), { lastOption: lastFlavorWarning() })) return false;
    return run(async () => {
      storeFlavor(flavor ? await updateAdminCreamer(admin, flavor.id, draft) : await createAdminCreamer(admin, draft));
      setEditing(null);
    });
  }

  async function toggleFlavor(flavor, available) {
    if (!available && !await confirmMenuRemoval(flavorName(flavor), { lastOption: lastFlavorWarning() })) return;
    return changeMenuItem(flavor.id, async () => {
      storeFlavor(await setAdminCreamerAvailability(admin, flavor.id, available));
    });
  }

  async function archiveFlavor(flavor, archived) {
    if (archived && !await confirmMenuRemoval(flavorName(flavor), {
      archive: true, onMenu: flavor.available, lastOption: flavor.available ? lastFlavorWarning() : '',
    })) return;
    return changeMenuItem(flavor.id, async () => {
      storeFlavor(await setAdminCreamerArchived(admin, flavor.id, archived));
    }, true);
  }

  async function saveShop(changes) {
    setSavingShop(true);
    const saved = await run(async () => {
      const shop = await updateAdminShopSettings(admin, changes);
      setMenu((current) => ({ ...current, shop }));
    });
    setSavingShop(false);
    return saved;
  }

  const lastBeanWarning = (type) => menu.currentBeanIds[type].length === 1
    ? `This will leave no ${type} beans listed on the menu.`
    : '';

  async function setCurrent(bean, selected) {
    const type = typeOf(bean);
    if (!selected && !await confirmMenuRemoval(bean.name, { lastOption: lastBeanWarning(type) })) return;
    return changeMenuItem(bean.id, async () => {
      const currentBeanIds = await setAdminCurrentBean(admin, type, bean.id, selected);
      setMenu((current) => ({ ...current, currentBeanIds }));
    });
  }

  async function archiveBean(bean, archived) {
    const type = typeOf(bean);
    const onMenu = menu.currentBeanIds[type].includes(bean.id);
    if (archived && !await confirmMenuRemoval(bean.name, {
      archive: true, onMenu, lastOption: onMenu ? lastBeanWarning(type) : '',
    })) return;
    return changeMenuItem(bean.id, async () => {
      const { currentBeanIds, archivedBeanIds } = await setAdminBeanArchived(admin, bean.id, archived);
      setMenu((current) => ({ ...current, currentBeanIds, archivedBeanIds }));
    }, true);
  }

  async function addPhone(event) {
    event.preventDefault();
    setPhoneBusy(true);
    const ok = await run(async () => {
      const phones = await addAdminPhone(admin, phoneDraft.phone, phoneDraft.name, phoneDraft.isAdmin);
      setMenu((current) => ({ ...current, phones }));
    });
    if (ok) setPhoneDraft({ phone: '', name: '', isAdmin: false });
    setPhoneBusy(false);
  }

  async function removePhone(phone) {
    if (!await requestConfirmation({ title: `Remove ${phone} from the allow-list?`, label: 'Remove' })) return;
    setRemoving(phone);
    await run(async () => {
      const phones = await removeAdminPhone(admin, phone);
      setMenu((current) => ({ ...current, phones }));
    });
    setRemoving(null);
  }

  async function savePhone(event) {
    event.preventDefault();
    setPhoneBusy(true);
    const ok = await run(async () => {
      const phones = await updateAdminPhone(admin, editingPhone, nameDraft, isAdminDraft);
      setMenu((current) => ({ ...current, phones }));
    });
    if (ok) setEditingPhone(null);
    setPhoneBusy(false);
  }

  const saveBlend = (caffeinatedBeanId, decafBeanId, initialGrindSize) => run(async () => {
    const grinderId = menu.activeGrinderId;
    const blend = await setAdminHalfCaffBlend(admin, caffeinatedBeanId, decafBeanId, initialGrindSize || null, grinderId);
    setMenu((current) => current.activeGrinderId !== grinderId ? current : ({
      ...current,
      blends: [
        ...current.blends.filter((item) => item.caffeinatedBeanId !== caffeinatedBeanId || item.decafBeanId !== decafBeanId),
        blend,
      ],
    }));
  });

  const nameOf = (id) => menu?.beans.find((bean) => bean.id === id)?.name ?? id;
  const blendName = (blend) => `${nameOf(blend.caffeinatedBeanId)} + ${nameOf(blend.decafBeanId)}`;
  const isCurrentBlend = (blend) => !blend.archived
    && menu.currentBeanIds.caffeinated.includes(blend.caffeinatedBeanId)
    && menu.currentBeanIds.decaf.includes(blend.decafBeanId);
  async function archiveBlend(blend, archived) {
    const { caffeinatedBeanId, decafBeanId } = blend;
    const key = blendKey(blend);
    const onMenu = isCurrentBlend(blend);
    if (archived && !await confirmMenuRemoval(`${blendName(blend)} blend`, {
      archive: true,
      onMenu,
      lastOption: onMenu && menu.blends.filter(isCurrentBlend).length === 1
        ? 'This will leave no half-caff blends available.' : '',
    })) return;
    return changeMenuItem(key, async () => {
      const result = await setAdminHalfCaffBlendArchived(admin, caffeinatedBeanId, decafBeanId, archived);
      setMenu((current) => ({
        ...current,
        blends: current.blends.map((item) => blendKey(item) === key ? { ...item, archived: result.archived } : item),
      }));
    }, true);
  }

  if (!menu) return error ? <Alert color="red" role="alert">{error}</Alert> : <Loader color={coffeeBrown} />;

  const archivedIds = new Set(menu.archivedBeanIds);
  const beans = menu.beans.filter((bean) => !archivedIds.has(bean.id));
  const flavors = menu.flavors.filter((flavor) => !flavor.archived);

  return (
    <Stack gap="lg">
      {error && <Alert color="red" role="alert">{error}</Alert>}
      <Modal opened={confirmation !== null} onClose={() => finishConfirmation(false)} title={confirmation?.title} centered>
        <Stack gap="md">
          {confirmation?.description && <Text>{confirmation.description}</Text>}
          {confirmation?.warning && <Alert color="yellow">{confirmation.warning}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" data-autofocus onClick={() => finishConfirmation(false)}>Cancel</Button>
            <Button color="red" onClick={() => finishConfirmation(true)}>{confirmation?.label}</Button>
          </Group>
        </Stack>
      </Modal>

      {section === 'barista' && (
        <Stack gap="sm">
          <Title order={2}>Shop hours</Title>
          <ShopHours shop={menu.shop} busy={savingShop} onSave={saveShop} />
        </Stack>
      )}

      {section === 'flavors' && (
        <Stack gap="sm">
          <Title order={2}>Creamer flavors</Title>
          <Text size="sm">Only available flavors appear in customer options. Multiple flavors can be available.</Text>
          {flavors.length === 0 && <Text c="dimmed">No unarchived flavors. Add or restore one below.</Text>}
          {flavors.map((flavor) => (
            <Card key={flavor.id} withBorder padding="md">
              {editing === flavor.id ? (
                <FlavorForm initial={flavor} submitLabel="Save" onSubmit={(draft) => saveFlavor(flavor, draft)} onCancel={() => setEditing(null)} />
              ) : (
                <Group justify="space-between" align="center">
                  <Text fw={600}>{flavorName(flavor)}</Text>
                  <Group gap="xs">
                    <Switch
                      label="Available"
                      aria-label={`${flavorName(flavor)} available`}
                      checked={flavor.available}
                      disabled={switching !== null}
                      onChange={(event) => toggleFlavor(flavor, event.currentTarget.checked)}
                    />
                    <Button size="xs" variant="default" disabled={switching !== null} onClick={() => setEditing(flavor.id)}>Edit</Button>
                    <Button
                      size="xs"
                      variant="default"
                      disabled={switching !== null}
                      loading={switching?.id === flavor.id && switching.archive}
                      onClick={() => archiveFlavor(flavor, true)}
                    >
                      Archive
                    </Button>
                  </Group>
                </Group>
              )}
            </Card>
          ))}
          <Card withBorder padding="md">
            <Stack gap="xs">
              <Text fw={600}>Add a flavor</Text>
              <FlavorForm initial={emptyFlavor} submitLabel="Add flavor" onSubmit={(draft) => saveFlavor(null, draft)} />
            </Stack>
          </Card>
          <MenuArchive
            title="Archived flavors"
            items={menu.flavors.filter((flavor) => flavor.archived)}
            itemName={flavorName}
            onRestore={(flavor) => archiveFlavor(flavor, false)}
            busyId={switching?.id}
            disabled={switching !== null}
          />
        </Stack>
      )}

      {section === 'menu' && (
        <Stack gap="sm">
          <Title order={2}>Coffee beans</Title>
          <Card withBorder padding="md">
            <Stack gap="xs">
              <Select
                label="Active grinder"
                description="New preparations use this grinder's history and starting sizes. Orders already being prepared keep their grinder."
                data={menu.profiles?.map(({ id, name }) => ({ value: id, label: name }))}
                value={menu.activeGrinderId ?? null}
                allowDeselect={false}
                disabled={changingGrinder || switching !== null || !menu.profiles}
                onChange={(id) => {
                  if (id && id !== menu.activeGrinderId) changeGrinder(() => selectAdminGrinder(admin, id));
                }}
              />
              <form onSubmit={async (event) => {
                event.preventDefault();
                if (grinderName.trim() && !changingGrinder && switching === null && await changeGrinder(() => createAdminGrinder(admin, grinderName.trim()))) {
                  setGrinderName('');
                }
              }}>
                <Group gap="xs" align="flex-end">
                  <TextInput
                    label="New grinder profile"
                    placeholder="e.g. Encore or Niche after calibration"
                    maxLength={60}
                    value={grinderName}
                    onChange={(event) => setGrinderName(event.currentTarget.value)}
                    disabled={changingGrinder || !menu.profiles}
                  />
                  <Button type="submit" variant="default" loading={changingGrinder} disabled={switching !== null || !grinderName.trim() || !menu.profiles}>
                    Add &amp; use grinder
                  </Button>
                </Group>
              </form>
            </Stack>
          </Card>
          <Text size="sm">
            Current caffeinated: <b>{menu.currentBeanIds.caffeinated.map(nameOf).join(', ') || 'none'}</b>
            {' · '}
            Current decaf: <b>{menu.currentBeanIds.decaf.map(nameOf).join(', ') || 'none'}</b>
          </Text>
          {beans.length === 0 && <Text c="dimmed">No unarchived beans. Add or restore one below.</Text>}
          {beans.map((bean) => {
            const type = typeOf(bean);
            const current = menu.currentBeanIds[type].includes(bean.id);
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
                  <Group justify="space-between" align="flex-start">
                    <Stack gap={2}>
                      <Group gap="xs">
                        {bean.url ? <Anchor href={bean.url} target="_blank" rel="noreferrer" fw={600}>{bean.name}</Anchor> : <Text fw={600}>{bean.name}</Text>}
                        {bean.caffeine
                          ? <Badge color={type === 'decaf' ? 'grape' : 'orange'} variant="outline">{type === 'decaf' ? 'Decaf' : 'Caffeinated'}</Badge>
                          : <Badge color="yellow" variant="light">Choose a type</Badge>}
                        {current && <Badge color="green" variant="light">Current</Badge>}
                      </Group>
                      {bean.subtext?.length > 0 && (
                        <Text size="sm" c="dimmed">{bean.subtext.join(' · ')}</Text>
                      )}
                      <Text size="sm" c="dimmed">
                        Initial grind size: {bean.initialGrindSize ?? 'not set'}
                      </Text>
                    </Stack>
                    <Group gap="xs">
                      <Button
                        size="xs"
                        color={coffeeBrown}
                        variant={current ? 'light' : 'filled'}
                        loading={switching?.id === bean.id && !switching.archive}
                        disabled={switching !== null || changingGrinder}
                        onClick={() => setCurrent(bean, !current)}
                      >
                        {current ? 'Take off menu' : 'Add to menu'}
                      </Button>
                      <Button size="xs" variant="default" disabled={switching !== null} onClick={() => setEditing(bean.id)}>Edit</Button>
                      <Button
                        size="xs"
                        variant="default"
                        disabled={switching !== null || changingGrinder}
                        loading={switching?.id === bean.id && switching.archive}
                        onClick={() => archiveBean(bean, true)}
                      >
                        Archive
                      </Button>
                    </Group>
                  </Group>
                )}
              </Card>
            );
          })}
          <Card withBorder padding="md">
            <Stack gap="xs">
              <Text fw={600}>Add a bean</Text>
              <BeanForm key={menu.activeGrinderId} initial={emptyBean} submitLabel="Add bean" onSubmit={addBean} />
            </Stack>
          </Card>
          <MenuArchive
            title="Archived beans"
            items={menu.beans.filter((bean) => archivedIds.has(bean.id))}
            itemName={(bean) => bean.name}
            onRestore={(bean) => archiveBean(bean, false)}
            busyId={switching?.id}
            disabled={switching !== null || changingGrinder}
          />

          <Title order={2} mt="md">Half-caff blends</Title>
          <Text size="sm" c="dimmed">
            Each half-caff pair has an initial grind size for the active grinder. Choose the actual grind when you start preparing.
          </Text>
          {(() => {
            const caffeinatedBeans = beans.filter((bean) => bean.caffeine === 'caffeinated');
            const decafBeans = beans.filter((bean) => bean.caffeine === 'decaf');
            const beanOf = (id) => menu.beans.find((bean) => bean.id === id) ?? { id, name: id };
            const hasBlend = (c, d) => menu.blends.some((blend) => blend.caffeinatedBeanId === c && blend.decafBeanId === d);
            // The current pair comes first, then by bean names.
            const blends = menu.blends.filter((blend) => !blend.archived).sort((a, b) => Number(isCurrentBlend(b)) - Number(isCurrentBlend(a))
              || beanOf(a.caffeinatedBeanId).name.localeCompare(beanOf(b.caffeinatedBeanId).name)
              || beanOf(a.decafBeanId).name.localeCompare(beanOf(b.decafBeanId).name));
            const currentMissing = menu.currentBeanIds.caffeinated.flatMap((caffeinatedId) =>
              menu.currentBeanIds.decaf
                .filter((decafId) => !hasBlend(caffeinatedId, decafId))
                .map((decafId) => `${nameOf(caffeinatedId)} + ${nameOf(decafId)}`));
            return (
              <>
                {blends.length === 0 && <Text c="dimmed">No unarchived blends. Add or restore one below.</Text>}
                {currentMissing.length > 0 && (
                  <Alert color="yellow">
                    These current bean pairs have no saved blend, so they have no initial grind size: {currentMissing.join('; ')}.
                  </Alert>
                )}
                {blends.map((blend) => (
                  <BlendRow
                    key={`${menu.activeGrinderId}:${blendKey(blend)}`}
                    caffeinated={beanOf(blend.caffeinatedBeanId)}
                    decaf={beanOf(blend.decafBeanId)}
                    current={isCurrentBlend(blend)}
                    initialGrindSize={blend.initialGrindSize}
                    onSave={(size) => saveBlend(blend.caffeinatedBeanId, blend.decafBeanId, size)}
                    onArchive={() => archiveBlend(blend, true)}
                    archiving={switching?.id === blendKey(blend)}
                    disabled={switching !== null || changingGrinder}
                  />
                ))}
                <Card withBorder padding="md">
                  <Stack gap="xs">
                    <Text fw={600}>Add a blend</Text>
                    {caffeinatedBeans.length > 0 && decafBeans.length > 0 ? (
                      <AddBlendForm
                        key={menu.activeGrinderId}
                        caffeinatedBeans={caffeinatedBeans}
                        decafBeans={decafBeans}
                        hasBlend={hasBlend}
                        onAdd={saveBlend}
                      />
                    ) : (
                      <Text c="dimmed" size="sm">Add at least one caffeinated and one decaf bean first. Beans marked &quot;Choose a type&quot; need a type assigned before blending.</Text>
                    )}
                  </Stack>
                </Card>
                <MenuArchive
                  title="Archived half-caff blends"
                  items={menu.blends.filter((blend) => blend.archived).map((blend) => ({ ...blend, id: blendKey(blend) }))}
                  itemName={blendName}
                  onRestore={(blend) => archiveBlend(blend, false)}
                  busyId={switching?.id}
                  disabled={switching !== null || changingGrinder}
                  description="Restoring a blend puts it back on the customer menu if both beans are on the menu."
                />
              </>
            );
          })()}
        </Stack>

      )}

      {section === 'customers' && (
        <Stack gap="sm">
          <Title order={2}>Allowed phone numbers</Title>
          {menu.phones.length === 0 && <Text c="dimmed">No phone numbers are allowed yet.</Text>}
          {menu.phones.map(({ phone, name, isAdmin }) => (
            <Group key={phone} justify="space-between" wrap="nowrap">
              {editingPhone === phone ? (
                <form onSubmit={savePhone}>
                  <Text size="sm">{phone}</Text>
                  <Group align="flex-end" gap="xs">
                    <TextInput
                      label="Name"
                      description="3 to 80 characters"
                      required
                      minLength={3}
                      maxLength={80}
                      value={nameDraft}
                      onChange={(event) => setNameDraft(event.currentTarget.value)}
                    />
                    <Switch
                      label="Administrator access"
                      checked={isAdminDraft}
                      onChange={(event) => setIsAdminDraft(event.currentTarget.checked)}
                    />
                    <Button type="submit" size="xs" color={coffeeBrown} loading={phoneBusy}>Save</Button>
                    <Button size="xs" variant="subtle" disabled={phoneBusy} onClick={() => setEditingPhone(null)}>Cancel</Button>
                  </Group>
                </form>
              ) : (
                <>
                  <Text>
                    {name || <Text span c="dimmed">(no name)</Text>} · {phone}
                    {isAdmin && <Badge ml="xs" color={coffeeBrown}>Admin</Badge>}
                  </Text>
                  <Group gap="xs" wrap="nowrap">
                    <Button
                      size="xs"
                      variant="default"
                      disabled={phoneBusy}
                      onClick={() => {
                        setEditingPhone(phone);
                        setNameDraft(name);
                        setIsAdminDraft(isAdmin);
                      }}
                    >
                      Edit
                    </Button>
                    <Button size="xs" variant="light" color="red" disabled={phoneBusy} loading={removing === phone} onClick={() => removePhone(phone)}>
                      Remove
                    </Button>
                  </Group>
                </>
              )}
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
                description="3 to 80 characters"
                required
                minLength={3}
                maxLength={80}
                value={phoneDraft.name}
                onChange={(event) => {
                  const { value } = event.currentTarget;
                  setPhoneDraft((current) => ({ ...current, name: value }));
                }}
              />
              <Switch
                label="Administrator access"
                checked={phoneDraft.isAdmin}
                onChange={(event) => {
                  const isAdmin = event.currentTarget.checked;
                  setPhoneDraft((current) => ({ ...current, isAdmin }));
                }}
              />
              <Button type="submit" color={coffeeBrown} loading={phoneBusy} disabled={editingPhone !== null}>Add</Button>
            </Group>
          </form>
        </Stack>
      )}
    </Stack>
  );
}
