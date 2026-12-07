import { useId, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Container, MantineProvider, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import '@mantine/core/styles.css';
import './styles.css';

const coffeeOptions = [
  { value: 'latte', label: 'Latte' },
  { value: 'cortado', label: 'Cortado' },
];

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

function App() {
  const [coffee, setCoffee] = useState('latte');
  const reduceMotion = useReducedMotion();

  return (
    <Container component="main" size="xs" py="xl">
      <Stack gap="lg">
        <Title id="coffee-heading" order={1} size="h2">Choose your coffee</Title>
        <Stack gap="xs">
          <SegmentedControl
            role="radiogroup"
            aria-labelledby="coffee-heading"
            aria-describedby="milk-descriptions"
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
          <Text id="milk-descriptions" size="sm" c="dark.4">
            Latte: 1 cup of milk. Cortado: half a cup of milk.
          </Text>
        </Stack>
        <Text aria-live="polite" size="sm">
          Selected: {coffeeOptions.find((option) => option.value === coffee).label}
        </Text>
      </Stack>
    </Container>
  );
}

createRoot(document.getElementById('root')).render(
  <MantineProvider>
    <App />
  </MantineProvider>
);
