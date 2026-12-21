'use client';

import { useLayoutEffect } from 'react';

export default function ForceDarkTheme() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.theme;
    root.dataset.theme = 'dark';
    root.dataset.appHydrated = 'true';
    return () => {
      root.dataset.theme = previous === 'light' ? 'light' : 'dark';
    };
  }, []);
  return null;
}
