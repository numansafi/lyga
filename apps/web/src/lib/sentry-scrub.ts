/**
 * Scrubs E2EE workspace master key fragments (#wmk=... / #key=... / #k=...) from URLs
 * before any error or breadcrumb leaves the browser for Sentry.
 */
export function scrubE2eeUrl(raw: string): string {
  return raw.replace(/([#&](?:wmk|key|k)=)[^&\s]*/gi, '$1[REDACTED_KEY]');
}

const INJECTED_FRAME_RE = /^(?:ext:|<obscura:|(?:chrome|moz|safari|safari-web|edge)-extension:\/\/)/i;
const OPAQUE_SCRIPT_RE = /^(?:<script>|<anonymous>)$/i;

/**
 * Returns true when every stack frame belongs to a browser-injected runtime or
 * extension (e.g. `ext:core/...`, `<obscura:bootstrap>`, `chrome-extension://`)
 * with zero frames from the app itself.
 */
export function isThirdPartyInjectedError(event: {
  exception?: { values?: Array<{ stacktrace?: { frames?: Array<{ filename?: string }> } }> };
}): boolean {
  const frames =
    event.exception?.values?.flatMap((ex) => ex.stacktrace?.frames ?? []) ?? [];
  if (frames.length === 0) return false;

  let hasInjectedOrigin = false;
  for (const frame of frames) {
    const filename = frame.filename ?? '';
    if (INJECTED_FRAME_RE.test(filename)) {
      hasInjectedOrigin = true;
    } else if (!OPAQUE_SCRIPT_RE.test(filename)) {
      return false;
    }
  }
  return hasInjectedOrigin;
}

export function scrubSentryEvent<
  T extends {
    message?: string;
    transaction?: string;
    extra?: Record<string, unknown>;
    exception?: { values?: Array<{ value?: string }> };
    request?: { url?: string; headers?: Record<string, string>; data?: unknown };
    breadcrumbs?: Array<{ data?: Record<string, unknown>; message?: string }>;
    spans?: Array<{ description?: string; data?: Record<string, unknown> }>;
  },
>(event: T): T {
  const redactSensitiveKeys = (obj: Record<string, unknown> | undefined) => {
    if (!obj) return;
    for (const key of Object.keys(obj)) {
      const lower = key.toLowerCase();
      if (
        lower === 'passcode' ||
        lower === 'urlsecret' ||
        lower === 'dropkey' ||
        lower === 'passcodewrappedkey'
      ) {
        obj[key] = '[REDACTED_SECRET]';
      } else if (typeof obj[key] === 'string') {
        obj[key] = scrubE2eeUrl(obj[key]);
      }
    }
  };
  if (typeof event.message === 'string') {
    event.message = scrubE2eeUrl(event.message);
  }
  if (typeof event.transaction === 'string') {
    event.transaction = scrubE2eeUrl(event.transaction);
  }
  if (Array.isArray(event.exception?.values)) {
    for (const ex of event.exception.values) {
      if (typeof ex.value === 'string') {
        ex.value = scrubE2eeUrl(ex.value);
      }
    }
  }
  if (event.request?.url) {
    event.request.url = scrubE2eeUrl(event.request.url);
  }
  if (event.extra) {
    redactSensitiveKeys(event.extra);
  }
  if (event.request?.headers) {
    for (const headerKey of Object.keys(event.request.headers)) {
      const lower = headerKey.toLowerCase();
      if (lower === 'cookie' || lower === 'authorization' || lower === 'set-cookie') {
        delete event.request.headers[headerKey];
      }
    }
  }
  if (Array.isArray(event.breadcrumbs)) {
    for (const crumb of event.breadcrumbs) {
      if (typeof crumb.message === 'string') {
        crumb.message = scrubE2eeUrl(crumb.message);
      }
      if (crumb.data) {
        for (const key of ['url', 'from', 'to'] as const) {
          const val = crumb.data[key];
          if (typeof val === 'string') {
            crumb.data[key] = scrubE2eeUrl(val);
          }
        }
      }
    }
  }
  if (Array.isArray(event.spans)) {
    for (const span of event.spans) {
      if (typeof span.description === 'string') {
        span.description = scrubE2eeUrl(span.description);
      }
      if (span.data) {
        for (const [k, v] of Object.entries(span.data)) {
          if (typeof v === 'string') {
            span.data[k] = scrubE2eeUrl(v);
          }
        }
      }
    }
  }
  return event;
}
