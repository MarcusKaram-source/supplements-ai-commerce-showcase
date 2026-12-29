import crypto from 'node:crypto';

export const DEFAULT_REPLAY_WINDOW_SECONDS = 300;

export interface HmacVerificationOptions {
  rawBody: string | Buffer;
  secret: string;
  signatureHeader: string | undefined;
  timestampHeader?: string | undefined;
  maxSkewSeconds?: number;
  nowMs?: number;
}

export interface HmacVerificationResult {
  valid: boolean;
  reason?:
    | 'missing_signature'
    | 'missing_secret'
    | 'invalid_timestamp'
    | 'timestamp_expired'
    | 'signature_mismatch';
}

function normalizeSignature(rawHeader: string): string {
  const trimmed = rawHeader.trim();
  if (trimmed.toLowerCase().startsWith('sha256=')) {
    return trimmed.slice(7).trim();
  }
  return trimmed;
}

export function signHmacSha256(
  rawBody: string | Buffer,
  secret: string,
  timestamp?: string,
): string {
  const payload = timestamp ? `${timestamp}.${rawBody.toString('utf8')}` : rawBody;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function parseTimestampToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return null;
    }
    return numeric > 1_000_000_000_000 ? Math.floor(numeric / 1000) : numeric;
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    return null;
  }
  return Math.floor(parsedMs / 1000);
}

export function verifyHmacSha256Signature(
  options: HmacVerificationOptions,
): HmacVerificationResult {
  const {
    rawBody,
    secret,
    signatureHeader,
    timestampHeader,
    maxSkewSeconds = DEFAULT_REPLAY_WINDOW_SECONDS,
    nowMs = Date.now(),
  } = options;

  if (!secret || secret.trim().length === 0) {
    return { valid: false, reason: 'missing_secret' };
  }

  if (!signatureHeader || signatureHeader.trim().length === 0) {
    return { valid: false, reason: 'missing_signature' };
  }

  let effectiveTimestamp: string | undefined;
  if (timestampHeader !== undefined && timestampHeader.trim().length > 0) {
    const parsedSec = parseTimestampToSeconds(timestampHeader);
    if (parsedSec === null) {
      return { valid: false, reason: 'invalid_timestamp' };
    }
    const nowSec = Math.floor(nowMs / 1000);
    if (Math.abs(nowSec - parsedSec) > maxSkewSeconds) {
      return { valid: false, reason: 'timestamp_expired' };
    }
    effectiveTimestamp = timestampHeader.trim();
  }

  const providedHex = normalizeSignature(signatureHeader);
  if (!/^[a-fA-F0-9]+$/.test(providedHex)) {
    return { valid: false, reason: 'signature_mismatch' };
  }

  const expectedHex = signHmacSha256(rawBody, secret, effectiveTimestamp);
  const providedBuf = Buffer.from(providedHex.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');

  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'signature_mismatch' };
  }

  const matches = crypto.timingSafeEqual(providedBuf, expectedBuf);
  if (!matches) {
    return { valid: false, reason: 'signature_mismatch' };
  }

  return { valid: true };
}
