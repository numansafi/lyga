import { decryptString, encryptString, fromBase64Url, toBase64Url } from './crypto.ts';

export interface DropLinkMeta {
  title: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  formatVersion: 0 | 1 | 2;
  totalChunks?: number;
}

/** Generate a fresh 256-bit base64url drop key for v1 blobs and text/link/code drops. */
export function generateDropKey(): string {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  return toBase64Url(raw);
}

/** Import a 32-byte base64url AES-GCM-256 key for Drop Link metadata, body, or file decryption. */
export async function importRawAesKey(keyBase64Url: string): Promise<CryptoKey> {
  const raw = fromBase64Url(keyBase64Url);
  if (raw.byteLength !== 32) {
    throw new Error('Invalid drop key length.');
  }
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  return crypto.subtle.importKey('raw', buf, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Build token-bound AAD preventing ciphertext swap across Drop Link tokens or fields. */
export function buildDropFieldAad(token: string, field: 'meta' | 'body'): string {
  return `lyga-drop-v1:${token}:${field}`;
}

export async function encryptDropMeta(
  key: CryptoKey,
  meta: DropLinkMeta,
  token: string
): Promise<string> {
  return encryptString(key, JSON.stringify(meta), buildDropFieldAad(token, 'meta'));
}

export async function decryptDropMeta(
  key: CryptoKey,
  encryptedMeta: string,
  token: string
): Promise<DropLinkMeta> {
  if (!encryptedMeta.startsWith('v2:')) {
    throw new Error('Invalid encrypted drop metadata.');
  }
  const json = await decryptString(key, encryptedMeta, buildDropFieldAad(token, 'meta'));
  return JSON.parse(json) as DropLinkMeta;
}

export async function encryptDropBody(
  key: CryptoKey,
  body: string,
  token: string
): Promise<string> {
  return encryptString(key, body, buildDropFieldAad(token, 'body'));
}

export async function decryptDropBody(
  key: CryptoKey,
  encryptedBody: string,
  token: string
): Promise<string> {
  if (!encryptedBody.startsWith('v2:')) {
    throw new Error('Invalid encrypted drop body.');
  }
  return decryptString(key, encryptedBody, buildDropFieldAad(token, 'body'));
}

/** Construct a public Drop Link URL keeping the decryption key strictly in the `#key=` fragment. */
export function buildDropLinkUrl(origin: string, token: string, keyBase64Url: string): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return `${normalizedOrigin}/drop/${token}#key=${keyBase64Url}`;
}

/** Extract and validate a 32-byte base64url `#key=` from a URL hash fragment. */
export function parseDropKeyFromHash(hash: string): string | null {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed) {
    return null;
  }
  const params = new URLSearchParams(trimmed);
  const key = params.get('key');
  if (!key || !/^[A-Za-z0-9_-]+$/.test(key)) {
    return null;
  }
  try {
    return fromBase64Url(key).byteLength === 32 ? key : null;
  } catch {
    return null;
  }
}
