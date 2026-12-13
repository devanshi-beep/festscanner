import { verifyAsync } from '@noble/ed25519';

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function base64UrlToBytes(b64url) {
  const padLen = (4 - (b64url.length % 4)) % 4;
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return base64ToBytes(padded);
}

function decodeBase64UrlJson(b64url) {
  const bytes = base64UrlToBytes(b64url);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text);
}

/**
 * Verifies an Ed25519 QR token or manual ticket ID strictly on-device while offline
 * using the AES-GCM protected event bundle cached in IndexedDB.
 */
export async function verifyTicketOffline({ rawValue, eventId, bundle, gateId, localDuplicate }) {
  const value = String(rawValue || '').trim();
  const isQrToken = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/.test(value);

  if (!bundle) {
    return {
      valid: false,
      result: 'rejected_invalid',
      reason: 'Device not prepared for offline mode. Tap "Prepare for Offline Mode" while online.',
      ticketId: isQrToken ? 'UNPREPARED' : value.toUpperCase(),
      attendeeName: 'Device Not Prepared',
    };
  }

  // Enforce volunteer offline authorization expiration & gate permissions
  const volAuth = bundle.volunteerAuthorization;
  if (volAuth?.expiresAt && new Date(volAuth.expiresAt).getTime() < Date.now()) {
    return {
      valid: false,
      result: 'rejected_invalid',
      reason: 'Offline volunteer authorization expired — reconnect to refresh credentials.',
      ticketId: isQrToken ? 'AUTH-EXPIRED' : value.toUpperCase(),
      attendeeName: 'Authorization Expired',
    };
  }

  if (
    gateId &&
    Array.isArray(volAuth?.assignedGates) &&
    volAuth.assignedGates.length > 0 &&
    !volAuth.assignedGates.some((g) => String(g) === String(gateId))
  ) {
    return {
      valid: false,
      result: 'rejected_unauthorized_gate',
      reason: 'Volunteer is not authorized to scan at the selected gate.',
      ticketId: isQrToken ? 'UNAUTHORIZED-GATE' : value.toUpperCase(),
      attendeeName: 'Unauthorized Gate',
    };
  }

  // Enforce STRICT OFFLINE ADMISSION POLICY configured by the organizer
  if (bundle.event?.offlinePolicy === 'strict') {
    return {
      valid: false,
      result: 'rejected_strict_offline',
      reason: 'Strict Mode active — server connectivity is required to verify and admit entries.',
      ticketId: isQrToken ? 'STRICT-OFFLINE' : value.toUpperCase(),
      attendeeName: 'Online Verification Required',
    };
  }

  if (isQrToken) {
    const parts = value.split('.');
    if (parts.length !== 2) {
      return {
        valid: false,
        result: 'rejected_invalid',
        reason: 'Malformed QR ticket token format.',
        ticketId: 'INVALID-QR',
        attendeeName: 'Invalid Pass',
      };
    }

    const [payloadB64Url, sigB64Url] = parts;

    if (!bundle.publicKeyRawBase64) {
      return {
        valid: false,
        result: 'rejected_invalid',
        reason: 'Offline verification key missing from prepared bundle.',
        ticketId: 'UNVERIFIED-KEY',
        attendeeName: 'Unverified',
      };
    }

    let sigOk = false;
    try {
      const msgBytes = new TextEncoder().encode(payloadB64Url);
      const sigBytes = base64UrlToBytes(sigB64Url);
      const pubBytes = base64ToBytes(bundle.publicKeyRawBase64);
      sigOk = await verifyAsync(sigBytes, msgBytes, pubBytes);
    } catch {
      sigOk = false;
    }

    if (!sigOk) {
      return {
        valid: false,
        result: 'rejected_invalid',
        reason: 'QR digital signature failed verification offline.',
        ticketId: 'FORGED-QR',
        attendeeName: 'Rejected',
      };
    }

    let claims = null;
    try {
      claims = decodeBase64UrlJson(payloadB64Url);
    } catch {
      claims = null;
    }

    if (!claims?.tid || !claims?.eid || !claims?.exp) {
      return {
        valid: false,
        result: 'rejected_invalid',
        reason: 'QR payload claims are incomplete.',
        ticketId: 'MALFORMED-QR',
        attendeeName: 'Rejected',
      };
    }

    if (String(claims.eid) !== String(eventId)) {
      return {
        valid: false,
        result: 'rejected_wrong_event',
        reason: 'Ticket belongs to a different event.',
        ticketId: String(claims.tid).toUpperCase(),
        attendeeName: 'Wrong Event',
      };
    }

    const ticketCode = String(claims.tid).toUpperCase();
    if (claims.exp < Math.floor(Date.now() / 1000)) {
      return {
        valid: false,
        result: 'rejected_expired',
        reason: 'QR ticket has expired.',
        ticketId: ticketCode,
        attendeeName: 'Expired Ticket',
      };
    }

    const snapshot = bundle.ticketsMap?.[ticketCode];
    if (
      snapshot?.status === 'revoked' ||
      (bundle.revokedTicketIds || []).includes(ticketCode)
    ) {
      return {
        valid: false,
        result: 'rejected_revoked',
        reason: 'Ticket was revoked by organizer prior to last offline sync.',
        ticketId: ticketCode,
        attendeeName: 'Revoked Ticket',
      };
    }

    if (snapshot?.status === 'checked_in') {
      return {
        valid: false,
        result: 'rejected_duplicate',
        reason: 'Ticket was already checked in before the offline manifest was prepared.',
        ticketId: ticketCode,
        attendeeName: 'Duplicate Ticket',
      };
    }

    const dup = await localDuplicate(ticketCode);
    if (dup) {
      return {
        valid: false,
        result: 'rejected_duplicate',
        reason: `Already provisionally scanned offline on this device at ${new Date(
          dup.scannedAt
        ).toLocaleTimeString()}`,
        ticketId: ticketCode,
        attendeeName: 'Duplicate Scan',
      };
    }

    return {
      valid: true,
      result: 'provisional',
      reason: 'QR signature verified offline — PROVISIONAL entry pending server sync.',
      ticketId: ticketCode,
      attendeeName: 'Verified QR Holder',
    };
  }

  // Manual ticket code lookup while offline requires snapshot match
  const code = value.toUpperCase();
  const snapshot = bundle.ticketsMap?.[code];
  if (!snapshot) {
    return {
      valid: false,
      result: 'rejected_invalid',
      reason: 'Ticket ID not found in prepared offline snapshot for this event.',
      ticketId: code,
      attendeeName: 'Not Found',
    };
  }

  if (snapshot.status === 'revoked' || (bundle.revokedTicketIds || []).includes(code)) {
    return {
      valid: false,
      result: 'rejected_revoked',
      reason: 'Ticket was revoked prior to preparation.',
      ticketId: code,
      attendeeName: 'Revoked',
    };
  }

  if (snapshot.status === 'checked_in') {
    return {
      valid: false,
      result: 'rejected_duplicate',
      reason: 'Ticket already checked in prior to offline preparation.',
      ticketId: code,
      attendeeName: 'Duplicate',
    };
  }

  if (snapshot.expiresAt && new Date(snapshot.expiresAt).getTime() < Date.now()) {
    return {
      valid: false,
      result: 'rejected_expired',
      reason: 'Ticket has expired.',
      ticketId: code,
      attendeeName: 'Expired',
    };
  }

  const dup = await localDuplicate(code);
  if (dup) {
    return {
      valid: false,
      result: 'rejected_duplicate',
      reason: `Already provisionally scanned offline on this device at ${new Date(
        dup.scannedAt
      ).toLocaleTimeString()}`,
      ticketId: code,
      attendeeName: 'Duplicate Scan',
    };
  }

  return {
    valid: true,
    result: 'provisional',
    reason: 'Verified against offline snapshot — PROVISIONAL entry pending server sync.',
    ticketId: code,
    attendeeName: 'Prepared Snapshot Pass',
  };
}
