import type { Metadata } from 'next';
import { TryDropClient } from './TryDropClient';

export const metadata: Metadata = {
  title: 'Encrypted Demo Drop — Lyga',
  description: 'Decrypted locally in your browser with AES-256-GCM.',
  robots: { index: false, follow: false },
};

export default function TryDropPage() {
  return <TryDropClient />;
}
