import type { Metadata } from 'next';
import { DropRecipientView } from './DropRecipientView';

export const metadata: Metadata = {
  title: 'Encrypted Share — Lyga',
  robots: { index: false, follow: false },
};

export default async function DropPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <DropRecipientView token={token} />;
}
