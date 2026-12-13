'use client';

import { useRouter } from 'next/navigation';
import { ActionIcon } from '@mantine/core';
import { clearStoredPhone } from './phone-cookie';

// Admin page navigation plus a development-only shortcut to clear the phone cookie.
export default function DevPhoneReset({ isAdmin = false, manage = false }) {
  const router = useRouter();
  const showReset = process.env.NODE_ENV === 'development';
  if (!showReset && !isAdmin) return null;
  return (
    <div className="page-actions">
      {isAdmin && (
        <ActionIcon
          type="button"
          variant="default"
          size="var(--page-action-size)"
          aria-label={manage ? 'Order coffee' : 'Manage'}
          title={manage ? 'Order coffee' : 'Manage'}
          onClick={() => router.push(manage ? '/' : '/manage/')}
        >
          {manage ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 2v2M14 2v2M4 7h16v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7Z" />
              <path d="M20 9h1a2 2 0 1 1 0 4h-1M4 21h16" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 8h18v12H3zM7 8V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v3M3 13h18M10 13v2h4v-2" />
            </svg>
          )}
        </ActionIcon>
      )}
      {showReset && (
        <ActionIcon
          type="button"
          variant="default"
          size="var(--page-action-size)"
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
      )}
    </div>
  );
}
