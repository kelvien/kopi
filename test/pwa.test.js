import test from 'node:test';
import assert from 'node:assert/strict';
import { installPromptPlatform } from '../app/pwa.js';

const android = { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8)' };
const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' };
const ipadDesktopMode = { userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 };

function browser(navigator, { standalone = false, secure = true } = {}) {
  return {
    navigator,
    isSecureContext: secure,
    matchMedia: (query) => ({ matches: standalone && query === '(display-mode: standalone)' }),
  };
}

test('offers Android and iOS install instructions, including on iPads using a desktop user agent', () => {
  assert.equal(installPromptPlatform(browser(android)), 'android');
  assert.equal(installPromptPlatform(browser({ userAgentData: { platform: 'Android' } })), 'android');
  assert.equal(installPromptPlatform(browser(iphone)), 'ios');
  assert.equal(installPromptPlatform(browser(ipadDesktopMode)), 'ios');
});

test('does not offer installation inside the installed app', () => {
  assert.equal(installPromptPlatform(browser(android, { standalone: true })), null);
  assert.equal(installPromptPlatform(browser({ ...iphone, standalone: true })), null);
});

test('does not offer a mobile install prompt on desktop or insecure origins', () => {
  assert.equal(installPromptPlatform(browser({ ...ipadDesktopMode, maxTouchPoints: 0 })), null);
  assert.equal(installPromptPlatform(browser(android, { secure: false })), null);
});
