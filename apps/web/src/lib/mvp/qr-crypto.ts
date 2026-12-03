import { fromBase64Url, toBase64Url } from './crypto.ts';

export function createEphemeralQrKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function importAesKey(keyB64: string, usage: KeyUsage[]): Promise<CryptoKey> {
  const raw = fromBase64Url(keyB64);
  if (raw.byteLength !== 32) {
    throw new Error('Invalid QR key length');
  }
  return crypto.subtle.importKey(
    'raw',
    raw.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    usage
  );
}

export async function encryptWmkForQr(
  wmk: string,
  keyB64: string,
  challengeId?: string
): Promise<string> {
  const key = await importAesKey(keyB64, ['encrypt']);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(wmk);
  const aad = challengeId ? new TextEncoder().encode(challengeId) : undefined;
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      aad ? { name: 'AES-GCM', iv, additionalData: aad } : { name: 'AES-GCM', iv },
      key,
      encoded
    )
  );
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  return toBase64Url(combined);
}

export async function decryptWmkFromQr(
  encryptedB64: string,
  keyB64: string,
  challengeId?: string
): Promise<string> {
  const combined = fromBase64Url(encryptedB64);
  if (combined.byteLength < 13) {
    throw new Error('Invalid encrypted QR payload');
  }
  const iv = combined.slice(0, 12);
  const cipher = combined.slice(12);
  const key = await importAesKey(keyB64, ['decrypt']);
  const aad = challengeId ? new TextEncoder().encode(challengeId) : undefined;
  const plain = await crypto.subtle.decrypt(
    aad ? { name: 'AES-GCM', iv, additionalData: aad } : { name: 'AES-GCM', iv },
    key,
    cipher
  );
  return new TextDecoder().decode(plain);
}
