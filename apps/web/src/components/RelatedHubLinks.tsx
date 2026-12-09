import Link from 'next/link';
import styles from '@/app/SeoPages.module.css';

type HubKey = 'guides' | 'security' | 'compare';

const HUB_LINKS: readonly { key: HubKey; href: string; label: string }[] = [
  { key: 'guides', href: '/guides', label: 'Transfer Guides →' },
  { key: 'security', href: '/security', label: 'Security & Encryption →' },
  { key: 'compare', href: '/compare', label: 'Compare Alternatives →' },
];

export function RelatedHubLinks({ current }: { current: HubKey }) {
  const siblingHubs = HUB_LINKS.filter((item) => item.key !== current);

  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Related pages</h2>
      <div className={styles.relatedRow}>
        {siblingHubs.map((hub) => (
          <Link key={hub.key} href={hub.href} className={styles.relatedPill}>
            {hub.label}
          </Link>
        ))}
        <Link href="/privacy" className={styles.relatedPill}>
          Privacy Policy
        </Link>
        <Link href="/terms" className={styles.relatedPill}>
          Terms of Service
        </Link>
      </div>
    </section>
  );
}
