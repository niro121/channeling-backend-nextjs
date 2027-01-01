'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 767px)';
const subscribe = (changed: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};

/** A phone-sized screen: lists instead of tables. False while the server draws the page. */
export const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
