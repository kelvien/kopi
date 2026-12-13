import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const output = new URL('../out/', import.meta.url);
const html = readFileSync(new URL('start/index.html', output), 'utf8');

test('exports the phone entry page at /start/ and the gated order page at /', () => {
  assert.match(html, /<input\b[^>]*\bname="phone"/);
  assert.match(html, /<label\b[^>]*>Phone number<\/label>/);
  assert.doesNotMatch(html, /WhatsApp phone number/);
  // One phone field instead of a box per digit, so it fits narrow screens.
  assert.equal((html.match(/<input\b[^>]*\btype="tel"/g) ?? []).length, 1);
  assert.match(html, /<input\b[^>]*\btype="tel"[^>]*\bautocomplete="tel"|<input\b[^>]*\bautocomplete="tel"[^>]*\btype="tel"/i);
  assert.match(html, />Continue</);
  assert.doesNotMatch(html, /\bid="order-form"/);
  assert.doesNotMatch(html, /Public order queue|Recent orders/);
  const order = readFileSync(new URL('index.html', output), 'utf8');
  assert.match(order, /Checking phone number/);
  assert.doesNotMatch(order, /name="name"|name="phone"/);
  assert.doesNotMatch(order, /Clear phone cookie/);
  // /order/ only redirects old links and installs to the order page.
  const legacy = readFileSync(new URL('order/index.html', output), 'utf8');
  assert.doesNotMatch(legacy, /Phone number|Checking phone number/);
  const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', output), 'utf8'));
  assert.equal(manifest.start_url, '/');
});

test('shows a Welcome heading above the phone input', () => {
  assert.match(html, /<h1\b[^>]*aria-label="Welcome"[^>]*>[\s\S]*<\/h1>[\s\S]*<label\b[^>]*>Phone number<\/label>/);
  // Starts covered so returning customers don't see the form before going to the order page.
  assert.match(html, /class="phone-check-overlay"[^>]*data-stage="full"/);
});

test('loads the current coffee bean at runtime instead of baking it into the HTML', () => {
  assert.doesNotMatch(html, /coffee beans are from|Mt\. Comfort/);
});

test('exports a gated order queue headed by the calligraphic greeting', () => {
  const orders = readFileSync(new URL('orders/index.html', output), 'utf8');
  assert.match(orders, /Checking your access and loading orders/);
  assert.match(orders, /<h1 class="greeting__text" aria-label="Patience is virtue"/);
  assert.doesNotMatch(orders, /Galatians/);
  // The queue starts fully covered, so nothing shows before the customer's order is confirmed.
  assert.match(orders, /class="phone-check-overlay"[^>]*data-stage="full"/);
});

test('prerenders pen strokes in writing order, paused until the page is uncovered', () => {
  for (const [page, text] of [[html, 'Welcome'], [
    readFileSync(new URL('orders/index.html', output), 'utf8'), 'Patience is virtue',
  ]]) {
    const heading = page.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/)?.[0];
    assert.ok(heading?.includes(`aria-label="${text}"`));
    assert.match(heading, /data-ready="false"/);
    assert.match(heading, /<svg\b[^>]*aria-hidden="true"/);
    const strokes = [...heading.matchAll(/<path\b[^>]*pathLength="1"[^>]*style="--stroke-delay:([\d.]+)s;--stroke-duration:([\d.]+)s"/g)];
    assert.ok(strokes.length > text.replaceAll(' ', '').length);
    let end = 0;
    for (const [, delay, duration] of strokes) {
      assert.ok(Number(duration) > 0);
      assert.ok(Number(delay) >= end - 1e-10, 'Pen strokes must not draw simultaneously');
      end = Number(delay) + Number(duration);
    }
    assert.ok(end >= 2.6 && end <= 5.15);
  }
});

test('exports a latte surface with white foam above the coffee', () => {
  assert.match(html, /class="phone-check-overlay__coffee"[\s\S]*class="phone-check-overlay__crema"[\s\S]*class="phone-check-overlay__foam"/);
  assert.ok(statSync(new URL('fonts/handwriting-OFL.txt', output)).isFile());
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
