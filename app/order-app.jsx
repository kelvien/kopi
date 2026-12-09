'use client';

import { useEffect, useId, useState } from 'react';
import { Alert, AppShell, Button, Checkbox, Container, Fieldset, NativeSelect, SegmentedControl, Slider, Stack, Text, TextInput } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';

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
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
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

export default function OrderApp() {
  const [coffee, setCoffee] = useState('latte');
  const [caffeine, setCaffeine] = useState(2);
  const [withCreamer, setWithCreamer] = useState(false);
  const [creamerFlavor, setCreamerFlavor] = useState('');
  const [creamerAmount, setCreamerAmount] = useState(50);
  const [orderStage, setOrderStage] = useState('idle');
  const [greeting, setGreeting] = useState('Good morning');
  const reduceMotion = useReducedMotion();
  const selectedCoffee = coffeeOptions.find((option) => option.value === coffee);
  const flavorError = withCreamer && !creamerFlavor ? 'Choose a flavor.' : undefined;

  useEffect(() => {
    setGreeting(getGreeting());
  }, []);

  useEffect(() => {
    if (orderStage !== 'prepping') return;

    const timer = setTimeout(() => setOrderStage('ordered'), reduceMotion ? 2000 : 3000);
    return () => clearTimeout(timer);
  }, [orderStage, reduceMotion]);

  return (
    <AppShell className="app-shell" padding="md">
      <AppShell.Main className="app-shell__main">
        <Container size="xs" py="xl">
          <Stack gap="lg">
            <header className="greeting">
              <h1 className="greeting__text">{greeting}</h1>
            </header>
            <Text className="bean-origin">
              Today&apos;s coffee beans are from{' '}
              <a href="https://mtcomfortcoffee.com/products/peru-medium-roast-2-5-lb">
                Mt. Comfort Coffee Organic Peru Medium Roast
              </a>
            </Text>
            <Stack gap="xs">
              <SegmentedControl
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
                  className="caffeine-slider"
                  color={coffeeBrown}
                  min={0}
                  max={2}
                  step={1}
                  value={caffeine}
                  onChange={setCaffeine}
                  marks={caffeineMarks}
                  label={null}
                  thumbLabel="Caffeine level"
                  thumbValueText={(value) => caffeineOptions[value].valueText}
                />
                <div className="caffeine-slider__labels">
                  {caffeineOptions.map(({ label }) => <span key={label}>{label}</span>)}
                </div>
              </div>
            </Stack>
            <Stack gap="sm">
              <Checkbox
                label="Make it sweet?"
                checked={withCreamer}
                onChange={(event) => setWithCreamer(event.currentTarget.checked)}
              />
              {withCreamer && (
                <Stack gap="lg">
                  <NativeSelect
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
            <Fieldset
              legend="Who is this coffee for?"
              styles={{ legend: { fontWeight: 500 } }}
            >
              <Stack gap="sm">
                <TextInput label="Name" name="name" autoComplete="name" />
                <TextInput
                  label="Phone number"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  description="For order-ready texts (not sent in this preview)."
                />
              </Stack>
            </Fieldset>
          </Stack>
        </Container>
      </AppShell.Main>
      <footer className="order-footer">
        <Container size="xs">
          <Button
            className="submit-button"
            color={coffeeBrown}
            fullWidth
            disabled={orderStage !== 'idle'}
            aria-busy={orderStage === 'prepping'}
            data-stage={orderStage}
            onClick={() => setOrderStage('prepping')}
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
