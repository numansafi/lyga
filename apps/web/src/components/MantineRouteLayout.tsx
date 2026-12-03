import '@mantine/core/styles.css';
import { MantineProvider, createTheme } from '@mantine/core';
import type { ReactNode } from 'react';

const theme = createTheme({
  fontFamily: 'var(--font-sans), -apple-system, BlinkMacSystemFont, sans-serif',
  fontFamilyMonospace: 'var(--font-mono), monospace',
  primaryColor: 'spruce',
  colors: {
    spruce: [
      '#f0fdfa',
      '#ccfbf1',
      '#99f6e4',
      '#5eead4',
      '#2dd4bf',
      '#14b8a6',
      '#115e59',
      '#0d4743',
      '#093633',
      '#042220',
    ],
    crimson: [
      '#fff1f3',
      '#fde0e4',
      '#fbc0c9',
      '#f794a3',
      '#f0657b',
      '#dc3553',
      '#a51c30',
      '#821625',
      '#68111e',
      '#4d0c16',
    ],
    vermilion: [
      '#fef2f0',
      '#fde0db',
      '#fbc5bc',
      '#f7a394',
      '#f27c67',
      '#eb5f45',
      '#e14d2a',
      '#bf3b1c',
      '#9c2f16',
      '#782411',
    ],
  },
  defaultRadius: 'md',
});

export default function MantineRouteLayout({ children }: { children: ReactNode }) {
  return (
    <MantineProvider theme={theme} defaultColorScheme="light">
      {children}
    </MantineProvider>
  );
}
