'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, AppShell, Button, Checkbox, Container, NativeSelect, SegmentedControl, Slider, Stack, Text } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import {
  apiConfigured, fetchActiveOrders, fetchAvailableCreamers, fetchCurrentBeans, submitOrder,
} from './api-client';
import { availableLevels, beanChoices, beansOfType, withRandomBeanColors } from './bean-options';
import BeanPicker from './bean-picker';
import CancelledOrderNotice from './cancelled-order-notice';
import { creamerLabel, selectedCreamerId } from './creamer-options';
import CoffeeOverlay, { brewingMessage, carryCoffeeOver, coffeeWaveDurationMs, runCoffeeWave } from './coffee-overlay';
import { rememberOrder } from './order-confirmation';
import SleepingSquirrel from './sleeping-squirrel';

const coffeeBrown = '#795332';
// Extra time the half-full wave stays up so the brewing message can be read.
const messageHoldMs = 400;

const coffeeOptions = [
  { value: 'latte', label: 'Latte', composition: '1 cup of milk + double-shot espresso' },
  { value: 'cortado', label: 'Cortado', composition: 'Half a cup of milk + double-shot espresso' },
];

const caffeineOptions = [
  { label: 'Decaf', valueText: 'Decaffeinated', emoji: '🙂' },
  { label: '50%', valueText: '50% caffeine', emoji: '😬' },
  { label: '100%', valueText: '100% caffeine', emoji: '🤪' },
];
const caffeineMarks = caffeineOptions.map((_, value) => ({ value }));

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

// passcode is the admin promo code from the phone cookie, or null.
export default function OrderApp({ phone, passcode, name, shop, refreshingShop, refreshShopStatus }) {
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
  const shopOpen = shop?.status?.open;
  // The customer's own active order or uncompleted pickup receipt blocks another order.
  const [activeOrder, setActiveOrder] = useState(null);
  // The customer's latest order when the shop recently cancelled it, with the reason.
  const [cancelledOrder, setCancelledOrder] = useState(null);
  const pendingRequest = useRef(null);
  const submitting = useRef(false);
  const reduceMotion = useReducedMotion();
  const duration = reduceMotion ? 0 : coffeeWaveDurationMs;
  const selectedCoffee = coffeeOptions.find((option) => option.value === coffee);
  const selectedFlavor = selectedCreamerId(flavors, creamerFlavor);
  const flavorError = withCreamer && (flavorsLoading || flavorsError || !selectedFlavor) ? 'Choose an available flavor.' : undefined;
  const locked = orderStage !== 'idle';
  const closedCheckout = shopOpen === false;
  const showClosedAction = closedCheckout && !locked;
  const reopeningTime = closedCheckout ? shop.status.reopeningTime : null;
  const closedFooter = useRef(null);
  const orderDisabled = (!shopOpen && !reopeningTime) || refreshingShop || locked || Boolean(flavorError) || Boolean(activeOrder);
  const levels = availableLevels(beans);
  const { options: beanOptions, selected: selectedBean } = beanChoices(beans, caffeine, beanSelection);

  // Keep the floating page controls above the footer when its contents wrap.
  useLayoutEffect(() => {
    const footer = closedFooter.current;
    if (!footer) return;
    const root = document.documentElement;
    const setFooterHeight = () => root.style.setProperty('--checkout-footer-height', `${footer.getBoundingClientRect().height}px`);
    setFooterHeight();
    const observer = new ResizeObserver(setFooterHeight);
    observer.observe(footer, { box: 'border-box' });
    return () => {
      observer.disconnect();
      root.style.removeProperty('--checkout-footer-height');
    };
  }, [closedCheckout]);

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

  useEffect(() => {
    if (!apiConfigured) return;
    const controller = new AbortController();
    loadFlavors(controller.signal);
    return () => controller.abort();
  }, [loadFlavors]);

  const checkActiveOrder = useCallback((signal) => fetchActiveOrders(phone, passcode, signal).then(({ customerOrder, cancelledOrder: cancelled }) => {
    if (signal?.aborted) return;
    setActiveOrder(customerOrder);
    setCancelledOrder(cancelled);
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
      setBeans(withRandomBeanColors(current));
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
    if (orderDisabled || submitting.current) return;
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
      task: () => submitOrder({
        ...details, passcode: passcode || undefined, requestId, acceptClosedShop: shopOpen === false,
      }),
    });
    if (result.status === 'rejected') {
      const error = result.reason;
      const rejected = [400, 403, 409, 415].includes(error.status);
      if (rejected) pendingRequest.current = null;
      setOrderError(rejected ? error.message : `${error.message} If the result is uncertain, retry without changing the order to avoid duplicates.`);
      if (error.status === 409) {
        checkActiveOrder();
        refreshShopStatus();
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

  if (apiConfigured && !shop) return null;

  if (shopOpen === undefined) {
    return (
      <AppShell className="app-shell" padding="md">
        <AppShell.Main className="app-shell__main">
          <Container size="xs" pb="xl">
            <Stack gap="lg">
              {heading}
              {!apiConfigured ? (
                <Alert color="yellow">Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.</Alert>
              ) : (
                <Alert color="red" role="alert">
                  <Stack gap="xs" align="flex-start">
                    Could not check whether the shop is open: {shop.error}
                    <Button size="xs" variant="light" color={coffeeBrown} loading={refreshingShop} onClick={refreshShopStatus}>
                      Retry shop status
                    </Button>
                  </Stack>
                </Alert>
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
        <Container component="form" id="order-form" onSubmit={placeOrder} size="xs" pb="xl">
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
            {!activeOrder && <CancelledOrderNotice phone={phone} passcode={passcode} order={cancelledOrder} />}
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
              key={caffeine}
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
      <footer ref={closedCheckout ? closedFooter : undefined} className={`order-footer${closedCheckout ? ' order-footer--closed-checkout' : ''}`}>
        <Container size="xs">
          {reopeningTime && (
            <Text id="checkout-reopening" size="sm" ta="center" mb="xs">
              Shop&apos;s open at {reopeningTime}. We will work on it once shop&apos;s open.
            </Text>
          )}
          <Button
            color={coffeeBrown}
            fullWidth
            type="submit"
            form="order-form"
            disabled={orderDisabled}
            aria-describedby={reopeningTime ? 'checkout-reopening' : undefined}
            loading={locked}
            aria-busy={locked}
            size={closedCheckout ? 'lg' : undefined}
            h={closedCheckout ? 'auto' : undefined}
            mih={closedCheckout ? 'var(--button-height)' : undefined}
            px={closedCheckout ? 'md' : undefined}
            py={closedCheckout ? 'xs' : undefined}
            styles={closedCheckout ? { label: { whiteSpace: 'normal', textAlign: 'center' } } : undefined}
            leftSection={showClosedAction && (
              <svg width="40" height="40" viewBox="68 20 68 76" aria-hidden="true" focusable="false">
                <SleepingSquirrel sleepStroke="currentColor" />
              </svg>
            )}
          >
            <span className="order-label" aria-live="polite">
              {showClosedAction ? (
                <span className="closed-order-label">
                  <span>Shop&apos;s closed{reopeningTime ? '.' : ''}</span>
                  {reopeningTime && <>{' '}<strong>Order anyway</strong></>}
                </span>
              ) : (
                orderStage === 'idle' ? 'Place order' : orderStage === 'success' ? 'Ordered' : 'Locking order in'
              )}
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
