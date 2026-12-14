'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, AppShell, Button, Checkbox, Container, Group, NativeSelect, Radio, ScrollArea, SegmentedControl, SimpleGrid, Slider, Stack, Text } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import {
  apiConfigured, fetchActiveOrders, fetchAvailableCreamers, fetchCurrentBeans, fetchShopStatus, submitOrder,
} from './api-client';
import { beanChoices, beansOfType } from './bean-options';
import { creamerLabel, selectedCreamerId } from './creamer-options';
import CoffeeOverlay, { brewingMessage, carryCoffeeOver, coffeeWaveDurationMs, runCoffeeWave } from './coffee-overlay';
import { rememberOrder } from './order-confirmation';

const coffeeBrown = '#795332';
const shopClosedMessage = 'Closed for now. The beans can wait.';
// Extra time the half-full wave stays up so the brewing message can be read.
const messageHoldMs = 400;

const coffeeOptions = [
  { value: 'latte', label: 'Latte', composition: '1 cup of milk + espresso' },
  { value: 'cortado', label: 'Cortado', composition: 'Half a cup of milk + espresso' },
];

const caffeineOptions = [
  { label: 'Decaf', valueText: 'Decaffeinated', emoji: '🙂' },
  { label: '50%', valueText: '50% caffeine', emoji: '😬' },
  { label: '100%', valueText: '100% caffeine', emoji: '🤪' },
];
const caffeineMarks = caffeineOptions.map((_, value) => ({ value }));
const allLevels = [0, 1, 2];

// Decaf needs a decaf bean, 100% a caffeinated bean, and 50% both. With no current beans, every level is open.
function availableLevels(beans) {
  const hasCaffeinated = beansOfType(beans, 'caffeinated').length > 0;
  const hasDecaf = beansOfType(beans, 'decaf').length > 0;
  if (!hasCaffeinated && !hasDecaf) return allLevels;
  return allLevels.filter((level) => (level === 2 || hasDecaf) && (level === 0 || hasCaffeinated));
}

function BeanName({ bean }) {
  return bean.url ? <a href={bean.url} target="_blank" rel="noreferrer">{bean.name}</a> : bean.name;
}

function subtextOf(bean) {
  return Array.isArray(bean?.subtext) ? bean.subtext.filter((item) => typeof item === 'string' && item) : [];
}

// A bean on one line, such as "Peru (Medium roast, Nutty)".
function BeanLine({ bean }) {
  const subtext = subtextOf(bean);
  return (
    <>
      <BeanName bean={bean} />
      {subtext.length > 0 && <Text span inherit c="dimmed"> ({subtext.join(', ')})</Text>}
    </>
  );
}

function BeanCard({ option, checked, disabled, onSelect }) {
  const subtext = option.parts.length === 1 ? subtextOf(option.parts[0]) : [];
  return (
    <Radio.Card
      className="bean-card"
      radius="md"
      name="coffee-beans"
      value={option.id}
      checked={checked}
      disabled={disabled}
      onClick={onSelect}
      aria-label={[option.name, ...subtext].join(', ')}
    >
      <Group wrap="nowrap" gap="sm" align="flex-start">
        <Radio.Indicator color={coffeeBrown} mt={1} />
        <span className="bean-card__body">
          <Text component="span" className="bean-card__name order-label">{option.name}</Text>
          {subtext.length > 0 && (
            <span className="bean-subtext">
              {subtext.map((item) => <span key={item} className="bean-subtext__item order-label">{item}</span>)}
            </span>
          )}
        </span>
      </Group>
    </Radio.Card>
  );
}

function BeanPicker({ options, selected, heading, disabled, onSelect }) {
  if (!selected) return null;
  const [bean, decaf] = selected.parts;
  if (options.length === 1) {
    return (
      <Text className="bean-origin order-label">
        <Text span inherit c="var(--mantine-color-text)">{heading}:</Text>{' '}
        {decaf ? <><BeanName bean={bean} /> + <BeanName bean={decaf} /></> : <BeanLine bean={bean} />}
      </Text>
    );
  }

  const cards = options.map((option) => (
    <BeanCard
      key={option.id}
      option={option}
      checked={option.id === selected.id}
      disabled={disabled}
      onSelect={() => onSelect(option.beanIds)}
    />
  ));
  const linkedBeans = selected.parts.filter((part) => part.url);
  return (
    <Stack gap="xs">
      <Text className="order-label">{heading}</Text>
      {options.length > 2 ? (
        <ScrollArea
          type="auto"
          scrollbars="x"
          offsetScrollbars="x"
          scrollbarSize={6}
          scrollFade="x"
          className="bean-scroller"
          classNames={{ viewport: 'bean-scroller__viewport' }}
        >
          <div role="radiogroup" aria-label={heading} className="bean-cards">{cards}</div>
        </ScrollArea>
      ) : (
        <SimpleGrid role="radiogroup" aria-label={heading} cols={{ base: 1, xs: 2 }} spacing="xs">{cards}</SimpleGrid>
      )}
      {decaf ? linkedBeans.length > 0 && (
        <Text className="order-label">
          Learn more: {linkedBeans.map((part, index) => (
            <span key={index}>{index > 0 && ' + '}<BeanName bean={part} /></span>
          ))}
        </Text>
      ) : bean.url && (
        <Text className="order-label">
          <a href={bean.url} target="_blank" rel="noreferrer">Learn more about your coffee beans</a>
        </Text>
      )}
    </Stack>
  );
}

const creamerAmounts = [
  { value: 25, emoji: '🍯🤏' },
  { value: 50, emoji: '🍯🍯🍯' },
  { value: 75, emoji: '🍯🍯🍯🍯🍯' },
  { value: 100, emoji: '🍯🍯🍯🍯🍯🍯🍯✨' },
];
const creamerMarks = creamerAmounts.map(({ value }) => ({ value }));

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 18) return 'Good Afternoon';
  return 'Good Evening';
}

function CoffeeIcon({ type, selected }) {
  const clipId = useId();
  const isLatte = type === 'latte';
  const cupPath = isLatte
    ? 'M7 8h16v12a5 5 0 0 1-5 5h-6a5 5 0 0 1-5-5V8Z'
    : 'M7 8h18l-3 17H10L7 8Z';

  return (
    <span className="coffee-icon-slot">
      <svg
        className={`coffee-icon${isLatte ? ' coffee-icon--latte' : ''}`}
        viewBox="0 8 32 19"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <clipPath id={clipId}>
            <path d={cupPath} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <g className="coffee-icon__liquid" data-filled={selected}>
            <path
              className="coffee-icon__wave"
              d="M-17 12q3-1.5 6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0V32h-60Z"
            />
          </g>
        </g>
        <path className="coffee-icon__outline" d={cupPath} />
        {isLatte && <path className="coffee-icon__outline" d="M23 11h1a4 4 0 0 1 0 8h-1" />}
        <path className="coffee-icon__outline" d="M6.5 27h19" />
      </svg>
    </span>
  );
}

function BeachMug() {
  const archId = useId();

  return (
    <svg width="300" viewBox="0 -50 260 228" style={{ maxWidth: '100%', height: 'auto' }} aria-hidden="true" focusable="false">
      <defs>
        <path id={archId} d="M13 25Q130-56 247 25" />
      </defs>
      <text fill="#183e31" fontFamily="Georgia, serif" fontSize="22" fontWeight="bold" letterSpacing="2">
        <textPath href={`#${archId}`} startOffset="50%" textAnchor="middle">KOPI BEACH CLUB</textPath>
      </text>
      <path d="M20 155c35-13 60-13 104-9 39 3 74-8 118 10-41 19-175 24-222-1Z" fill="#fff1d2" />
      <circle cx="207" cy="49" r="18" fill="#fff1d2" stroke="#2b5948" strokeWidth="2" />
      <g fill="none" stroke="#2b5948" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path className="beach-mug__wave" d="M191 87q7-4 14 0t14 0 14 0m-34 9q6-3 12 0t12 0" />
        <path className="beach-mug__wave beach-mug__wave--offset" d="M22 116q6-3 12 0t12 0" />
        <path d="M49 148l17-105" strokeWidth="3" />
        <path d="M20 75c10-20 27-32 46-32s36 20 38 40c-8-7-17-8-26-2-9-8-20-9-29-3-7-6-18-8-29-3Z" fill="#fff1d2" />
        <path d="M49 78c2-15 8-27 17-35 8 11 13 24 12 38-9-8-20-9-29-3Z" fill="#2b5948" />
        <path d="M34 157h9m11 7h15m145-4h13m-30 6h7M189 27l-5-5m25 1v-7m18 13 5-5" />
      </g>
      <g stroke="#183e31" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M86 164l37-48m56 21 22 25" fill="none" />
        <path d="M75 100l11-8 46 41 61 7 8 10-75-3Z" fill="#fff1d2" />
        <path d="M83 94l47 43 67 8" fill="none" stroke="#679080" strokeWidth="5" />
        <path d="M140 123q13 13 35 13m-18-17q11 11 30 10" fill="none" strokeWidth="6" />
        <path d="M184 126q8-10 14-7c5 2 4 7 0 11l-10 6q-8 2-8-3Zm-12 9q10-8 16-4c5 3 2 9-3 12l-12 3q-8 0-7-5Z" fill="#fff1d2" />
      </g>
      <g transform="rotate(-12 135 99)" stroke="#183e31" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M166 78c24-9 35 22 10 33l-13 4 2-10 8-3c14-6 10-21-5-15Z" fill="#fff1d2" />
        <path d="M97 70h75l-5 46c-2 16-62 16-64 0Z" fill="#fff1d2" />
        <ellipse cx="134.5" cy="70" rx="37.5" ry="12" fill="#fff1d2" />
        <ellipse cx="134.5" cy="72" rx="29" ry="6" fill="#183e31" stroke="none" />
        <path d="M122 72q10-6 21 0m-13 1q5-2 9 0" fill="none" stroke="#fff1d2" strokeWidth="1.5" />
        <path d="M127 57c-10-12 4-14 3-24 13 14-5 15 3 24m9-4c-4-8 6-10 6-16 7 9-4 12-3 16" fill="none" stroke="#2b5948" strokeWidth="2" />
        <path d="M100 88l9 1m20 1q5-4 10 0m20-1 12-2" fill="none" />
        <path d="M106 87q10-2 23 0l-2 8q-8 12-18 1Zm33 0q11-3 23-1l-2 9q-8 11-18 2Z" fill="#183e31" />
        <path d="M111 93l6-4m28 6 9-7" fill="none" stroke="#fff1d2" strokeWidth="2" />
        <path d="M124 108q9 6 19 0c-4 14-15 14-19 0Z" fill="#183e31" />
        <path d="M128 115q4-3 9-2" fill="none" stroke="#fff1d2" strokeWidth="2" />
        <path d="M157 109l6-3m-7 8 6-3m-7 8 6-3" fill="none" strokeWidth="1.5" />
        <path d="M105 109q-17 2-20-13" fill="none" strokeWidth="5" />
        <path d="M86 100c-6 0-10-5-9-9-4-4-1-7 3-5-1-6 5-7 7-2 3-4 8-1 5 4 6 1 5 6 0 7l-4 4Z" fill="#fff1d2" />
      </g>
      <g transform="rotate(8 226 137)" stroke="#183e31" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M239 123c14-4 15 13-1 15l1-5c8-1 8-7 0-5Z" fill="#fff1d2" />
        <path d="M210 120h31l-3 24c-1 8-23 8-25 0Z" fill="#fff1d2" />
        <ellipse cx="225.5" cy="120" rx="15.5" ry="5" fill="#fff1d2" />
        <path d="M216 120q10-4 19 0m-16 13v2m11-2v2m-11 5q6 7 11 0" fill="none" />
        <path d="M227 110c-6-4 5-6 2-12" fill="none" />
      </g>
      <path d="M92 16q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8m81 3q1 5 5 6-4 1-5 6-1-5-5-6 4-1 5-6"
        fill="#2b5948" />
    </svg>
  );
}

// passcode is the admin promo code from the phone cookie, or null.
export default function OrderApp({ phone, passcode, name }) {
  const router = useRouter();
  const [coffee, setCoffee] = useState('latte');
  const [caffeine, setCaffeine] = useState(2);
  const [withCreamer, setWithCreamer] = useState(false);
  const [creamerFlavor, setCreamerFlavor] = useState('');
  const [flavors, setFlavors] = useState([]);
  const [flavorsLoading, setFlavorsLoading] = useState(true);
  const [flavorsError, setFlavorsError] = useState('');
  const [creamerAmount, setCreamerAmount] = useState(50);
  const [orderStage, setOrderStage] = useState('idle');
  const [greeting, setGreeting] = useState('Good Morning');
  const [beans, setBeans] = useState(null);
  const [beanSelection, setBeanSelection] = useState({ caffeinated: '', decaf: '' });
  const [orderError, setOrderError] = useState('');
  const [shopOpen, setShopOpen] = useState(null);
  const [shopStatusError, setShopStatusError] = useState('');
  // The customer's own active order or uncompleted pickup receipt blocks another order.
  const [activeOrder, setActiveOrder] = useState(null);
  const pendingRequest = useRef(null);
  const submitting = useRef(false);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : coffeeWaveDurationMs;
  const selectedCoffee = coffeeOptions.find((option) => option.value === coffee);
  const selectedFlavor = selectedCreamerId(flavors, creamerFlavor);
  const flavorError = withCreamer && (flavorsLoading || flavorsError || !selectedFlavor) ? 'Choose an available flavor.' : undefined;
  const locked = orderStage !== 'idle';
  const levels = availableLevels(beans);
  const { options: beanOptions, selected: selectedBean } = beanChoices(beans, caffeine, beanSelection);

  useEffect(() => {
    setGreeting(getGreeting());
  }, []);

  const loadFlavors = useCallback(async (signal) => {
    setFlavorsLoading(true);
    setFlavorsError('');
    try {
      const available = await fetchAvailableCreamers(signal);
      if (!signal?.aborted) setFlavors(available);
    } catch (error) {
      if (error.name !== 'AbortError') setFlavorsError(error.message);
    } finally {
      if (!signal?.aborted) setFlavorsLoading(false);
    }
  }, []);

  const loadShopStatus = useCallback(async (signal) => {
    setShopStatusError('');
    try {
      const { open } = await fetchShopStatus(signal);
      if (!signal?.aborted) setShopOpen(open);
    } catch (error) {
      if (!signal?.aborted) {
        setShopOpen(null);
        setShopStatusError(error.message);
      }
    }
  }, []);

  useEffect(() => {
    if (!apiConfigured) return;
    const controller = new AbortController();
    loadFlavors(controller.signal);
    return () => controller.abort();
  }, [loadFlavors]);

  useEffect(() => {
    if (!apiConfigured) return;
    const controller = new AbortController();
    loadShopStatus(controller.signal);
    return () => controller.abort();
  }, [loadShopStatus]);

  const checkActiveOrder = useCallback((signal) => fetchActiveOrders(phone, passcode, signal).then(({ customerOrder }) => {
    if (!signal?.aborted) setActiveOrder(customerOrder);
  }, () => {}), [phone, passcode]);

  // The API also rejects a second order, so a failed check only skips the early notice.
  useEffect(() => {
    if (!apiConfigured) return undefined;
    const controller = new AbortController();
    checkActiveOrder(controller.signal);
    return () => controller.abort();
  }, [checkActiveOrder]);

  useEffect(() => {
    if (!apiConfigured) return;
    const controller = new AbortController();
    // The bean line stays hidden, and every level stays open, if beans can't be loaded.
    fetchCurrentBeans(controller.signal).then((current) => {
      setBeans(current);
      setBeanSelection((selected) => Object.fromEntries(['caffeinated', 'decaf'].map((type) => {
        const options = beansOfType(current, type);
        const id = options.some((bean) => bean.id === selected[type]) ? selected[type] : options[0]?.id ?? '';
        return [type, id];
      })));
      const open = availableLevels(current);
      setCaffeine((level) => (open.includes(level) ? level : open[open.length - 1]));
    }, () => {});
    return () => controller.abort();
  }, []);

  async function placeOrder(event) {
    event.preventDefault();
    if (shopOpen !== true || submitting.current || locked || flavorError || activeOrder) return;
    const details = {
      coffee, caffeine, phone, beanIds: selectedBean?.beanIds ?? {},
      creamer: withCreamer ? { flavor: selectedFlavor, amount: creamerAmount } : null,
    };
    const signature = JSON.stringify(details);
    if (pendingRequest.current && pendingRequest.current.signature !== signature) {
      setOrderError('Retry the unchanged order first: its previous result is uncertain. Refreshing or changing the request may create another order.');
      return;
    }
    pendingRequest.current ??= { signature, requestId: crypto.randomUUID() };
    submitting.current = true;
    setOrderError('');
    const { requestId } = pendingRequest.current;
    const result = await runCoffeeWave({
      setStage: setOrderStage,
      duration,
      minHoldMs: messageHoldMs,
      task: () => submitOrder({ ...details, passcode: passcode || undefined, requestId }),
    });
    if (result.status === 'rejected') {
      const error = result.reason;
      const rejected = [400, 403, 409, 415].includes(error.status);
      if (rejected) pendingRequest.current = null;
      setOrderError(rejected ? error.message : `${error.message} If the result is uncertain, retry without changing the order to avoid duplicates.`);
      if (error.status === 409) {
        checkActiveOrder();
        loadShopStatus();
      }
      setOrderStage('idle');
      submitting.current = false;
      return;
    }
    rememberOrder(result.value.order, phone);
    pendingRequest.current = null;
    carryCoffeeOver();
    router.push('/orders/');
  }

  const heading = (
    <header className="greeting">
      <h1 className="greeting__text">{name ? `${greeting}, ${name}` : greeting} 👋</h1>
    </header>
  );

  if (shopOpen !== true) {
    return (
      <AppShell className="app-shell" padding="md">
        <AppShell.Main className="app-shell__main">
          <Container size="xs" py="xl">
            <Stack gap="lg">
              {heading}
              {!apiConfigured ? (
                <Alert color="yellow">Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>
              ) : shopStatusError ? (
                <Alert color="red" role="alert">
                  <Stack gap="xs" align="flex-start">
                    Could not check whether the shop is open: {shopStatusError}
                    <Button size="xs" variant="light" color={coffeeBrown} onClick={() => loadShopStatus()}>
                      Retry shop status
                    </Button>
                  </Stack>
                </Alert>
              ) : shopOpen === false ? (
                <Stack gap="sm">
                  <Alert color="yellow" role="status">{shopClosedMessage}</Alert>
                  <Group justify="center"><BeachMug /></Group>
                </Stack>
              ) : (
                <Text size="sm" c="dimmed" role="status">Checking whether the shop is open...</Text>
              )}
            </Stack>
          </Container>
        </AppShell.Main>
      </AppShell>
    );
  }

  return (
    <AppShell className="app-shell" padding="md">
      <AppShell.Main className="app-shell__main">
        <Container component="form" id="order-form" onSubmit={placeOrder} size="xs" py="xl">
          <Stack gap="lg">
            {heading}
            {activeOrder && (
              <Alert color="yellow" title="Order in progress" role="status">
                <Stack gap="xs" align="flex-start">
                  <span>
                    Your order {activeOrder.number && <strong>{activeOrder.number}</strong>} is{' '}
                    {activeOrder.status === 'received' ? 'received'
                      : activeOrder.status === 'preparing' ? 'being prepared'
                        : activeOrder.status === 'picked-up' ? 'picked up'
                          : 'ready for pickup'}.
                    {activeOrder.status === 'picked-up'
                      ? 'Choose “See you latte” on your receipt to place another order.'
                      : 'After pickup, complete your receipt to place another order.'}
                  </span>
                </Stack>
              </Alert>
            )}
            {orderError && !activeOrder && <Alert color="red" role="alert">{orderError}</Alert>}
            <Stack gap="xs">
              <SegmentedControl
                disabled={locked}
                role="radiogroup"
                aria-label="Coffee type"
                aria-describedby="coffee-composition"
                name="coffee"
                value={coffee}
                onChange={setCoffee}
                data={coffeeOptions.map((option) => ({
                  value: option.value,
                  label: (
                    <span className="coffee-option">
                      <CoffeeIcon type={option.value} selected={coffee === option.value} />
                      <span className="order-label">{option.label}</span>
                    </span>
                  ),
                }))}
                fullWidth
                size="lg"
                transitionDuration={reduceMotion ? 0 : 150}
              />
              <Alert
                id="coffee-composition"
                className="coffee-composition"
                classNames={{ title: 'order-label' }}
                title={selectedCoffee.composition}
                role="status"
                icon={(
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v5m0-8h.01" />
                  </svg>
                )}
              />
            </Stack>
            <Stack gap="xs">
              <Text className="order-label">
                Caffeine level <span aria-hidden="true">{caffeineOptions[caffeine].emoji}</span>
              </Text>
              <div>
                <Slider
                  disabled={locked || levels.length === 1}
                  className="caffeine-slider"
                  color={coffeeBrown}
                  min={0}
                  max={2}
                  step={1}
                  value={caffeine}
                  onChange={(value) => { if (levels.includes(value)) setCaffeine(value); }}
                  marks={caffeineMarks}
                  label={null}
                  thumbLabel="Caffeine level"
                  thumbValueText={(value) => caffeineOptions[value].valueText}
                />
                <div className="caffeine-slider__labels order-label">
                  {caffeineOptions.map(({ label }, level) => (
                    <span key={label} data-unavailable={!levels.includes(level) || undefined}>{label}</span>
                  ))}
                </div>
              </div>
            </Stack>
            <BeanPicker
              options={beanOptions}
              selected={selectedBean}
              heading={caffeine === 1 ? 'Blended coffee beans' : 'Coffee beans'}
              disabled={locked}
              onSelect={(beanIds) => setBeanSelection((current) => ({ ...current, ...beanIds }))}
            />
            <Stack gap="sm">
              {(withCreamer || flavorsLoading || flavorsError || flavors.length > 0) && (
                <Checkbox
                  disabled={locked || (!withCreamer && (flavorsLoading || !!flavorsError))}
                  label="Make it sweet?"
                  classNames={{ label: 'order-label' }}
                  checked={withCreamer}
                  onChange={(event) => setWithCreamer(event.currentTarget.checked)}
                />
              )}
              {flavorsError ? (
                <Alert color="red" role="alert">
                  <Stack gap="xs" align="flex-start">
                    {flavorsError}
                    <Button size="xs" variant="light" color={coffeeBrown} disabled={locked} onClick={() => loadFlavors()}>Retry flavors</Button>
                  </Stack>
                </Alert>
              ) : flavorsLoading && apiConfigured ? (
                <Text size="sm" c="dimmed">Loading creamer flavors...</Text>
              ) : apiConfigured && flavors.length === 0 && (
                <Text size="sm" c="dimmed">No creamer flavors available today.</Text>
              )}
              {withCreamer && (
                <Stack gap="lg">
                  <NativeSelect
                    disabled={locked || flavorsLoading || !!flavorsError}
                    id="creamer-flavor"
                    label="Flavor"
                    classNames={{ label: 'order-label' }}
                    data={[{ value: '', label: 'Choose a flavor', disabled: true }, ...flavors.map((flavor) => ({
                      value: flavor.id, label: creamerLabel(flavor),
                    }))]}
                    value={selectedFlavor}
                    onChange={(event) => setCreamerFlavor(event.currentTarget.value)}
                    required
                    error={flavorError}
                  />
                  <Stack gap="xs">
                    <Text className="order-label">
                      Sweetness level <span aria-hidden="true">{creamerAmounts.find(({ value }) => value === creamerAmount).emoji}</span>
                    </Text>
                    <div>
                      <Slider
                        disabled={locked}
                        className="creamer-slider"
                        color={coffeeBrown}
                        min={25}
                        max={100}
                        step={25}
                        marks={creamerMarks}
                        value={creamerAmount}
                        onChange={setCreamerAmount}
                        label={null}
                        thumbLabel="Sweetness level"
                        thumbValueText={(value) => `${value}% sweetness`}
                      />
                      <div className="creamer-slider__labels order-label">
                        {creamerAmounts.map(({ value }) => <span key={value}>{value}%</span>)}
                      </div>
                    </div>
                  </Stack>
                </Stack>
              )}
            </Stack>
          </Stack>
        </Container>
      </AppShell.Main>
      <footer className="order-footer">
        <Container size="xs">
          <Button
            color={coffeeBrown}
            fullWidth
            type="submit"
            form="order-form"
            disabled={locked || Boolean(flavorError) || Boolean(activeOrder)}
            loading={locked}
            aria-busy={locked}
          >
            <span className="order-label" aria-live="polite">
              {orderStage === 'idle' ? 'Place order' : orderStage === 'success' ? 'Ordered' : 'Locking order in'}
            </span>
          </Button>
        </Container>
      </footer>
      {locked && (
        <CoffeeOverlay
          stage={orderStage}
          duration={duration}
          label={orderStage === 'success' ? 'Order received. Opening the order queue...' : orderStage === 'failure' ? 'Unable to place your order.' : 'Placing your order...'}
          message={orderStage === 'checking' || orderStage === 'success' ? brewingMessage : undefined}
        />
      )}
    </AppShell>
  );
}
