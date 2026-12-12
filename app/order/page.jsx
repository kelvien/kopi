'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// The order form moved to "/"; keeps old bookmarks, notifications, and Home Screen installs working.
export default function LegacyOrderPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/');
  }, [router]);
  return null;
}
