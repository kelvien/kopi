import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ActionIcon, Group, Radio, Stack, Text } from '@mantine/core';
import { beanAtScrollPosition, beanCardColor } from './bean-options';

function BeanCard({ option, checked, disabled, groupName, onSelect }) {
  const isBlend = option.parts.length > 1;
  const notes = isBlend ? [] : option.parts[0].subtext ?? [];
  const origins = [...new Set(option.parts.map(({ country }) => country).filter(Boolean))];
  const color = beanCardColor(option.parts);
  const body = (
    <>
      <span className="bean-card__heading">
        <span className="bean-card__name">{option.name}</span>
        {onSelect && <Radio.Indicator color="#795332" aria-hidden="true" />}
      </span>
      {(notes.length > 0 || origins.length > 0) && (
        <span className="bean-card__footer" data-stamped={origins.length > 0 || undefined}>
          {notes.length > 0 && (
            <span className="bean-subtext">
              {notes.map((note) => <span key={note} className="bean-subtext__item">{note}</span>)}
            </span>
          )}
          {origins.length > 0 && (
            <span className="bean-card__stamp">{origins.join(' + ')}</span>
          )}
        </span>
      )}
    </>
  );

  if (!onSelect) return <div className="bean-card" data-palette={color}>{body}</div>;
  return (
    <Radio.Card
      type="button"
      className="bean-card"
      radius="md"
      name={groupName}
      value={option.id}
      checked={checked}
      disabled={disabled}
      tabIndex={checked ? 0 : -1}
      data-palette={color}
      onClick={() => onSelect(option.beanIds)}
    >
      {body}
    </Radio.Card>
  );
}

function scrollToBean(rail, index, behavior) {
  rail.scrollTo({ left: rail.children[index].offsetLeft - rail.firstElementChild.offsetLeft, behavior });
}

function BeanCarousel({ options, selected, heading, disabled, onSelect }) {
  const id = useId();
  const rail = useRef(null);
  const selectedIndex = options.indexOf(selected);
  const [visibleIndex, setVisibleIndex] = useState(selectedIndex);
  const visibleIndexRef = useRef(null);

  useLayoutEffect(() => {
    if (selectedIndex !== visibleIndexRef.current) {
      visibleIndexRef.current = selectedIndex;
      setVisibleIndex(selectedIndex);
      scrollToBean(rail.current, selectedIndex, 'instant');
    }
  }, [selectedIndex]);

  function updatePosition(event) {
    const viewport = event.currentTarget;
    const [first, second] = viewport.children;
    const stride = second.offsetLeft - first.offsetLeft;
    const { index, beanIds } = beanAtScrollPosition(options, viewport.scrollLeft, stride);
    if (disabled || index === visibleIndexRef.current) return;
    visibleIndexRef.current = index;
    setVisibleIndex(index);
    onSelect(beanIds);
  }

  return (
    <>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text className="order-label">{heading}</Text>
        <Group gap={6} wrap="nowrap">
          <ActionIcon
            type="button" variant="default" size="lg" radius="xl" aria-label="Previous bean" aria-controls={id}
            disabled={disabled || visibleIndex === 0} onClick={() => scrollToBean(rail.current, visibleIndex - 1)}
          >
            <span aria-hidden="true">←</span>
          </ActionIcon>
          <ActionIcon
            type="button" variant="default" size="lg" radius="xl" aria-label="Next bean" aria-controls={id}
            disabled={disabled || visibleIndex === options.length - 1} onClick={() => scrollToBean(rail.current, visibleIndex + 1)}
          >
            <span aria-hidden="true">→</span>
          </ActionIcon>
        </Group>
      </Group>
      <div ref={rail} id={id} role="radiogroup" aria-label={heading} className="bean-cards" data-disabled={disabled || undefined} onScroll={updatePosition}>
        {options.map((option) => (
          <BeanCard
            key={option.id}
            option={option}
            checked={option === selected}
            disabled={disabled}
            groupName={id}
            onSelect={onSelect}
          />
        ))}
      </div>
    </>
  );
}

export default function BeanPicker({ options, selected, heading, disabled, onSelect }) {
  if (!selected) return null;
  const [bean, decaf] = selected.parts;
  const linkedBeans = selected.parts.filter((part) => part.url);
  return (
    <Stack gap="xs">
      {options.length > 1 ? (
        <BeanCarousel options={options} selected={selected} heading={heading} disabled={disabled} onSelect={onSelect} />
      ) : (
        <>
          <Text className="order-label">{heading}</Text>
          <BeanCard option={selected} />
        </>
      )}
      {decaf ? linkedBeans.length > 0 && (
        <Text className="order-label">
          Learn more: {linkedBeans.map((part, index) => (
            <span key={part.id ?? index}>{index > 0 && ' + '}<a href={part.url} target="_blank" rel="noreferrer">{part.name}</a></span>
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
