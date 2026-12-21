import { EncryptedEnvelope } from '../types/classroom';

function toBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function generateIdentityKeyPair(): Promise<{
  keyPair: CryptoKeyPair;
  publicKeyJwk: JsonWebKey;
}> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey'],
  );
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  return { keyPair, publicKeyJwk };
}

export async function generateRoomKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

async function deriveSharedWrappingKey(
  localPrivateKey: CryptoKey,
  remotePublicKeyJwk: JsonWebKey,
): Promise<CryptoKey> {
  const remotePublicKey = await crypto.subtle.importKey(
    'jwk',
    remotePublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: remotePublicKey },
    localPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function wrapRoomKeyForPeer(
  roomKey: CryptoKey,
  localPrivateKey: CryptoKey,
  peerPublicKeyJwk: JsonWebKey,
): Promise<EncryptedEnvelope> {
  const wrappingKey = await deriveSharedWrappingKey(localPrivateKey, peerPublicKeyJwk);
  const rawRoomKey = await crypto.subtle.exportKey('raw', roomKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    rawRoomKey,
  );
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext),
  };
}

export async function unwrapRoomKeyFromPeer(
  envelope: EncryptedEnvelope,
  localPrivateKey: CryptoKey,
  senderPublicKeyJwk: JsonWebKey,
): Promise<CryptoKey> {
  const wrappingKey = await deriveSharedWrappingKey(localPrivateKey, senderPublicKeyJwk);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const rawRoomKey = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    ciphertext,
  );
  return crypto.subtle.importKey(
    'raw',
    rawRoomKey,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

export async function computeSafetyFingerprint(roomKey: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', roomKey);
  const digest = await crypto.subtle.digest('SHA-256', raw);
  const bytes = new Uint8Array(digest);
  const hex = Array.from(bytes.slice(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export async function encryptJson(
  roomKey: CryptoKey,
  payload: unknown,
): Promise<EncryptedEnvelope> {
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    roomKey,
    encoded,
  );
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext),
  };
}

export async function decryptJson<T>(
  roomKey: CryptoKey,
  envelope: EncryptedEnvelope,
): Promise<T> {
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    roomKey,
    ciphertext,
  );
  const decoded = new TextDecoder().decode(plaintext);
  return JSON.parse(decoded) as T;
}

export async function encryptForPeer(
  localPrivateKey: CryptoKey,
  peerPublicKeyJwk: JsonWebKey,
  payload: unknown,
): Promise<EncryptedEnvelope> {
  const sharedKey = await deriveSharedWrappingKey(localPrivateKey, peerPublicKeyJwk);
  return encryptJson(sharedKey, payload);
}

export async function decryptFromPeer<T>(
  localPrivateKey: CryptoKey,
  peerPublicKeyJwk: JsonWebKey,
  envelope: EncryptedEnvelope,
): Promise<T> {
  const sharedKey = await deriveSharedWrappingKey(localPrivateKey, peerPublicKeyJwk);
  return decryptJson<T>(sharedKey, envelope);
}

export async function encryptForSelf(
  localPrivateKey: CryptoKey,
  localPublicKeyJwk: JsonWebKey,
  payload: unknown,
): Promise<EncryptedEnvelope> {
  return encryptForPeer(localPrivateKey, localPublicKeyJwk, payload);
}

export async function decryptForSelf<T>(
  localPrivateKey: CryptoKey,
  localPublicKeyJwk: JsonWebKey,
  envelope: EncryptedEnvelope,
): Promise<T> {
  return decryptFromPeer<T>(localPrivateKey, localPublicKeyJwk, envelope);
}
