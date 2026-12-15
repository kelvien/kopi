import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const output = new URL('../out/', import.meta.url);
const html = readFileSync(new URL('start/index.html', output), 'utf8');

test('exports the phone entry page at /start/ and the gated order page at /', () => {
  assert.match(html, /<input\b[^>]*\bname="phone"/);
  assert.match(html, /<label\b[^>]*>Phone number<\/label>/);
  assert.match(html, /11 digits including the country code\./);
  // +1 is the default country code.
  assert.match(html, /<input\b[^>]*\btype="tel"[^>]*\bvalue="1"/);
  assert.match(html, /<div\b(?=[^>]*\bdata-position="left")(?=[^>]*\baria-hidden="true")[^>]*>\+<\/div>/);
  assert.match(html, /placeholder="1 \(234\) 567-8901"/);
  assert.doesNotMatch(html, /WhatsApp phone number/);
  // One phone field instead of a box per digit, so it fits narrow screens.
  assert.equal((html.match(/<input\b[^>]*\btype="tel"/g) ?? []).length, 1);
  assert.match(html, /<input\b[^>]*\btype="tel"[^>]*\bautocomplete="tel"|<input\b[^>]*\bautocomplete="tel"[^>]*\btype="tel"/i);
  assert.match(html, />Continue</);
  // Admins reveal the promo code field with this button; it isn't shown to begin with.
  assert.match(html, /<button\b[^>]*\btype="button"[^>]*>(?:(?!<\/button>)[\s\S])*Promo code \(optional\)/);
  assert.doesNotMatch(html, /<label\b[^>]*>Promo code \(optional\)<\/label>/);
  assert.doesNotMatch(html, /\bid="order-form"/);
  assert.doesNotMatch(html, /Public order queue|Recent orders/);
  const order = readFileSync(new URL('index.html', output), 'utf8');
  assert.match(order, /<div class="order-wordmark"><img\b(?=[^>]*\balt="")(?=[^>]*\bsrc="\/favicon\.png")[^>]*><span>KOPI<\/span><\/div>/);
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
  assert.match(html, /<h1 class="greeting__text">Welcome 👋<\/h1>[\s\S]*<label\b[^>]*>Phone number<\/label>/);
  // Starts covered so returning customers don't see the form before going to the order page.
  assert.match(html, /class="phone-check-overlay"[^>]*data-stage="full"/);
});

test('loads the current coffee bean at runtime instead of baking it into the HTML', () => {
  assert.doesNotMatch(html, /coffee beans are from|Mt\. Comfort/);
});

test('exports a gated order queue headed by the greeting', () => {
  const orders = readFileSync(new URL('orders/index.html', output), 'utf8');
  assert.doesNotMatch(orders, /Checking your access|Refresh order queue|Active orders, oldest first/);
  assert.match(orders, /<h1 class="greeting__text">Brewing patience…<\/h1>/);
  assert.doesNotMatch(orders, /Galatians/);
  // The coffee animation is the only loading indicator on arrival.
  assert.match(orders, /class="phone-check-overlay"[^>]*data-stage="full"/);
  assert.match(orders, /Something is brewing/);
});

test('prerenders greetings as readable heading text', () => {
  for (const [page, text] of [[html, 'Welcome 👋'], [
    readFileSync(new URL('orders/index.html', output), 'utf8'), 'Brewing patience…',
  ]]) {
    const heading = page.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/)?.[0];
    assert.equal(heading, `<h1 class="greeting__text">${text}</h1>`);
  }
});

test('exports a latte surface with white foam directly on the coffee', () => {
  assert.match(html, /class="phone-check-overlay__coffee"[^>]*><\/path><path class="phone-check-overlay__foam"/);
});

test('exports the same slower coffee transition on every covered page', () => {
  for (const path of ['start/index.html', 'index.html', 'orders/index.html']) {
    const page = readFileSync(new URL(path, output), 'utf8');
    const overlay = page.match(/<div\b[^>]*class="phone-check-overlay"[^>]*>/)?.[0];
    assert.ok(overlay, `Missing coffee cover on ${path}`);
    assert.match(overlay, /--phone-check-duration:1000ms/, path);
  }
});

test('prerenders the brewing dots without adding them to the announced message', () => {
  const order = readFileSync(new URL('index.html', output), 'utf8');
  assert.match(order, /Something is brewing<span class="phone-check-overlay__dots" aria-hidden="true">\.\.\.<\/span>/);
});

test('exports a non-indexed admin page that checks the saved phone for admin access', () => {
  const admin = readFileSync(new URL('manage/index.html', output), 'utf8');
  assert.match(admin, /<meta name="robots" content="noindex, nofollow"/);
  assert.match(admin, /Checking admin access/);
  assert.doesNotMatch(admin, /passcode/i);
  assert.throws(() => statSync(new URL('admin/index.html', output)));
});

test('exports referenced scripts, styles, and favicon', () => {
  const favicon = html.match(/<link\b[^>]*\brel="icon"[^>]*\bhref="([^"]+)"/)?.[1];
  assert.ok(favicon?.startsWith('/'), 'Missing favicon link');
  const darkFavicon = html.match(/<link\b(?=[^>]*\brel="icon")(?=[^>]*\bmedia="\(prefers-color-scheme: dark\)")(?=[^>]*\bhref="([^"]+)")[^>]*>/)?.[1];
  assert.equal(darkFavicon, '/favicon-dark.png');
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(([, path]) => path)
    .filter((path) => path.startsWith('/_next/') || path === favicon || path === darkFavicon);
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
  const apple = html.match(/<link\b[^>]*\brel="apple-touch-icon"[^>]*\bhref="([^"]+)"/)?.[1];
  assert.ok(apple?.startsWith('/'));
  for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable'], [180, 'apple']]) {
    const src = purpose === 'apple' ? apple : manifest.icons.find(
      (icon) => icon.sizes === `${size}x${size}` && icon.purpose.split(' ').includes(purpose),
    )?.src;
    assert.ok(src?.startsWith('/'), `Missing ${size}px ${purpose} icon`);
    const png = readFileSync(new URL(src.slice(1), output));
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size]);
  }
  assert.match(readFileSync(new URL('sw.js', output), 'utf8'), /addEventListener\('push'/);
});
