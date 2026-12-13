import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isThirdPartyInjectedError,
  scrubE2eeUrl,
  scrubSentryEvent,
  scrubSentrySpan,
} from './sentry-scrub.ts';

test('scrubE2eeUrl redacts #wmk, #key, #k and multi-param fragments while preserving path and query', () => {
  assert.equal(
    scrubE2eeUrl('https://lyga.app/pair?code=ABCD1234#wmk=secretBase64Key'),
    'https://lyga.app/pair?code=ABCD1234#wmk=[REDACTED_KEY]'
  );
  assert.equal(
    scrubE2eeUrl('https://lyga.app/drop#key=dropSecretKey'),
    'https://lyga.app/drop#key=[REDACTED_KEY]'
  );
  assert.equal(
    scrubE2eeUrl('https://lyga.app/app#tab=all&wmk=multiParamKey'),
    'https://lyga.app/app#tab=all&wmk=[REDACTED_KEY]'
  );
  assert.equal(
    scrubE2eeUrl('https://lyga.app/app#k=legacyKey'),
    'https://lyga.app/app#k=[REDACTED_KEY]'
  );
  assert.equal(
    scrubE2eeUrl('https://lyga.app/app?tab=media'),
    'https://lyga.app/app?tab=media'
  );
});

test('scrubSentryEvent redacts request URLs, headers, messages, exceptions, and breadcrumbs', () => {
  const event = scrubSentryEvent({
    message: 'Failed at https://lyga.app/pair#wmk=msgSecret',
    exception: {
      values: [{ value: 'Error on https://lyga.app/drop#key=exSecret' }],
    },
    request: {
      url: 'https://lyga.app/pair?code=XYZ#wmk=superSecret',
      headers: { cookie: 'sb=123', authorization: 'Bearer abc', host: 'lyga.app' },
    },
    breadcrumbs: [
      {
        message: 'Navigated to https://lyga.app/pair#wmk=superSecret',
        data: {
          from: 'https://lyga.app/app#wmk=superSecret',
          to: 'https://lyga.app/pair?code=XYZ#wmk=superSecret',
        },
      },
    ],
  });

  assert.equal(event.message, 'Failed at https://lyga.app/pair#wmk=[REDACTED_KEY]');
  assert.equal(
    event.exception?.values?.[0]?.value,
    'Error on https://lyga.app/drop#key=[REDACTED_KEY]'
  );
  assert.equal(event.request?.url, 'https://lyga.app/pair?code=XYZ#wmk=[REDACTED_KEY]');
  assert.equal(event.request?.headers?.cookie, undefined);
  assert.equal(event.request?.headers?.authorization, undefined);
  assert.equal(event.request?.headers?.host, 'lyga.app');
  assert.equal(
    event.breadcrumbs?.[0]?.message,
    'Navigated to https://lyga.app/pair#wmk=[REDACTED_KEY]'
  );
  assert.equal(event.breadcrumbs?.[0]?.data?.from, 'https://lyga.app/app#wmk=[REDACTED_KEY]');
  assert.equal(
    event.breadcrumbs?.[0]?.data?.to,
    'https://lyga.app/pair?code=XYZ#wmk=[REDACTED_KEY]'
  );
});

test('scrubSentryEvent scrubs transaction names, spans, and capitalized headers', () => {
  const tx = scrubSentryEvent({
    transaction: 'https://lyga.app/pair?code=XYZ#wmk=txSecret',
    request: {
      headers: {
        Cookie: 'lyga_ws=abc',
        Authorization: 'Bearer xyz',
        'Set-Cookie': 'lyga_auth=def',
        'User-Agent': 'Chrome',
      },
    },
    spans: [
      {
        description: 'GET https://lyga.app/pair?code=XYZ#wmk=spanSecret',
        data: {
          url: 'https://lyga.app/drop#key=spanDataSecret',
          method: 'GET',
        },
      },
    ],
  });

  assert.equal(tx.transaction, 'https://lyga.app/pair?code=XYZ#wmk=[REDACTED_KEY]');
  assert.equal(tx.request?.headers?.Cookie, undefined);
  assert.equal(tx.request?.headers?.Authorization, undefined);
  assert.equal(tx.request?.headers?.['Set-Cookie'], undefined);
  assert.equal(tx.request?.headers?.['User-Agent'], 'Chrome');
  assert.equal(
    tx.spans?.[0]?.description,
    'GET https://lyga.app/pair?code=XYZ#wmk=[REDACTED_KEY]'
  );
  assert.equal(tx.spans?.[0]?.data?.url, 'https://lyga.app/drop#key=[REDACTED_KEY]');
  assert.equal(tx.spans?.[0]?.data?.method, 'GET');
});

test('scrubSentryEvent redacts passcode and dropKey from extra while preserving public token path', () => {
  const ev = scrubSentryEvent({
    request: {
      url: 'https://lyga.app/drop/tok_1234567890abcdef#key=urlSecretFactor',
    },
    extra: {
      passcode: '123456',
      dropKey: 'plainRawDropKey',
      dropUrl: 'https://lyga.app/drop/tok_1234567890abcdef#key=anotherKey',
      safeCount: 3,
    },
  });

  assert.equal(
    ev.request?.url,
    'https://lyga.app/drop/tok_1234567890abcdef#key=[REDACTED_KEY]'
  );
  assert.equal(ev.extra?.passcode, '[REDACTED_SECRET]');
  assert.equal(ev.extra?.dropKey, '[REDACTED_SECRET]');
  assert.equal(
    ev.extra?.dropUrl,
    'https://lyga.app/drop/tok_1234567890abcdef#key=[REDACTED_KEY]'
  );
  assert.equal(ev.extra?.safeCount, 3);
});

test('isThirdPartyInjectedError detects Deno/Obscura and extension-only stacktraces', () => {
  assert.equal(
    isThirdPartyInjectedError({
      exception: {
        values: [
          {
            stacktrace: {
              frames: [
                { filename: 'ext:core/01_core.js' },
                { filename: '<script>' },
                { filename: '<obscura:bootstrap>' },
                { filename: '<script>' },
              ],
            },
          },
        ],
      },
    }),
    true
  );

  assert.equal(
    isThirdPartyInjectedError({
      exception: {
        values: [
          {
            stacktrace: {
              frames: [{ filename: 'chrome-extension://abcdef/content.js' }],
            },
          },
        ],
      },
    }),
    true
  );
});

test('isThirdPartyInjectedError keeps app errors, mixed stacks, and stackless events', () => {
  assert.equal(
    isThirdPartyInjectedError({
      exception: {
        values: [
          {
            stacktrace: {
              frames: [
                { filename: '<script>' },
                { filename: 'https://uselyga.com/_next/static/chunks/app.js' },
              ],
            },
          },
        ],
      },
    }),
    false
  );

  assert.equal(
    isThirdPartyInjectedError({
      exception: {
        values: [{ stacktrace: { frames: [{ filename: '<script>' }] } }],
      },
    }),
    false
  );

  assert.equal(isThirdPartyInjectedError({}), false);
});

test('scrubSentrySpan redacts E2EE fragments, sensitive headers, and secret attributes on streamed spans', () => {
  const span = scrubSentrySpan({
    trace_id: 'trace-1',
    span_id: 'span-1',
    name: 'GET https://lyga.app/pair?code=XYZ#wmk=streamSecret',
    start_timestamp: 1000,
    status: 'ok' as const,
    is_segment: true,
    attributes: {
      'url.full': 'https://lyga.app/drop/tok_123#key=dropSecret',
      'http.url': { value: 'https://lyga.app/app#k=wrappedSecret' },
      'http.request.header.cookie': 'lyga_ws=abc',
      'http.request.header.authorization': 'Bearer xyz',
      'http.response.header.set_cookie': 'lyga_auth=def',
      passcode: '123456',
      dropKey: 'rawDropKey',
      redirects: ['https://lyga.app/pair#wmk=arrSecret', 'https://lyga.app/app'],
      'http.method': 'GET',
      'http.status_code': 200,
    } as Record<string, unknown>,
  });

  assert.equal(span.name, 'GET https://lyga.app/pair?code=XYZ#wmk=[REDACTED_KEY]');
  assert.equal(span.attributes['url.full'], 'https://lyga.app/drop/tok_123#key=[REDACTED_KEY]');
  assert.deepEqual(span.attributes['http.url'], {
    value: 'https://lyga.app/app#k=[REDACTED_KEY]',
  });
  assert.equal(span.attributes['http.request.header.cookie'], undefined);
  assert.equal(span.attributes['http.request.header.authorization'], undefined);
  assert.equal(span.attributes['http.response.header.set_cookie'], undefined);
  assert.equal(span.attributes.passcode, '[REDACTED_SECRET]');
  assert.equal(span.attributes.dropKey, '[REDACTED_SECRET]');
  assert.deepEqual(span.attributes.redirects, [
    'https://lyga.app/pair#wmk=[REDACTED_KEY]',
    'https://lyga.app/app',
  ]);
  assert.equal(span.attributes['http.method'], 'GET');
  assert.equal(span.attributes['http.status_code'], 200);
});
