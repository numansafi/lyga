import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: { absolute: 'My Lyga' },
  robots: { index: false, follow: false },
};

export { default } from '@/components/MantineRouteLayout';
