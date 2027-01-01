/**
 * Shared guard helpers for Share and Result codecs.
 *
 * Centralizes length-before-decompression checks, LZ-string decompression,
 * decompressed size caps, JSON nesting depth limits, prototype pollution
 * prevention, origin cleaning, and DiagramScene validation.
 */

import LZString from 'lz-string';
import type { DiagramScene } from '../core/scene';
import { LIMITS, SHARE_VERSION } from './limits';
import { validateShareScene } from './validate';

export type ShareErrorCode =
  | 'too-large'
  | 'bad-format'
  | 'bad-version'
  | 'bad-scene'
  | 'empty';

export class ShareError extends Error {
  readonly code: ShareErrorCode;

  constructor(code: ShareErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ShareError';
    this.code = code;
    Object.setPrototypeOf(this, ShareError.prototype);
  }
}

/**
 * Fast pre-parse bracket depth counter to reject deeply nested hostile JSON
 * before JSON.parse and revivers exhaust the JS call stack.
 */
export function checkNestingDepth(jsonStr: string, maxDepth = 32): boolean {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < jsonStr.length; i++) {
    const ch = jsonStr.charCodeAt(i);
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === 92) {
      escaped = true;
      continue;
    }
    if (ch === 34) {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === 123 || ch === 91) {
        depth++;
        if (depth > maxDepth) return false;
      } else if (ch === 125 || ch === 93) {
        depth--;
      }
    }
  }
  return true;
}

/**
 * Validates origin protocol and falls back safely to 'https://ghosttouch.app'
 * if origin is empty, 'null', or does not start with http:// or https:// (SEC-08).
 */
export function cleanShareOrigin(origin: string): string {
  let cleanOrigin = (origin || '').trim().replace(/\/+$/, '');
  if (!cleanOrigin || cleanOrigin === 'null' || !/^https?:\/\//i.test(cleanOrigin)) {
    cleanOrigin = 'https://ghosttouch.app';
  }
  return cleanOrigin;
}

function stripHashPrefix(hash: string, prefixKey: string): string {
  let raw = hash.trim();
  const hashPrefix = `#${prefixKey}=`;
  const barePrefix = `${prefixKey}=`;
  const hashIdx = raw.indexOf(hashPrefix);
  if (hashIdx !== -1) {
    raw = raw.slice(hashIdx + hashPrefix.length);
  } else if (raw.startsWith(barePrefix)) {
    raw = raw.slice(barePrefix.length);
  }
  return raw;
}

/**
 * Decode and guard a compressed payload hash (`#<prefixKey>=...`, `<prefixKey>=...`, or raw).
 * Enforces all hostile-input guards and validates the embedded DiagramScene.
 * Total: throws only ShareError.
 */
export function decodeGuardedPayload(
  hash: string,
  prefixKey: string,
): { payload: Record<string, unknown>; scene: DiagramScene } {
  try {
    if (typeof hash !== 'string') {
      throw new ShareError('empty', 'Input must be a string');
    }

    const raw = stripHashPrefix(hash, prefixKey);

    if (raw.length === 0) {
      throw new ShareError('empty', 'Empty share hash');
    }

    // Check length BEFORE any decompression call (zip bomb guard).
    if (raw.length > LIMITS.maxHashChars) {
      throw new ShareError(
        'too-large',
        `Share payload exceeds maximum length of ${LIMITS.maxHashChars} characters`,
      );
    }

    let decompressed: string | null = null;
    try {
      decompressed = LZString.decompressFromEncodedURIComponent(raw);
    } catch {
      throw new ShareError('bad-format', 'Decompression failed');
    }

    if (!decompressed) {
      throw new ShareError('bad-format', 'Decompression produced null or empty result');
    }

    // Zip bomb check: decompressed length cap
    if (decompressed.length > LIMITS.maxDecompressedChars) {
      throw new ShareError(
        'too-large',
        `Decompressed payload exceeds maximum size of ${LIMITS.maxDecompressedChars} characters`,
      );
    }

    // Deep nesting guard: reject before recursive parse can exceed call stack
    if (!checkNestingDepth(decompressed, 32)) {
      throw new ShareError('bad-format', 'Payload exceeds maximum nesting depth');
    }

    // Safe JSON parse with prototype pollution prevention
    let parsed: unknown;
    try {
      parsed = JSON.parse(decompressed, (key, value) => {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          return undefined;
        }
        return value;
      });
    } catch {
      throw new ShareError('bad-format', 'Invalid JSON payload');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ShareError('bad-format', 'Expected JSON object in payload');
    }

    const payloadObj = parsed as Record<string, unknown>;

    if (payloadObj.v !== SHARE_VERSION) {
      throw new ShareError(
        'bad-version',
        `Unsupported share version: ${String(payloadObj.v)}`,
      );
    }

    if (!payloadObj.scene || typeof payloadObj.scene !== 'object') {
      throw new ShareError('bad-scene', 'Missing scene in share payload');
    }

    const valResult = validateShareScene(payloadObj.scene);
    if (!valResult.ok) {
      throw new ShareError('bad-scene', valResult.errors.join('; '));
    }

    return { payload: payloadObj, scene: valResult.scene };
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
