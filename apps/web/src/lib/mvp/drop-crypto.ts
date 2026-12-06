import type { FeedItemKind } from './constants.ts';
import { decryptString, encryptString, fromBase64Url, toBase64Url } from './crypto.ts';

export const PASSCODE_PBKDF2_ITERATIONS = 600_000;

export interface DropLinkMeta {
  title: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  formatVersion: 0 | 1 | 2;
  totalChunks?: number;
  itemCount?: number;
}

export interface DropAlbumItemManifest {
  index: number;
  itemId: string;
  kind: FeedItemKind;
  formatVersion: 0 | 1 | 2;
  title: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes: number;
  totalChunks?: number;
  fileKeyB64?: string;
  bodyText?: string;
  thumbDataUrl?: string;
}

export interface DropAlbumManifest {
  version: 1;
  title: string;
  items: DropAlbumItemManifest[];
}

/** Generate a fresh 256-bit base64url drop key for v1/v2 blobs and text/album drops. */
export function generateDropKey(): string {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  return toBase64Url(raw);
}

/** Generate a fresh 128-bit base64url fragment secret used as the URL factor in passcode-locked drops. */
export function generateDropUrlSecret(): string {
  const raw = new Uint8Array(16);
  crypto.getRandomValues(raw);
  return toBase64Url(raw);
}

/** Import a 32-byte base64url AES-GCM-256 key for Drop Link metadata, body, manifest, or file decryption. */
export async function importRawAesKey(keyBase64Url: string): Promise<CryptoKey> {
  const raw = fromBase64Url(keyBase64Url);
  if (raw.byteLength !== 32) {
    throw new Error('Invalid drop key length.');
  }
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  return crypto.subtle.importKey('raw', buf, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Build token-bound AAD preventing ciphertext swap across Drop Link tokens or fields. */
export function buildDropFieldAad(token: string, field: 'meta' | 'body' | 'manifest'): string {
  return `lyga-drop-v1:${token}:${field}`;
}

async function derivePasscodeWrapKey(
  urlSecretB64: string,
  passcode: string,
  salt: Uint8Array,
  usage: 'encrypt' | 'decrypt'
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${passcode}:${urlSecretB64}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const saltBuf = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBuf,
      iterations: PASSCODE_PBKDF2_ITERATIONS,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

/**
 * Wrap a 32-byte Drop Link master key with PBKDF2-SHA256(passcode + ":" + urlSecret)
 * and token-bound AAD. Neither server nor URL alone can unwrap the key.
 */
export async function wrapDropKeyWithPasscode(
  dropKeyB64: string,
  urlSecretB64: string,
  passcode: string,
  token: string
): Promise<string> {
  const dropKeyBytes = fromBase64Url(dropKeyB64);
  if (dropKeyBytes.byteLength !== 32) {
    throw new Error('Invalid drop key length.');
  }
  if (fromBase64Url(urlSecretB64).byteLength < 16) {
    throw new Error('Invalid URL fragment secret.');
  }
  if (!passcode) {
    throw new Error('Passcode is required.');
  }
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const wrapKey = await derivePasscodeWrapKey(urlSecretB64, passcode, salt, 'encrypt');
  const aad = new TextEncoder().encode(`lyga-drop-passcode-v1:${token}`);
  const plainBuf = dropKeyBytes.buffer.slice(
    dropKeyBytes.byteOffset,
    dropKeyBytes.byteOffset + dropKeyBytes.byteLength
  ) as ArrayBuffer;
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    wrapKey,
    plainBuf
  );
  return `v1:${toBase64Url(salt)}:${toBase64Url(iv)}:${toBase64Url(new Uint8Array(ctBuf))}`;
}

/**
 * Unwrap a 32-byte Drop Link master key using both the URL `#key=` secret and the recipient passcode.
 */
export async function unwrapDropKeyWithPasscode(
  wrapped: string,
  urlSecretB64: string,
  passcode: string,
  token: string
): Promise<string> {
  const parts = wrapped.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid passcode-wrapped key format.');
  }
  const salt = fromBase64Url(parts[1]);
  const iv = fromBase64Url(parts[2]);
  const ct = fromBase64Url(parts[3]);
  if (salt.byteLength !== 16 || iv.byteLength !== 12 || ct.byteLength <= 16) {
    throw new Error('Invalid passcode-wrapped key payload.');
  }
  if (!passcode || fromBase64Url(urlSecretB64).byteLength < 16) {
    throw new Error('Missing passcode or URL fragment secret.');
  }

  const wrapKey = await derivePasscodeWrapKey(urlSecretB64, passcode, salt, 'decrypt');
  const aad = new TextEncoder().encode(`lyga-drop-passcode-v1:${token}`);
  const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
  const ctBuf = ct.buffer.slice(ct.byteOffset, ct.byteOffset + ct.byteLength) as ArrayBuffer;
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBuf, additionalData: aad },
    wrapKey,
    ctBuf
  );
  const plainBytes = new Uint8Array(plainBuf);
  if (plainBytes.byteLength !== 32) {
    throw new Error('Invalid unwrapped drop key length.');
  }
  return toBase64Url(plainBytes);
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

export async function encryptAlbumManifest(
  key: CryptoKey,
  manifest: DropAlbumManifest,
  token: string
): Promise<string> {
  return encryptString(key, JSON.stringify(manifest), buildDropFieldAad(token, 'manifest'));
}

export async function decryptAlbumManifest(
  key: CryptoKey,
  encryptedManifest: string,
  token: string
): Promise<DropAlbumManifest> {
  if (!encryptedManifest.startsWith('v2:')) {
    throw new Error('Invalid encrypted drop album manifest.');
  }
  const json = await decryptString(key, encryptedManifest, buildDropFieldAad(token, 'manifest'));
  return JSON.parse(json) as DropAlbumManifest;
}

/** Construct a public Drop Link URL keeping the decryption key/secret strictly in the `#key=` fragment. */
export function buildDropLinkUrl(origin: string, token: string, keyBase64Url: string): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return `${normalizedOrigin}/drop/${token}#key=${keyBase64Url}`;
}

/** Extract and validate a 16-byte (passcode URL factor) or 32-byte (direct drop key) `#key=` fragment. */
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
    const len = fromBase64Url(key).byteLength;
    return len === 32 || len === 16 ? key : null;
  } catch {
    return null;
  }
}
