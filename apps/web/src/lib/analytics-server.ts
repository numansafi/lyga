/** Server-side PostHog capture helper for trusted backend routes (e.g. Stripe webhooks). */
export async function captureServerEvent(params: {
  distinctId: string;
  event: string;
  properties?: Record<string, string | number | boolean>;
  personProperties?: Record<string, string | number | boolean>;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  if (!key || !params.distinctId) return;

  const host = (process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || 'https://eu.i.posthog.com').replace(
    /\/+$/,
    ''
  );
  const fetchFn = params.fetchImpl ?? fetch;

  try {
    await fetchFn(`${host}/capture/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: key,
        event: params.event,
        distinct_id: params.distinctId,
        properties: {
          ...params.properties,
          ...(params.personProperties ? { $set: params.personProperties } : {}),
          $lib: 'lyga-server',
        },
      }),
    });
  } catch {
    // Analytics must never break webhook or API execution.
  }
}
