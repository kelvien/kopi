import test from 'node:test';
import assert from 'node:assert/strict';
import { bindPullToRefresh } from '../app/pull-to-refresh-gesture.js';

function setup(scrollY = 0) {
  const page = new EventTarget();
  page.ownerDocument = { defaultView: { scrollY } };
  page.closest = () => null;
  const progress = [];
  let refreshes = 0;
  const unbind = bindPullToRefresh(page, (value) => progress.push(value), () => { refreshes++; });
  function touch(type, x = 0, y = 0) {
    const event = new Event(`touch${type}`, { cancelable: true });
    event.touches = [{ clientX: x, clientY: y }];
    page.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { touch, progress, unbind, get refreshes() { return refreshes; } };
}

test('tracks pull progress and refreshes once only after a full pull is released', () => {
  const page = setup();
  page.touch('start');
  assert.equal(page.touch('move', 0, 80), true);
  assert.deepEqual(page.progress, [0.5]);
  page.touch('move', 0, 160);
  assert.equal(page.refreshes, 0);
  page.touch('end');
  assert.equal(page.refreshes, 1);
  page.touch('start');
  page.touch('move', 0, 200);
  page.touch('end');
  assert.equal(page.refreshes, 1);
});

test('does not refresh on a short, reversed, or cancelled pull', () => {
  const page = setup();
  for (const [distances, end] of [[[159], 'end'], [[200, 40], 'end'], [[200], 'cancel']]) {
    page.touch('start');
    for (const distance of distances) page.touch('move', 0, distance);
    page.touch(end);
    assert.equal(page.progress.at(-1), 0);
    assert.equal(page.refreshes, 0);
  }
});

test('leaves upward, horizontal, and already-scrolled gestures to the browser', () => {
  for (const [scrollY, x, y] of [[0, 0, -120], [0, 140, 120], [25, 0, 120]]) {
    const page = setup(scrollY);
    page.touch('start');
    assert.equal(page.touch('move', x, y), false);
    page.touch('end');
    assert.ok(page.progress.every((value) => value === 0));
    assert.equal(page.refreshes, 0);
  }
});
