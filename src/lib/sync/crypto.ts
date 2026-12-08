// Encryption for cloud sync (1.1.0). Everything stored in the GitHub repo is encrypted on the
// device before upload, so GitHub only ever holds unreadable data:
//   key   = PBKDF2-SHA256(passphrase, random salt, 310,000 rounds) -> AES-256-GCM
//   file  = { v: 1, iv, ct } with a fresh random 12-byte IV for every write
// The salt and a "verifier" (a known text encrypted with the key) sit in fd-sync.json, so a
// second device can tell a wrong passphrase apart from damaged data.

export const KDF_ITERATIONS = 310_000;
const VERIFIER_TEXT = 'framework-distiller-sync-v1';

export interface EncryptedBlob {
  v: 1;
  iv: string;
  ct: string;
}

export interface SyncRepoHeader {
  format: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  verifier: EncryptedBlob;
  createdAt: number;
}

const subtle = () => {
  if (typeof crypto === 'undefined' || !crypto.subtle) throw new Error('This device cannot encrypt (Web Crypto is missing).');
  return crypto.subtle;
};

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export async function deriveKey(passphrase: string, saltB64: string, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(saltB64) as Uint8Array<ArrayBuffer>, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptText(key: CryptoKey, text: string): Promise<EncryptedBlob> {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> }, key, new TextEncoder().encode(text));
  return { v: 1, iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

/** Throws if the key is wrong or the data was changed (AES-GCM checks both). */
export async function decryptText(key: CryptoKey, blob: EncryptedBlob): Promise<string> {
  if (!blob || blob.v !== 1 || !blob.iv || !blob.ct) throw new Error('Not an encrypted sync file.');
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: fromBase64(blob.iv) as Uint8Array<ArrayBuffer> },
    key,
    fromBase64(blob.ct) as Uint8Array<ArrayBuffer>,
  );
  return new TextDecoder().decode(pt);
}

/** A new repo header for a first device: fresh salt, and the verifier for this passphrase. */
export async function createRepoHeader(passphrase: string, now = Date.now(), iterations = KDF_ITERATIONS): Promise<{ header: SyncRepoHeader; key: CryptoKey }> {
  const salt = toBase64(randomBytes(16));
  const key = await deriveKey(passphrase, salt, iterations);
  const verifier = await encryptText(key, VERIFIER_TEXT);
  return { header: { format: 1, kdf: 'PBKDF2-SHA256', iterations, salt, verifier, createdAt: now }, key };
}

/** The key for an existing repo, or null if the passphrase is wrong. */
export async function unlockRepo(header: SyncRepoHeader, passphrase: string): Promise<CryptoKey | null> {
  if (header?.format !== 1 || header.kdf !== 'PBKDF2-SHA256') throw new Error('This sync repo was made by a newer version of the app.');
  const key = await deriveKey(passphrase, header.salt, header.iterations);
  try {
    return (await decryptText(key, header.verifier)) === VERIFIER_TEXT ? key : null;
  } catch {
    return null;
  }
}
