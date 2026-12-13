import { NextResponse } from 'next/server';
import { CURRENCY_PRICING, PLANS } from '@/lib/pricingplan';
import { MARKETING_SITE_URL } from '@/lib/seo';

export const dynamic = 'force-static';

export async function GET() {
  const gbp = CURRENCY_PRICING.gbp;
  const usd = CURRENCY_PRICING.usd;
  const eur = CURRENCY_PRICING.eur;

  const lines = [
    '# Pricing — Lyga',
    '',
    `Canonical URL: ${MARKETING_SITE_URL}/#pricing`,
    'Availability: Worldwide',
    `Currencies: Native billing in GBP (${gbp.symbol}), USD (${usd.symbol}), and EUR (${eur.symbol})`,
    '',
    `## ${PLANS.free.name}`,
    `- Price: ${gbp.freePriceLabel} / ${usd.freePriceLabel} / ${eur.freePriceLabel} per month (no card required)`,
    `- Max file size: ${PLANS.free.maxFileLabel} per file`,
    `- Active storage: ${PLANS.free.maxStorageLabel}`,
    `- File retention: ${PLANS.free.expiryLabel} rolling expiry (text notes and links stay)`,
    `- Paired devices: Up to ${PLANS.free.maxDevices}`,
    '- Share Links: 1 active Share Link (up to 24h)',
    '- Features: Unlimited notes, links, and code; client-side AES-256-GCM encryption; instant QR pairing',
    '',
    `## ${PLANS.pro.name}`,
    `- Price (GBP): ${gbp.proMonthlyLabel}/month Founder Rate (${gbp.proRegularMonthlyLabel} standard) or ${gbp.proYearlyTotalLabel} (${gbp.proYearlyMonthlyLabel}/month, ${PLANS.pro.yearlySaveLabel})`,
    `- Price (USD): ${usd.proMonthlyLabel}/month Founder Rate (${usd.proRegularMonthlyLabel} standard) or ${usd.proYearlyTotalLabel} (${usd.proYearlyMonthlyLabel}/month, ${PLANS.pro.yearlySaveLabel})`,
    `- Price (EUR): ${eur.proMonthlyLabel}/month Founder Rate (${eur.proRegularMonthlyLabel} standard) or ${eur.proYearlyTotalLabel} (${eur.proYearlyMonthlyLabel}/month, ${PLANS.pro.yearlySaveLabel})`,
    `- Max file size: ${PLANS.pro.maxFileLabel} per file`,
    `- Permanent storage: ${PLANS.pro.maxStorageLabel}`,
    '- File retention: Files and media never expire',
    `- Paired devices: Up to ${PLANS.pro.maxDevices}`,
    '- Share Links: Unlimited encrypted Share Links, up to 50-item albums, passcode lock, and burn-after-download',
    '- Features: Everything in Starter Free, Desktop Folder Auto-Save (Windows/Mac), 1-click iPhone HEIC to JPG conversion',
    '',
  ];

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
