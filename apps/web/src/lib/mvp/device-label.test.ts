import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  buildDeviceAttachParams,
  clearDeviceIdentityStorage,
  detectDeviceName,
  detectDeviceNameFromUserAgent,
  getExternalLinkPreviewsEnabled,
  getOrCreateBrowserInstanceId,
  getStoredDeviceId,
  sanitizeClientInstanceId,
  saveDeviceName,
  setExternalLinkPreviewsEnabled,
  setStoredDeviceId,
} from './device-label.ts';

function createMemoryStorage(shouldThrow = false): Storage {
  const map = new Map<string, string>();
  const fail = () => {
    throw new Error('storage blocked');
  };
  return {
    get length() {
      if (shouldThrow) fail();
      return map.size;
    },
    clear() {
      if (shouldThrow) fail();
      map.clear();
    },
    key(index: number) {
      if (shouldThrow) fail();
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      if (shouldThrow) fail();
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (shouldThrow) fail();
      map.set(key, value);
    },
    removeItem(key: string) {
      if (shouldThrow) fail();
      map.delete(key);
    },
  };
}

const g = globalThis as unknown as {
  window?: unknown;
  localStorage?: Storage;
  navigator?: unknown;
  crypto?: Crypto;
};

describe('device-label', () => {
  const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevCryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

  function restoreGlobal(name: string, desc: PropertyDescriptor | undefined) {
    if (desc) {
      Object.defineProperty(globalThis, name, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[name];
    }
  }

  afterEach(() => {
    restoreGlobal('window', prevWindowDesc);
    restoreGlobal('localStorage', prevStorageDesc);
    restoreGlobal('navigator', prevNavigatorDesc);
    restoreGlobal('crypto', prevCryptoDesc);
  });

  it('detects OS, browser, unknown UA, and standalone PWA names', () => {
    assert.equal(detectDeviceNameFromUserAgent('CustomBot/1.0'), 'Browser');
    assert.equal(detectDeviceNameFromUserAgent('CustomBot/1.0', true), 'Lyga App');
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', true),
      'iPhone · App'
    );
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (iPad; CPU OS 18_0) AppleWebKit/605 Safari/604.1'),
      'iPad · Safari'
    );
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/130.0.0.0 Mobile'),
      'Android · Chrome'
    );
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Firefox/131.0'),
      'Mac · Firefox'
    );
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/130.0.0.0'),
      'Windows PC · Edge'
    );
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (X11; Linux x86_64) OPR/114.0.0.0'),
      'Linux PC · Opera'
    );
    assert.equal(
      detectDeviceNameFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
      'Windows PC'
    );
  });

  it('validates client instance IDs', () => {
    assert.equal(sanitizeClientInstanceId(123), undefined);
    assert.equal(sanitizeClientInstanceId('short'), undefined);
    assert.equal(sanitizeClientInstanceId('invalid spaces here!!'), undefined);
    assert.equal(sanitizeClientInstanceId('  valid_client-id_123456  '), 'valid_client-id_123456');
  });

  it('manages localStorage preferences and device IDs safely across SSR, normal, and throwing storage', () => {
    delete g.localStorage;
    assert.equal(getExternalLinkPreviewsEnabled(), false);
    setExternalLinkPreviewsEnabled(true);
    assert.equal(getStoredDeviceId(), '');
    setStoredDeviceId('dev-1');
    clearDeviceIdentityStorage();

    const storage = createMemoryStorage(false);
    g.localStorage = storage;

    assert.equal(getExternalLinkPreviewsEnabled(), false);
    setExternalLinkPreviewsEnabled(true);
    assert.equal(getExternalLinkPreviewsEnabled(), true);
    setExternalLinkPreviewsEnabled(false);
    assert.equal(getExternalLinkPreviewsEnabled(), false);

    setStoredDeviceId('');
    assert.equal(getStoredDeviceId(), '');
    setStoredDeviceId('  dev_abc  ');
    assert.equal(getStoredDeviceId(), 'dev_abc');

    storage.setItem('lyga_browser_id', 'browser_123456789012');
    storage.setItem('lyga_external_link_previews', '1');
    clearDeviceIdentityStorage();
    assert.equal(storage.getItem('lyga_last_device_id'), null);
    assert.equal(storage.getItem('lyga_browser_id'), null);
    assert.equal(storage.getItem('lyga_external_link_previews'), null);

    g.localStorage = createMemoryStorage(true);
    assert.equal(getExternalLinkPreviewsEnabled(), false);
    setExternalLinkPreviewsEnabled(true);
    assert.equal(getStoredDeviceId(), '');
    setStoredDeviceId('dev-2');
    clearDeviceIdentityStorage();
  });

  it('creates, reuses, and falls back when generating browser instance IDs', () => {
    delete g.window;
    assert.equal(getOrCreateBrowserInstanceId(), undefined);

    const storage = createMemoryStorage(false);
    g.window = { localStorage: storage };

    const created = getOrCreateBrowserInstanceId();
    assert.ok(created && created.length >= 16);
    assert.equal(getOrCreateBrowserInstanceId(), created);

    // Invalid existing value gets replaced
    storage.setItem('lyga_browser_id', 'bad');
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {},
    });
    const fallbackId = getOrCreateBrowserInstanceId();
    assert.ok(fallbackId && fallbackId.startsWith('br_'));
    assert.equal(storage.getItem('lyga_browser_id'), fallbackId);

    g.window = { localStorage: createMemoryStorage(true) };
    assert.equal(getOrCreateBrowserInstanceId(), undefined);
  });

  it('detects device name from global navigator and standalone PWA state', () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: undefined,
    });
    assert.equal(detectDeviceName(), 'Browser');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0',
        standalone: false,
      },
    });
    g.window = {
      matchMedia: () => ({ matches: true }),
    };
    assert.equal(detectDeviceName(), 'Mac · App');

    // iOS navigator.standalone fallback when matchMedia throws
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1',
        standalone: true,
      },
    });
    g.window = {
      matchMedia: () => {
        throw new Error('unsupported');
      },
    };
    assert.equal(detectDeviceName(), 'iPhone · Safari');

    // Without matchMedia throwing, standalone: true is detected
    g.window = {};
    assert.equal(detectDeviceName(), 'iPhone · App');
  });

  it('saves sanitized device names and handles missing or throwing localStorage', () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0.0.0' },
    });
    delete g.window;
    const noWindowName = saveDeviceName('dev1', '   ' + 'A'.repeat(40));
    assert.equal(noWindowName, 'A'.repeat(32));

    const storage = createMemoryStorage(false);
    g.window = { localStorage: storage };
    assert.equal(saveDeviceName('dev1', '   '), 'Windows PC · Chrome');
    assert.equal(storage.getItem('lyga_dev_name_dev1'), 'Windows PC · Chrome');

    g.window = { localStorage: createMemoryStorage(true) };
    assert.equal(saveDeviceName('dev2', '  Work Laptop  '), 'Work Laptop');
  });

  it('builds device attach query params from deviceId, browser instance ID, and detected label', () => {
    const storage = createMemoryStorage(false);
    g.localStorage = storage;
    g.window = { localStorage: storage };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Edg/130.0.0.0' },
    });

    const withoutDeviceId = buildDeviceAttachParams();
    assert.equal(withoutDeviceId.get('deviceId'), null);
    assert.equal(withoutDeviceId.get('label'), 'Windows PC · Edge');
    const generatedClientId = withoutDeviceId.get('clientId');
    assert.ok(generatedClientId && generatedClientId.length >= 16);

    setStoredDeviceId('dev-attach-1');
    const withDeviceId = buildDeviceAttachParams();
    assert.equal(withDeviceId.get('deviceId'), 'dev-attach-1');
    assert.equal(withDeviceId.get('clientId'), generatedClientId);
    assert.equal(withDeviceId.get('label'), 'Windows PC · Edge');
  });
});
