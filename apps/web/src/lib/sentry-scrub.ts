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

const SENSITIVE_SECRET_KEYS = new Set([
  'passcode',
  'urlsecret',
  'dropkey',
  'passcodewrappedkey',
]);

const SENSITIVE_HEADER_SUFFIX_RE = /(?:^|\.)(?:cookie|authorization|set[-_]cookie)$/i;

function scrubAttributeRecord(obj: Record<string, unknown> | undefined): void {
  if (!obj) return;
  for (const key of Object.keys(obj)) {
    const lower = key.toLowerCase();
    if (SENSITIVE_HEADER_SUFFIX_RE.test(lower)) {
      delete obj[key];
      continue;
    }
    if (SENSITIVE_SECRET_KEYS.has(lower)) {
      obj[key] = '[REDACTED_SECRET]';
      continue;
    }
    const val = obj[key];
    if (typeof val === 'string') {
      obj[key] = scrubE2eeUrl(val);
    } else if (Array.isArray(val)) {
      obj[key] = val.map((item) => (typeof item === 'string' ? scrubE2eeUrl(item) : item));
    } else if (val && typeof val === 'object' && 'value' in val) {
      const attrObj = val as { value: unknown };
      if (typeof attrObj.value === 'string') {
        attrObj.value = scrubE2eeUrl(attrObj.value);
      } else if (Array.isArray(attrObj.value)) {
        attrObj.value = attrObj.value.map((item) =>
          typeof item === 'string' ? scrubE2eeUrl(item) : item
        );
      }
    }
  }
}

export function scrubSentrySpan<
  T extends {
    name?: string;
    description?: string;
    attributes?: Record<string, unknown>;
    data?: Record<string, unknown>;
    links?: Array<{ attributes?: Record<string, unknown> }>;
  },
>(span: T): T {
  if (typeof span.name === 'string') {
    span.name = scrubE2eeUrl(span.name);
  }
  if (typeof span.description === 'string') {
    span.description = scrubE2eeUrl(span.description);
  }
  scrubAttributeRecord(span.attributes);
  scrubAttributeRecord(span.data);
  if (Array.isArray(span.links)) {
    for (const link of span.links) {
      scrubAttributeRecord(link.attributes);
    }
  }
  return span;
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
    scrubAttributeRecord(event.extra);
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
