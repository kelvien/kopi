'use client';

import { useRouter } from 'next/navigation';
import { ActionIcon } from '@mantine/core';
import { clearStoredPhone } from './phone-cookie';

// Development-only shortcut to sign out by clearing the phone cookie.
export default function DevPhoneReset() {
  const router = useRouter();
  if (process.env.NODE_ENV !== 'development') return null;
  return (
    <ActionIcon
      type="button"
      className="dev-phone-reset"
      variant="default"
      size={44}
      aria-label="Clear phone cookie (dev)"
      title="Clear phone cookie (dev)"
      onClick={() => {
        clearStoredPhone();
        router.replace('/start/');
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15.5 4.5a3 3 0 0 0 4 4 8 8 0 1 1-4-4Z" />
        <path d="M9 10h.01M7 14h.01M12 16h.01M15 12h.01" />
      </svg>
    </ActionIcon>
  );
}
