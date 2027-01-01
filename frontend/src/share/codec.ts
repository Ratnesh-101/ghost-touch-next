/**
 * Share codec for Teacher Share & Student Open.
 *
 * Implements LZ-string compression/decompression, format validation,
 * hostile input protection, and error handling.
 *
 * Contract: docs/briefs/guide-share-contract.md § Share contract
 */

import LZString from 'lz-string';
import type { DiagramScene } from '../core/scene';
import {
  cleanShareOrigin,
  decodeGuardedPayload,
  ShareError,
  type ShareErrorCode,
} from './guard';
import { LIMITS, SHARE_VERSION } from './limits';
import { sanitizeString, validateShareScene } from './validate';

export { ShareError, type ShareErrorCode };

export interface SharePayload {
  v: 1;
  scene: DiagramScene;
  verifiedBy: string;
  note: string;
  verifiedAt: string; /*ISO*/
}

/**
 * Encode a SharePayload into a compressed URI component string.
 * Throws ShareError('too-large') if compressed string exceeds LIMITS.maxHashChars.
 */
export function encodeShare(p: SharePayload): string {
  if (!p || typeof p !== 'object') {
    throw new ShareError('bad-format', 'Payload must be an object');
  }
  if (p.v !== SHARE_VERSION) {
    throw new ShareError('bad-version', `Unsupported version: ${String(p.v)}`);
  }
  if (!p.scene) {
    throw new ShareError('bad-scene', 'Scene is required');
  }

  const valResult = validateShareScene(p.scene);
  if (!valResult.ok) {
    throw new ShareError('bad-scene', valResult.errors.join('; '));
  }

  const payload: SharePayload = {
    v: SHARE_VERSION,
    scene: valResult.scene,
    verifiedBy: sanitizeString(p.verifiedBy ?? '', LIMITS.maxName),
    note: sanitizeString(p.note ?? '', LIMITS.maxNote, true),
    verifiedAt:
      typeof p.verifiedAt === 'string' && !Number.isNaN(Date.parse(p.verifiedAt))
        ? sanitizeString(p.verifiedAt, 100)
        : new Date().toISOString(),
  };

  const json = JSON.stringify(payload);
  const compressed = LZString.compressToEncodedURIComponent(json);
  if (!compressed) {
    throw new ShareError('bad-format', 'Compression produced empty output');
  }

  if (compressed.length > LIMITS.maxHashChars) {
    throw new ShareError(
      'too-large',
      `Encoded share payload exceeds limit of ${LIMITS.maxHashChars} characters`,
    );
  }

  return compressed;
}

/**
 * Build full share URL from origin and encoded payload.
 * Validates origin protocol and falls back safely to 'https://ghosttouch.app'
 * if origin is empty, 'null', or does not start with http:// or https:// (SEC-08).
 * Format: `${origin}/#s=${encoded}`
 */
export function shareUrl(origin: string, encoded: string): string {
  return `${cleanShareOrigin(origin)}/#s=${encoded}`;
}

/**
 * Total decode of a share hash string into a validated SharePayload.
 * Accepts raw compressed string or strings with '#s=' prefix.
 *
 * Guarantees:
 * - Total: throws only ShareError, never any other exception, for ANY input string.
 * - Hash length checked before decompression.
 * - Decompressed size capped (zip bomb protection).
 * - Safe JSON parsing (prototype pollution protection).
 * - Metadata strings sanitized and capped.
 * - DiagramScene validated through validateShareScene.
 */
export function decodeShare(hash: string): SharePayload {
  try {
    const { payload: payloadObj, scene } = decodeGuardedPayload(hash, 's');

    // Sanitize metadata strings
    const verifiedBy = sanitizeString(payloadObj.verifiedBy ?? '', LIMITS.maxName);
    const note = sanitizeString(payloadObj.note ?? '', LIMITS.maxNote, true);
    let verifiedAt: string;
    if (typeof payloadObj.verifiedAt === 'string') {
      const sanitized = sanitizeString(payloadObj.verifiedAt, 100);
      const parsedTime = Date.parse(sanitized);
      verifiedAt = !Number.isNaN(parsedTime) ? sanitized : new Date().toISOString();
    } else {
      verifiedAt = new Date().toISOString();
    }

    return {
      v: SHARE_VERSION,
      scene,
      verifiedBy,
      note,
      verifiedAt,
    };
  } catch (err) {
    if (err instanceof ShareError) {
      throw err;
    }
    throw new ShareError(
      'bad-format',
      err instanceof Error ? err.message : 'Unknown share decode error',
    );
  }
}
