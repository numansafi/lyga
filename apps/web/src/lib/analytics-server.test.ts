import assert from 'node:assert/strict';
import test from 'node:test';
import { captureServerEvent } from './analytics-server.ts';

test('captureServerEvent no-ops when NEXT_PUBLIC_POSTHOG_KEY is unset', async () => {
  const prevKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
  let called = false;
  try {
    await captureServerEvent({
      distinctId: 'user-1',
      event: 'pro_upgraded',
      fetchImpl: async () => {
        called = true;
        return new Response('ok');
      },
    });
    assert.equal(called, false);
  } finally {
    if (prevKey !== undefined) process.env.NEXT_PUBLIC_POSTHOG_KEY = prevKey;
  }
});

test('captureServerEvent posts event payload and swallows network errors', async () => {
  const prevKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const prevHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test_key';
  process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://eu.i.posthog.com/';

  let capturedUrl = '';
  let capturedBody: Record<string, unknown> | null = null;
  try {
    await captureServerEvent({
      distinctId: 'user-123',
      event: 'pro_upgraded',
      properties: { source: 'stripe_webhook' },
      personProperties: { plan: 'pro' },
      fetchImpl: async (input, init) => {
        capturedUrl = String(input);
        capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response('{"status":"Ok"}', { status: 200 });
      },
    });
    assert.equal(capturedUrl, 'https://eu.i.posthog.com/capture/');
    assert.equal(capturedBody?.['api_key'], 'phc_test_key');
    assert.equal(capturedBody?.['event'], 'pro_upgraded');
    assert.equal(capturedBody?.['distinct_id'], 'user-123');
    assert.deepEqual((capturedBody?.['properties'] as Record<string, unknown>)?.['$set'], {
      plan: 'pro',
    });

    await captureServerEvent({
      distinctId: 'user-123',
      event: 'pro_cancelled',
      fetchImpl: async () => {
        throw new Error('network down');
      },
    });
  } finally {
    if (prevKey !== undefined) process.env.NEXT_PUBLIC_POSTHOG_KEY = prevKey;
    else delete process.env.NEXT_PUBLIC_POSTHOG_KEY;
    if (prevHost !== undefined) process.env.NEXT_PUBLIC_POSTHOG_HOST = prevHost;
    else delete process.env.NEXT_PUBLIC_POSTHOG_HOST;
  }
});
