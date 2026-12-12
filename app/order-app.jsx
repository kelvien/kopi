'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Alert, AppShell, Button, Checkbox, Container, NativeSelect, SegmentedControl, Slider, Stack, Text } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import { apiConfigured, fetchCurrentBeans, submitOrder } from './api-client';
import { enableOrderNotifications, orderNotificationSupport, resubscribeOrder } from './order-notifications';

const coffeeBrown = '#795332';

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
  if (!beans?.caffeinated && !beans?.decaf) return allLevels;
  return allLevels.filter((level) => (level === 2 || beans.decaf) && (level === 0 || beans.caffeinated));
}

function BeanName({ bean }) {
  return bean.url ? <a href={bean.url}>{bean.name}</a> : bean.name;
}

const creamerFlavors = [
  { value: 'brown-sugar', label: 'Brown sugar' },
  { value: 'cinnamon-coffee-cake', label: 'Cinnamon coffee cake' },
  { value: 'gingerbread', label: 'Gingerbread' },
];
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

export default function OrderApp({ phone, name }) {
  const [coffee, setCoffee] = useState('latte');
  const [caffeine, setCaffeine] = useState(2);
  const [withCreamer, setWithCreamer] = useState(false);
  const [creamerFlavor, setCreamerFlavor] = useState('');
  const [creamerAmount, setCreamerAmount] = useState(50);
  const [orderStage, setOrderStage] = useState('idle');
  const [greeting, setGreeting] = useState('Good Morning');
  const [beans, setBeans] = useState(null);
  const [orderError, setOrderError] = useState('');
  const [submittedOrder, setSubmittedOrder] = useState(null);
  const [notifyState, setNotifyState] = useState('unsupported');
  const [notifyError, setNotifyError] = useState('');
  const pendingRequest = useRef(null);
  const submitting = useRef(false);
  const reduceMotion = useReducedMotion();
  const selectedCoffee = coffeeOptions.find((option) => option.value === coffee);
  const flavorError = withCreamer && !creamerFlavor ? 'Choose a flavor.' : undefined;
  const locked = orderStage !== 'idle';
  const levels = availableLevels(beans);

  useEffect(() => {
    setGreeting(getGreeting());
  }, []);

  useEffect(() => {
    if (!apiConfigured) return;
    const controller = new AbortController();
    // The bean line stays hidden, and every level stays open, if beans can't be loaded.
    fetchCurrentBeans(controller.signal).then((current) => {
      setBeans(current);
      const open = availableLevels(current);
      setCaffeine((level) => (open.includes(level) ? level : open[open.length - 1]));
    }, () => {});
    return () => controller.abort();
  }, []);

  async function placeOrder(event) {
    event.preventDefault();
    if (submitting.current || locked || flavorError) return;
    const details = {
      coffee, caffeine, phone,
      creamer: withCreamer ? { flavor: creamerFlavor, amount: creamerAmount } : null,
    };
    const signature = JSON.stringify(details);
    if (pendingRequest.current && pendingRequest.current.signature !== signature) {
      setOrderError('Retry the unchanged order first: its previous result is uncertain. Refreshing or changing the request may create another order.');
      return;
    }
    pendingRequest.current ??= { signature, requestId: crypto.randomUUID() };
    submitting.current = true;
    setOrderStage('prepping');
    setOrderError('');
    try {
      const { order } = await submitOrder({ ...details, requestId: pendingRequest.current.requestId });
      setSubmittedOrder(order);
      setNotifyError('');
      setNotifyState(orderNotificationSupport());
      setOrderStage('ordered');
      pendingRequest.current = null;
      autoNotify(order.id);
    } catch (error) {
      const rejected = [400, 403, 409, 415].includes(error.status);
      if (rejected) pendingRequest.current = null;
      setOrderError(rejected ? error.message : `${error.message} If the result is uncertain, retry without changing the order to avoid duplicates.`);
      setOrderStage('idle');
    } finally {
      submitting.current = false;
    }
  }

  // Customers who turned notifications on before don't need to tap the button again.
  async function autoNotify(orderId) {
    try {
      if (await resubscribeOrder(orderId)) setNotifyState('enabled');
    } catch {
      // Leave the button so the customer can try again.
    }
  }

  async function notifyMe() {
    setNotifyState('enabling');
    setNotifyError('');
    try {
      await enableOrderNotifications(submittedOrder.id);
      setNotifyState('enabled');
    } catch (error) {
      setNotifyState(error.code === 'denied' ? 'denied' : 'supported');
      if (error.code !== 'denied') setNotifyError(error.message || 'Could not turn on notifications. Please try again.');
    }
  }

  return (
    <AppShell className="app-shell" padding="md">
      <AppShell.Main className="app-shell__main">
        <Container component="form" id="order-form" onSubmit={placeOrder} size="xs" py="xl">
          <Stack gap="lg">
            <header className="greeting">
              <h1 className="greeting__text">{name ? `${greeting}, ${name}` : greeting}</h1>
            </header>
            {(beans?.caffeinated || beans?.decaf) && (
              <Text className="bean-origin">
                Today&apos;s coffee beans are from{' '}
                {beans.caffeinated && <BeanName bean={beans.caffeinated} />}
                {beans.caffeinated && beans.decaf && ' and '}
                {beans.decaf && <><BeanName bean={beans.decaf} /> (decaf)</>}
              </Text>
            )}
            {!apiConfigured && <Alert color="yellow">Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>}
            {orderError && <Alert color="red" role="alert">{orderError}</Alert>}
            {submittedOrder && (
              <Alert color="green" title="Order received" role="status">
                <Stack gap="xs" align="flex-start">
                  <span>Order {submittedOrder.id.slice(0, 8)} is {submittedOrder.status}.</span>
                  {(notifyState === 'supported' || notifyState === 'enabling') && (
                    <Button
                      variant="light"
                      color={coffeeBrown}
                      onClick={notifyMe}
                      loading={notifyState === 'enabling'}
                    >
                      Notify me about my order
                    </Button>
                  )}
                  {notifyState === 'enabled' && <span>We&apos;ll notify you when your coffee is being prepared and when it&apos;s ready.</span>}
                  {notifyState === 'denied' && <span>Notifications are blocked. Allow them in your browser settings to be notified.</span>}
                  {notifyState === 'ios-home-screen' && (
                    <span>To be notified on iPhone, tap Share, then Add to Home Screen, and order from the Kopi icon.</span>
                  )}
                  {notifyError && <span role="alert">{notifyError}</span>}
                </Stack>
                <Button
                  variant="subtle"
                  color={coffeeBrown}
                  onClick={() => { setSubmittedOrder(null); setOrderStage('idle'); }}
                >
                  Place another order
                </Button>
              </Alert>
            )}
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
                      {option.label}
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
              <Text fw={500}>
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
                <div className="caffeine-slider__labels">
                  {caffeineOptions.map(({ label }, level) => (
                    <span key={label} data-unavailable={!levels.includes(level) || undefined}>{label}</span>
                  ))}
                </div>
              </div>
              {levels.length === 1 && (
                <Text size="sm" c="dimmed">
                  {levels[0] === 0 ? 'Only decaf beans today.' : 'Only caffeinated beans today.'}
                </Text>
              )}
            </Stack>
            <Stack gap="sm">
              <Checkbox
                disabled={locked}
                label="Make it sweet?"
                checked={withCreamer}
                onChange={(event) => setWithCreamer(event.currentTarget.checked)}
              />
              {withCreamer && (
                <Stack gap="lg">
                  <NativeSelect
                    disabled={locked}
                    id="creamer-flavor"
                    label="Flavor"
                    data={[{ value: '', label: 'None', disabled: true }, ...creamerFlavors]}
                    value={creamerFlavor}
                    onChange={(event) => setCreamerFlavor(event.currentTarget.value)}
                    required
                    error={flavorError}
                  />
                  <Stack gap="xs">
                    <Text fw={500}>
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
                      <div className="creamer-slider__labels">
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
            className="submit-button"
            color={coffeeBrown}
            fullWidth
            type="submit"
            form="order-form"
            disabled={!apiConfigured || locked || Boolean(flavorError)}
            aria-busy={orderStage === 'prepping'}
            data-stage={orderStage}
          >
            {orderStage !== 'idle' && (
              <span className="submit-button__fill" aria-hidden="true">
                <svg viewBox="0 0 120 40" preserveAspectRatio="none" focusable="false">
                  <path d="M0 4q7.5-4 15 0t15 0t15 0t15 0t15 0t15 0t15 0t15 0V40H0Z" />
                </svg>
              </span>
            )}
            <span className="submit-button__label" aria-live="polite">
              {orderStage === 'idle' ? 'Place order' : orderStage === 'prepping' ? 'Locking order in' : 'Ordered'}
            </span>
          </Button>
        </Container>
      </footer>
    </AppShell>
  );
}
