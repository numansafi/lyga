import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CURRENCY_PRICING,
  detectCurrencyFromLocale,
  parseCurrency,
} from './pricingplan.ts';

test('parseCurrency normalizes supported currencies and defaults to gbp', () => {
  assert.equal(parseCurrency('USD'), 'usd');
  assert.equal(parseCurrency(' eur '), 'eur');
  assert.equal(parseCurrency('gbp'), 'gbp');
  assert.equal(parseCurrency('jpy'), 'gbp');
  assert.equal(parseCurrency(null), 'gbp');
});

test('detectCurrencyFromLocale maps UK, US, and Eurozone locales/timezones accurately', () => {
  assert.equal(detectCurrencyFromLocale(['en-US'], 'America/New_York'), 'usd');
  assert.equal(detectCurrencyFromLocale(['en-GB'], 'Europe/London'), 'gbp');
  assert.equal(detectCurrencyFromLocale(['de-DE'], 'Europe/Berlin'), 'eur');
  assert.equal(detectCurrencyFromLocale(['fr'], 'Europe/Paris'), 'eur');
  assert.equal(detectCurrencyFromLocale(['en'], 'America/Los_Angeles'), 'usd');
  assert.equal(detectCurrencyFromLocale([], ''), 'gbp');
});

test('CURRENCY_PRICING defines consistent monthly and yearly totals for GBP, USD, and EUR', () => {
  assert.equal(CURRENCY_PRICING.gbp.proMonthlyLabel, '£5');
  assert.equal(CURRENCY_PRICING.gbp.proYearlyTotalLabel, '£45/year');
  assert.equal(CURRENCY_PRICING.usd.proMonthlyLabel, '$6');
  assert.equal(CURRENCY_PRICING.usd.proYearlyTotalLabel, '$54/year');
  assert.equal(CURRENCY_PRICING.eur.proMonthlyLabel, '€6');
  assert.equal(CURRENCY_PRICING.eur.proYearlyTotalLabel, '€54/year');
});
