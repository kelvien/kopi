'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Container, Group, Stack } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import Image from 'next/image';
import { installPromptPlatform } from './pwa';

export default function PwaInstallBanner() {
  const [platform, setPlatform] = useState(null);
  const [nativePrompt, setNativePrompt] = useState(null);
  const [hidden, setHidden] = useLocalStorage({ key: 'kopi-install-banner-hidden' });
  const bannerRef = useRef(null);
  const visible = Boolean(platform && !hidden);

  useEffect(() => {
    const currentPlatform = installPromptPlatform(window);
    setPlatform(currentPlatform);
    if (currentPlatform !== 'android') return;

    function capturePrompt(event) {
      event.preventDefault();
      setNativePrompt(event);
    }

    function installed() {
      setHidden(true);
      setNativePrompt(null);
    }

    window.addEventListener('beforeinstallprompt', capturePrompt);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', capturePrompt);
      window.removeEventListener('appinstalled', installed);
    };
  }, [setHidden]);

  useLayoutEffect(() => {
    if (!visible) return;
    const banner = bannerRef.current;
    const rootStyle = document.documentElement.style;
    function updateHeight() {
      rootStyle.setProperty('--install-banner-height', `${banner.getBoundingClientRect().height}px`);
    }

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(banner, { box: 'border-box' });
    return () => {
      observer.disconnect();
      rootStyle.removeProperty('--install-banner-height');
    };
  }, [visible]);

  async function install() {
    setNativePrompt(null);
    try {
      await nativePrompt.prompt();
      const { outcome } = await nativePrompt.userChoice;
      if (outcome === 'accepted') setHidden(true);
    } catch (error) {
      console.warn('Could not open the Kopi install dialog. Use the browser menu instead.', error);
    }
  }

  if (!visible) return null;

  return (
    <Container ref={bannerRef} component="aside" aria-label="App installation" size="xs" w="100%" className="pwa-install-banner">
      <Alert
        title={(
          <Group component="span" gap="xs" justify="space-between" wrap="nowrap">
            Install Kopi
            <Image src="/favicon.png" alt="" width={28} height={28} unoptimized />
          </Group>
        )}
        color="#795332"
        role="status"
        withCloseButton
        closeButtonLabel="Dismiss install notification"
        onClose={() => setHidden(true)}
        classNames={{ closeButton: 'pwa-install-banner__close' }}
        styles={{ label: { flex: 1 } }}
      >
        <Stack gap="xs" align="flex-start">
          <div>Our squirrel found a shortcut. Open Kopi from your Home Screen</div>
          {platform === 'ios' ? (
            <div>
              In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
              Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.
            </div>
          ) : nativePrompt ? (
            <Button type="button" size="compact-sm" color="#795332" onClick={install}>Install app</Button>
          ) : (
            <div>
              Open your browser menu and choose <strong>Install app</strong> or <strong>Add to home screen</strong>.
              If asked, tap <strong>Install</strong>.
            </div>
          )}
        </Stack>
      </Alert>
    </Container>
  );
}
