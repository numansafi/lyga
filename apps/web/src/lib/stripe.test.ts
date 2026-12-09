import assert from 'node:assert/strict';
import test from 'node:test';
import { getAppWorkspaceUrl, getStripePriceId } from './stripe.ts';

test('getStripePriceId resolves currency-specific price IDs and returns null when unset', () => {
  const prev = {
    gbpMonthly: process.env.STRIPE_PRO_MONTHLY_PRICE_ID,
    gbpYearly: process.env.STRIPE_PRO_YEARLY_PRICE_ID,
    usdMonthly: process.env.STRIPE_PRO_MONTHLY_USD_PRICE_ID,
    usdYearly: process.env.STRIPE_PRO_YEARLY_USD_PRICE_ID,
    eurMonthly: process.env.STRIPE_PRO_MONTHLY_EUR_PRICE_ID,
    eurYearly: process.env.STRIPE_PRO_YEARLY_EUR_PRICE_ID,
  };

  try {
    process.env.STRIPE_PRO_MONTHLY_PRICE_ID = 'price_gbp_m';
    process.env.STRIPE_PRO_YEARLY_PRICE_ID = 'price_gbp_y';
    process.env.STRIPE_PRO_MONTHLY_USD_PRICE_ID = 'price_usd_m';
    process.env.STRIPE_PRO_YEARLY_USD_PRICE_ID = '';
    delete process.env.STRIPE_PRO_MONTHLY_EUR_PRICE_ID;
    process.env.STRIPE_PRO_YEARLY_EUR_PRICE_ID = 'price_eur_y';

    assert.equal(getStripePriceId('monthly', 'gbp'), 'price_gbp_m');
    assert.equal(getStripePriceId('yearly', 'gbp'), 'price_gbp_y');
    assert.equal(getStripePriceId('monthly', 'usd'), 'price_usd_m');
    assert.equal(getStripePriceId('yearly', 'usd'), null);
    assert.equal(getStripePriceId('monthly', 'eur'), null);
    assert.equal(getStripePriceId('yearly', 'eur'), 'price_eur_y');
  } finally {
    process.env.STRIPE_PRO_MONTHLY_PRICE_ID = prev.gbpMonthly;
    process.env.STRIPE_PRO_YEARLY_PRICE_ID = prev.gbpYearly;
    process.env.STRIPE_PRO_MONTHLY_USD_PRICE_ID = prev.usdMonthly;
    process.env.STRIPE_PRO_YEARLY_USD_PRICE_ID = prev.usdYearly;
    process.env.STRIPE_PRO_MONTHLY_EUR_PRICE_ID = prev.eurMonthly;
    process.env.STRIPE_PRO_YEARLY_EUR_PRICE_ID = prev.eurYearly;
  }
});

test('getAppWorkspaceUrl maps marketing and dev hosts to the workspace origin', () => {
  const prodReq = new Request('https://uselyga.com/api/billing/checkout', {
    headers: { 'x-forwarded-host': 'uselyga.com', 'x-forwarded-proto': 'https' },
  });
  assert.equal(getAppWorkspaceUrl(prodReq), 'https://app.uselyga.com');

  const devReq = new Request('https://dev.uselyga.com/api/billing/checkout', {
    headers: { 'x-forwarded-host': 'dev.uselyga.com', 'x-forwarded-proto': 'https' },
  });
  assert.equal(getAppWorkspaceUrl(devReq), 'https://dev.uselyga.com/app');
});
