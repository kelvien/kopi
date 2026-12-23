export function isIos(navigator) {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalone(navigator, browser) {
  return navigator.standalone === true || browser.matchMedia?.('(display-mode: standalone)').matches;
}

export function installPromptPlatform(browser) {
  const { navigator } = browser;
  if (!browser.isSecureContext || isStandalone(navigator, browser)) return null;
  if (isIos(navigator)) return 'ios';
  if (navigator.userAgentData?.platform === 'Android' || /Android/.test(navigator.userAgent)) return 'android';
  return null;
}
