import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const output = new URL('../out/', import.meta.url);
const html = readFileSync(new URL('index.html', output), 'utf8');

test('exports a phone entry page and a separate gated order page', () => {
  assert.match(html, /<input\b[^>]*\bname="phone"/);
  assert.match(html, /WhatsApp phone number/);
  assert.equal((html.match(/aria-label="Phone number digit \d+ of 11"/g) ?? []).length, 11);
  assert.match(html, /autocomplete="tel"/i);
  assert.match(html, />Continue</);
  assert.doesNotMatch(html, /\bid="order-form"/);
  assert.doesNotMatch(html, /Public order queue|Recent orders/);
  const order = readFileSync(new URL('order/index.html', output), 'utf8');
  assert.match(order, /Checking phone number/);
  assert.doesNotMatch(order, /name="name"|name="phone"/);
  assert.doesNotMatch(order, /Clear phone cookie/);
});

test('shows a Welcome heading above the WhatsApp phone input', () => {
  assert.match(html, /<h1\b[^>]*>Welcome<\/h1>[\s\S]*<legend>WhatsApp phone number<\/legend>/);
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

test('exports the notification service worker and a Home Screen manifest', () => {
  assert.match(html, /<link\b[^>]*\brel="manifest"[^>]*\bhref="\/manifest\.webmanifest"/);
  const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', output), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.match(readFileSync(new URL('sw.js', output), 'utf8'), /addEventListener\('push'/);
});
