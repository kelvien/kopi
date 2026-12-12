import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const output = new URL('../out/', import.meta.url);
const html = readFileSync(new URL('index.html', output), 'utf8');

test('exports the order form without a public queue before browser JavaScript runs', () => {
  assert.match(html, /<form\b[^>]*\bid="order-form"/);
  assert.match(html, /<input\b[^>]*\bname="name"/);
  assert.match(html, /<input\b[^>]*\bname="phone"/);
  assert.match(html, /WhatsApp phone number/);
  assert.match(html, /For order updates \(your phone number will not be shared with anyone\)/);
  assert.doesNotMatch(html, /Public order queue|Recent orders/);
  assert.match(html, />Place order</);
});

test('loads the current coffee bean at runtime instead of baking it into the HTML', () => {
  assert.doesNotMatch(html, /coffee beans are from|Mt\. Comfort/);
});

test('exports a non-indexed admin page that asks for a passcode', () => {
  const admin = readFileSync(new URL('manage/index.html', output), 'utf8');
  assert.match(admin, /<meta name="robots" content="noindex, nofollow"/);
  assert.match(admin, /Admin passcode/);
  assert.doesNotMatch(html, /Admin passcode/);
  assert.throws(() => statSync(new URL('admin/index.html', output)));
});

test('exports referenced scripts, styles, and favicon', () => {
  const favicon = html.match(/<link\b[^>]*\brel="icon"[^>]*\bhref="([^"]+)"/)?.[1];
  assert.ok(favicon?.startsWith('/'), 'Missing favicon link');
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(([, path]) => path)
    .filter((path) => path.startsWith('/_next/') || path === favicon);
  assert.ok(assets.some((path) => path.endsWith('.js')));
  assert.ok(assets.some((path) => path.endsWith('.css')));
  assert.ok(assets.includes(favicon));
  for (const asset of assets) {
    const path = asset.slice(1).split('?')[0];
    assert.ok(statSync(new URL(path, output)).isFile(), `Missing exported asset: ${asset}`);
  }
});
