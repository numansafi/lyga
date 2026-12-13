import { NextResponse } from 'next/server';
import { CURRENCY_PRICING, PLANS } from '@/lib/pricingplan';
import {
  MARKETING_SITE_URL,
  SEO_COMPARISONS,
  SEO_GUIDES,
  SITE_DESCRIPTION,
  SITE_FAQS,
} from '@/lib/seo';

export const dynamic = 'force-static';

export async function GET() {
  const lines = [
    '# Lyga',
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    'Lyga is a personal cross-device encrypted feed ("DM yourself the important stuff") for moving full-resolution 4K videos, RAW photos, links, code snippets, and files between any phone and computer without desktop installs or media compression.',
    '',
    '## Plans & Limits',
    `Available worldwide with native billing in GBP (${CURRENCY_PRICING.gbp.proMonthlyLabel}/mo or ${CURRENCY_PRICING.gbp.proYearlyTotalLabel}), USD (${CURRENCY_PRICING.usd.proMonthlyLabel}/mo or ${CURRENCY_PRICING.usd.proYearlyTotalLabel}), and EUR (${CURRENCY_PRICING.eur.proMonthlyLabel}/mo or ${CURRENCY_PRICING.eur.proYearlyTotalLabel}).`,
    `- **${PLANS.free.name} (${PLANS.free.priceLabel} / ${CURRENCY_PRICING.usd.freePriceLabel} / ${CURRENCY_PRICING.eur.freePriceLabel}):** Unlimited text, links, and code; files up to ${PLANS.free.maxFileLabel} each; ${PLANS.free.maxStorageLabel} active storage; ${PLANS.free.expiryLabel} rolling expiry; ${PLANS.free.maxDevices} paired devices; 1 active 24h Share Link.`,
    `- **${PLANS.pro.name} (${CURRENCY_PRICING.gbp.proMonthlyLabel}/mo · ${CURRENCY_PRICING.usd.proMonthlyLabel}/mo · ${CURRENCY_PRICING.eur.proMonthlyLabel}/mo):** Files up to ${PLANS.pro.maxFileLabel} each; ${PLANS.pro.maxStorageLabel} permanent storage; up to ${PLANS.pro.maxDevices} paired devices; Desktop Folder Auto-Save; 1-click HEIC to JPG conversion; unlimited encrypted Share Links (up to 50-item albums, passcode locks, and burn-after-download).`,
    '',
    '## Security & Architecture',
    '- Client-side AES-256-GCM encryption in the browser before upload.',
    '- Workspace Master Key (#wmk=) and public Share Link decryption keys (#key=) remain in URL fragments and client storage, never sent to the server.',
    '- Instant QR code pairing in any modern browser across iOS, Android, Windows, macOS, and Linux.',
    '',
    '## Key Pages',
    `- [Home](${MARKETING_SITE_URL}/): Overview, interactive cross-device demo, comparison table, pricing, and FAQ.`,
    `- [Pricing (Markdown)](${MARKETING_SITE_URL}/pricing.md): Machine-readable plan limits and pricing.`,
    `- [Security](${MARKETING_SITE_URL}/security): How client-side encryption, #wmk= keys, #key= Share Links, and Shared Device mode work.`,
    `- [Guides](${MARKETING_SITE_URL}/guides): Cross-device transfer workflows.`,
    ...SEO_GUIDES.map(
      (guide) => `- [${guide.title}](${MARKETING_SITE_URL}/guides/${guide.slug}): ${guide.metaDescription}`
    ),
    `- [Comparisons](${MARKETING_SITE_URL}/compare): Side-by-side comparisons with alternatives.`,
    ...SEO_COMPARISONS.map(
      (item) => `- [${item.title}](${MARKETING_SITE_URL}/compare/${item.slug}): ${item.metaDescription}`
    ),
    `- [Privacy Policy](${MARKETING_SITE_URL}/privacy)`,
    `- [Terms of Service](${MARKETING_SITE_URL}/terms)`,
    '',
    '## Frequently Asked Questions',
    ...SITE_FAQS.flatMap((faq) => [`### ${faq.question}`, faq.answer, '']),
  ];

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
