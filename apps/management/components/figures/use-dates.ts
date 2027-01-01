'use client';

import { useCallback, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/** The chosen dates live in the address (?from&to), so the server loads the figures and Back works. */
export function useDates() {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, start] = useTransition();
  const change = useCallback((from: string, to: string) => start(() => router.replace(`${pathname}?${new URLSearchParams({ from, to })}`, { scroll: false })), [router, pathname]);
  const refresh = useCallback(() => start(() => router.refresh()), [router]);
  return { loading, change, refresh };
}
