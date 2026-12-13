import crypto from 'node:crypto';
import { signData, verifyData } from '../config/crypto.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChars(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

export function generateTicketCode() {
  return `TKT-${randomChars(4)}-${randomChars(3)}`;
}

export function generateRegistrationCode() {
  const year = new Date().getFullYear();
  return `REG-${year}-${randomChars(5)}`;
}

/**
 * Builds a compact, Ed25519-signed QR ticket payload containing zero attendee PII.
 * Claims: v (version), tid (ticketId), eid (eventId), iat (issuedAt), exp (expiresAt), n (nonce).
 */
export function createSignedTicketCrypto({ ticketId, eventId, expiresAt }) {
  const nonce = crypto.randomBytes(8).toString('hex');
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = Math.floor(new Date(expiresAt).getTime() / 1000);

  const payloadObj = {
    v: 1,
    tid: ticketId,
    eid: String(eventId),
    iat: nowSec,
    exp: expSec,
    n: nonce,
  };

  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const signature = signData(payload);

  return {
    version: 1,
    algorithm: 'Ed25519',
    nonce,
    payload,
    signature,
  };
}

export function formatQrToken(cryptoObj) {
  return `${cryptoObj.payload}.${cryptoObj.signature}`;
}

/**
 * Verifies Ed25519 signature, schema version, and expiration claims.
 */
export function parseAndVerifyQrToken(qrToken) {
  if (!qrToken || typeof qrToken !== 'string') {
    return { valid: false, code: 'MALFORMED_QR', reason: 'QR token is empty' };
  }

  const parts = qrToken.trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, code: 'MALFORMED_QR', reason: 'Invalid QR token format' };
  }

  const [payload, signature] = parts;
  const isSignatureValid = verifyData(payload, signature);
  if (!isSignatureValid) {
    return { valid: false, code: 'INVALID_SIGNATURE', reason: 'QR cryptographic signature failed' };
  }

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!claims?.tid || !claims?.eid || !claims?.v || !claims?.iat || !claims?.exp) {
      return { valid: false, code: 'MALFORMED_CLAIMS', reason: 'Missing ticket claims' };
    }
    if (claims.exp < Math.floor(Date.now() / 1000)) {
      return { valid: false, code: 'TICKET_EXPIRED', reason: 'QR ticket has expired' };
    }
    return { valid: true, claims };
  } catch {
    return { valid: false, code: 'MALFORMED_CLAIMS', reason: 'Unable to parse ticket payload' };
  }
}
