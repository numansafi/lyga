export type SupportedCurrency = 'gbp' | 'usd' | 'eur';

export const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = ['gbp', 'usd', 'eur'];

export interface CurrencyPricePlan {
  code: SupportedCurrency;
  isoCurrency: 'GBP' | 'USD' | 'EUR';
  shortLabel: string;
  label: string;
  symbol: string;
  freePriceLabel: string;
  proMonthlyNum: number;
  proMonthlyLabel: string;
  proRegularMonthlyLabel: string;
  proYearlyNum: number;
  proYearlyTotalAmountLabel: string;
  proYearlyTotalLabel: string;
  proYearlyMonthlyLabel: string;
}

export const CURRENCY_PRICING: Record<SupportedCurrency, CurrencyPricePlan> = {
  gbp: {
    code: 'gbp',
    isoCurrency: 'GBP',
    shortLabel: 'GBP',
    label: 'GBP £',
    symbol: '£',
    freePriceLabel: '£0',
    proMonthlyNum: 5,
    proMonthlyLabel: '£5',
    proRegularMonthlyLabel: '£8/mo',
    proYearlyNum: 45,
    proYearlyTotalAmountLabel: '£45',
    proYearlyTotalLabel: '£45/year',
    proYearlyMonthlyLabel: '£3.75',
  },
  usd: {
    code: 'usd',
    isoCurrency: 'USD',
    shortLabel: 'USD',
    label: 'USD $',
    symbol: '$',
    freePriceLabel: '$0',
    proMonthlyNum: 6,
    proMonthlyLabel: '$6',
    proRegularMonthlyLabel: '$10/mo',
    proYearlyNum: 54,
    proYearlyTotalAmountLabel: '$54',
    proYearlyTotalLabel: '$54/year',
    proYearlyMonthlyLabel: '$4.50',
  },
  eur: {
    code: 'eur',
    isoCurrency: 'EUR',
    shortLabel: 'EUR',
    label: 'EUR €',
    symbol: '€',
    freePriceLabel: '€0',
    proMonthlyNum: 6,
    proMonthlyLabel: '€6',
    proRegularMonthlyLabel: '€9/mo',
    proYearlyNum: 54,
    proYearlyTotalAmountLabel: '€54',
    proYearlyTotalLabel: '€54/year',
    proYearlyMonthlyLabel: '€4.50',
  },
};

export function parseCurrency(value: unknown): SupportedCurrency {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'usd' || normalized === 'eur' || normalized === 'gbp') {
      return normalized;
    }
  }
  return 'gbp';
}

const EUROZONE_COUNTRY_CODES = new Set([
  'AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
]);

const EUROZONE_TIMEZONE_PREFIXES = [
  'Europe/Amsterdam', 'Europe/Athens', 'Europe/Berlin', 'Europe/Bratislava',
  'Europe/Brussels', 'Europe/Dublin', 'Europe/Helsinki', 'Europe/Lisbon',
  'Europe/Ljubljana', 'Europe/Luxembourg', 'Europe/Madrid', 'Europe/Malta',
  'Europe/Paris', 'Europe/Riga', 'Europe/Rome', 'Europe/Tallinn',
  'Europe/Vienna', 'Europe/Vilnius', 'Europe/Zagreb',
];

export function detectCurrencyFromLocale(
  locales?: readonly string[] | string | null,
  timeZone?: string | null
): SupportedCurrency {
  const tz = (timeZone ?? '').trim();
  if (tz === 'Europe/London' || tz === 'Europe/Belfast') return 'gbp';
  if (tz.startsWith('America/') || tz.startsWith('US/') || tz.startsWith('Pacific/Honolulu')) {
    return 'usd';
  }
  if (EUROZONE_TIMEZONE_PREFIXES.some((prefix) => tz === prefix)) {
    return 'eur';
  }

  const list = Array.isArray(locales) ? locales : locales ? [locales] : [];
  for (const raw of list) {
    const locale = String(raw).trim();
    if (!locale) continue;
    const parts = locale.split(/[-_]/);
    const region = parts.length > 1 ? parts[parts.length - 1].toUpperCase() : '';
    if (region === 'GB' || region === 'UK') return 'gbp';
    if (region === 'US') return 'usd';
    if (EUROZONE_COUNTRY_CODES.has(region)) return 'eur';
    const lang = parts[0].toLowerCase();
    if (['de', 'fr', 'es', 'it', 'nl', 'fi', 'el', 'pt'].includes(lang) && region !== 'BR') {
      return 'eur';
    }
  }

  return 'gbp';
}

export function detectBrowserCurrency(): SupportedCurrency {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'gbp';
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
    return detectCurrencyFromLocale(langs, tz);
  } catch {
    return 'gbp';
  }
}

/** Single source of truth for Lyga plan pricing, limits, and display labels. */
export const PLANS = {
  free: {
    id: 'free',
    name: 'Starter',
    shortName: 'Free',
    priceGbp: 0,
    priceLabel: '£0',
    billingPeriodLabel: '/ month',
    maxFileBytes: 250 * 1024 * 1024,
    maxFileLabel: '250 MB',
    maxStorageBytes: 1 * 1024 * 1024 * 1024,
    maxStorageLabel: '1 GB',
    maxDevices: 2,
    expiryDays: 3,
    expiryLabel: '3 days',
  },
  pro: {
    id: 'pro',
    name: 'Pro Founder Spot',
    shortName: 'Pro',
    priceGbp: 5,
    priceLabel: '£5',
    regularPriceLabel: '£8/mo',
    billingPeriodLabel: '/ month',
    yearlyPriceGbp: 45,
    yearlyMonthlyLabel: '£3.75',
    yearlyTotalLabel: '£45/year',
    yearlySaveLabel: 'Save 25%',
    maxFileBytes: 5 * 1024 * 1024 * 1024,
    maxFileLabel: '5 GB',
    maxStorageBytes: 100 * 1024 * 1024 * 1024,
    maxStorageLabel: '100 GB',
    maxDevices: 5,
    expiryDays: null,
    expiryLabel: 'Never',
  },
} as const;
