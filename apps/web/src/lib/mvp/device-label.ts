function detectOsName(ua: string): string {
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'Browser';
}

function detectBrowserName(ua: string): string | null {
  if (/Edg(?:A|iOS)?\//i.test(ua)) return 'Edge';
  if (/OPR\/|OPT\//i.test(ua)) return 'Opera';
  if (/Firefox\/|FxiOS\//i.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  return null;
}

export function sanitizeClientInstanceId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim();
  return /^[a-zA-Z0-9_-]{16,64}$/.test(clean) ? clean : undefined;
}

const LAST_DEVICE_ID_KEY = 'lyga_last_device_id';
const BROWSER_INSTANCE_ID_KEY = 'lyga_browser_id';
const EXTERNAL_LINK_PREVIEWS_KEY = 'lyga_external_link_previews';

export function getStoredDeviceId(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(LAST_DEVICE_ID_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setStoredDeviceId(deviceId: string): void {
  if (typeof localStorage === 'undefined' || !deviceId) return;
  try {
    localStorage.setItem(LAST_DEVICE_ID_KEY, deviceId);
  } catch {
    // ignore storage restriction
  }
}

export function clearDeviceIdentityStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LAST_DEVICE_ID_KEY);
    localStorage.removeItem(BROWSER_INSTANCE_ID_KEY);
    localStorage.removeItem(EXTERNAL_LINK_PREVIEWS_KEY);
  } catch {
    // ignore storage restriction
  }
}

export function getStoredBrowserInstanceId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return sanitizeClientInstanceId(window.localStorage.getItem(BROWSER_INSTANCE_ID_KEY));
  } catch {
    return undefined;
  }
}

export function setStoredBrowserInstanceId(clientId: string): void {
  const clean = sanitizeClientInstanceId(clientId);
  if (typeof window === 'undefined' || !clean) return;
  try {
    window.localStorage.setItem(BROWSER_INSTANCE_ID_KEY, clean);
  } catch {
    // ignore storage restriction
  }
}

export function getOrCreateBrowserInstanceId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const existing = sanitizeClientInstanceId(window.localStorage.getItem(BROWSER_INSTANCE_ID_KEY));
    if (existing) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(BROWSER_INSTANCE_ID_KEY, created);
    return created;
  } catch {
    return undefined;
  }
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(display-mode: standalone)')?.matches) return true;
    return (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

export function detectDeviceNameFromUserAgent(ua: string, isStandalone = false): string {
  const os = detectOsName(ua);
  if (isStandalone) {
    return os === 'Browser' ? 'Lyga App' : `${os} · App`;
  }
  const browser = detectBrowserName(ua);
  if (!browser || os === 'Browser') return browser ?? os;
  return `${os} · ${browser}`;
}

export function detectDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  return detectDeviceNameFromUserAgent(navigator.userAgent, isStandalonePwa());
}

/** Build query parameters (`deviceId`, `clientId`, `label`) for attaching or resolving this browser's device row. */
export function buildDeviceAttachParams(): URLSearchParams {
  const params = new URLSearchParams();
  const knownDeviceId = getStoredDeviceId();
  const clientId = getOrCreateBrowserInstanceId();
  if (knownDeviceId) params.set('deviceId', knownDeviceId);
  if (clientId) params.set('clientId', clientId);
  params.set('label', detectDeviceName());
  return params;
}

export function saveDeviceName(deviceId: string, name: string): string {
  const clean = name.trim().slice(0, 32) || detectDeviceName();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`lyga_dev_name_${deviceId}`, clean);
    } catch {
      // ignore storage restriction
    }
  }
  return clean;
}
