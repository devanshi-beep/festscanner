import crypto from 'node:crypto';
import { env } from './env.js';

/**
 * Generates an Ed25519 keypair encoded as base64 DER (PKCS#8 private, SPKI public).
 */
export function generateEd25519KeyPairBase64() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
    publicKeyEncoding: { type: 'spki', format: 'der' },
  });

  return {
    privateKeyBase64: privateKey.toString('base64'),
    publicKeyBase64: publicKey.toString('base64'),
  };
}

let cachedKeys = null;

/**
 * Lazily loads Ed25519 key objects from env, falling back to an ephemeral pair
 * in non-production environments if keys have not been generated yet.
 */
export function getQrKeyPair() {
  if (cachedKeys) return cachedKeys;

  let privateBase64 = env.QR_ED25519_PRIVATE_KEY;
  let publicBase64 = env.QR_ED25519_PUBLIC_KEY;

  if (!privateBase64 || !publicBase64) {
    if (env.NODE_ENV === 'production') {
      throw new Error('QR_ED25519_PRIVATE_KEY and QR_ED25519_PUBLIC_KEY are required in production');
    }
    const generated = generateEd25519KeyPairBase64();
    privateBase64 = generated.privateKeyBase64;
    publicBase64 = generated.publicKeyBase64;
    if (env.NODE_ENV === 'development') {
      console.warn(
        '[crypto] Using ephemeral Ed25519 keys for development. Run `npm run generate:keys` to persist them in .env.'
      );
    }
  }

  const privateKey = crypto.createPrivateKey({
    key: Buffer.from(privateBase64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });

  const publicKey = crypto.createPublicKey({
    key: Buffer.from(publicBase64, 'base64'),
    format: 'der',
    type: 'spki',
  });

  // SPKI DER for Ed25519 has a 12-byte ASN.1 prefix followed by the raw 32-byte key
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const rawPublicKeyBase64 = spkiDer.subarray(spkiDer.length - 32).toString('base64');

  cachedKeys = {
    privateKey,
    publicKey,
    publicKeySpkiBase64: spkiDer.toString('base64'),
    publicKeyRawBase64: rawPublicKeyBase64,
  };
  return cachedKeys;
}

/**
 * Signs an arbitrary UTF-8 string (such as a base64url ticket payload) using Ed25519.
 */
export function signData(payloadString) {
  const { privateKey } = getQrKeyPair();
  const signature = crypto.sign(null, Buffer.from(payloadString, 'utf8'), privateKey);
  return signature.toString('base64url');
}

/**
 * Verifies a base64url Ed25519 signature against the payload string.
 */
export function verifyData(payloadString, signatureBase64Url) {
  if (!payloadString || !signatureBase64Url) return false;
  try {
    const { publicKey } = getQrKeyPair();
    const signatureBuf = Buffer.from(signatureBase64Url, 'base64url');
    return crypto.verify(null, Buffer.from(payloadString, 'utf8'), publicKey, signatureBuf);
  } catch {
    return false;
  }
}
