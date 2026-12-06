import { fromBase64Url, toBase64Url } from './mvp/crypto.ts';

export interface TryDropPayload {
  kind: 'note' | 'file';
  title: string;
  meta?: string;
}

export interface TryDropEncryptedResult {
  fragment: string;
  cipherHex: string;
  keyPreview: string;
  durationMs: number;
  truncated: boolean;
}

const MAX_TITLE_LEN = 160;
const MAX_META_LEN = 64;
const FALLBACK_TITLE = 'Hello from Lyga';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function encryptTryDropPayload(
  payload: TryDropPayload
): Promise<TryDropEncryptedResult> {
  const start = performance.now();
  const trimmed = payload.title.trim();
  const truncated = trimmed.length > MAX_TITLE_LEN;
  const safeTitle = (trimmed || FALLBACK_TITLE).slice(0, MAX_TITLE_LEN);
  const safeMeta = payload.meta?.trim().slice(0, MAX_META_LEN);

  const wire: { k: 'f' | 'n'; t: string; m?: string } = {
    k: payload.kind === 'file' ? 'f' : 'n',
    t: safeTitle,
  };
  if (safeMeta) {
    wire.m = safeMeta;
  }

  const rawKey = new Uint8Array(32);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(rawKey);
  globalThis.crypto.getRandomValues(iv);

  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const plaintext = new TextEncoder().encode(JSON.stringify(wire));
  const encryptedBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plaintext)
  );
  const cipherBytes = new Uint8Array(encryptedBuf);

  const keyB64 = toBase64Url(rawKey);
  const ivB64 = toBase64Url(iv);
  const cipherB64 = toBase64Url(cipherBytes);

  const hexPairs: string[] = [];
  const previewLen = Math.min(12, cipherBytes.length);
  for (let i = 0; i < previewLen; i += 1) {
    hexPairs.push(cipherBytes[i].toString(16).padStart(2, '0'));
  }

  return {
    fragment: `k=${keyB64}&iv=${ivB64}&c=${cipherB64}`,
    cipherHex: `${hexPairs.join(' ')}…`,
    keyPreview: keyB64.slice(0, 6),
    durationMs: Math.max(0.1, performance.now() - start),
    truncated,
  };
}

export async function decryptTryDropFragment(hash: string): Promise<TryDropPayload | null> {
  try {
    const clean = hash.startsWith('#') ? hash.slice(1) : hash;
    if (!clean) return null;

    const params = new URLSearchParams(clean);
    const kParam = params.get('k');
    const ivParam = params.get('iv');
    const cParam = params.get('c');
    if (!kParam || !ivParam || !cParam) return null;

    const rawKey = fromBase64Url(kParam);
    const iv = fromBase64Url(ivParam);
    const cipherBytes = fromBase64Url(cParam);

    if (rawKey.byteLength !== 32 || iv.byteLength !== 12 || cipherBytes.byteLength === 0) {
      return null;
    }

    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      toArrayBuffer(rawKey),
      { name: 'AES-GCM' },
      false,
      ['decrypt']
    );

    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes)
    );

    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as {
      k?: unknown;
      t?: unknown;
      m?: unknown;
    };

    if ((parsed.k !== 'f' && parsed.k !== 'n') || typeof parsed.t !== 'string' || !parsed.t) {
      return null;
    }

    const result: TryDropPayload = {
      kind: parsed.k === 'f' ? 'file' : 'note',
      title: parsed.t,
    };
    if (typeof parsed.m === 'string' && parsed.m) {
      result.meta = parsed.m;
    }
    return result;
  } catch {
    return null;
  }
}
