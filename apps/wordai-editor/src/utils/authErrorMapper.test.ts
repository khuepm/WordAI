/**
 * Unit tests for authErrorMapper utility
 *
 * Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.7
 */

import { describe, it, expect, vi } from 'vitest';
import { mapAuthError, mapBridgeError, mapNetworkError } from './authErrorMapper';
import type { TFunction } from 'i18next';

// Simple mock t function that returns the key as-is
const t = vi.fn((key: string) => key) as unknown as TFunction;

describe('mapAuthError', () => {
  it('maps invalid-credential to invalidCredential message', () => {
    const result = mapAuthError('invalid-credential', t);
    expect(result).toBe('auth.errors.invalidCredential');
  });

  it('maps user-not-found to userNotFound message', () => {
    const result = mapAuthError('user-not-found', t);
    expect(result).toBe('auth.errors.userNotFound');
  });

  it('maps email-already-in-use to emailInUse message', () => {
    const result = mapAuthError('email-already-in-use', t);
    expect(result).toBe('auth.errors.emailInUse');
  });

  it('maps weak-password to weakPassword message', () => {
    const result = mapAuthError('weak-password', t);
    expect(result).toBe('auth.errors.weakPassword');
  });

  it('maps too-many-requests to tooManyRequests message', () => {
    const result = mapAuthError('too-many-requests', t);
    expect(result).toBe('auth.errors.tooManyRequests');
  });

  it('maps network-request-failed to networkError message', () => {
    const result = mapAuthError('network-request-failed', t);
    expect(result).toBe('auth.errors.networkError');
  });

  it('maps not-configured to notConfigured message', () => {
    const result = mapAuthError('not-configured', t);
    expect(result).toBe('auth.errors.notConfigured');
  });

  it('maps unknown error codes to generic message', () => {
    const result = mapAuthError('unknown-error', t);
    expect(result).toBe('auth.errors.generic');
  });

  it('maps empty string to generic message', () => {
    const result = mapAuthError('', t);
    expect(result).toBe('auth.errors.generic');
  });
});

describe('mapBridgeError', () => {
  it('maps ACCOUNT_SUSPENDED to accountSuspended message', () => {
    const result = mapBridgeError('ACCOUNT_SUSPENDED', t);
    expect(result).toBe('auth.errors.accountSuspended');
  });

  it('maps TOKEN_EXPIRED_OR_INVALID to tokenInvalid message', () => {
    const result = mapBridgeError('TOKEN_EXPIRED_OR_INVALID', t);
    expect(result).toBe('auth.errors.tokenInvalid');
  });

  it('maps other Bridge error codes to generic message', () => {
    const result = mapBridgeError('RATE_LIMIT_EXCEEDED', t);
    expect(result).toBe('auth.errors.generic');
  });

  it('maps AUTH_REQUIRED to generic message', () => {
    const result = mapBridgeError('AUTH_REQUIRED', t);
    expect(result).toBe('auth.errors.generic');
  });
});

describe('mapNetworkError', () => {
  it('detects auth provider network error by code', () => {
    const error = { code: 'network-request-failed', message: 'Network error' };
    const result = mapNetworkError(error, t);
    expect(result).toBe('auth.errors.networkError');
  });

  it('detects TypeError with "network" in message', () => {
    const error = new TypeError('Failed to fetch: network error');
    const result = mapNetworkError(error, t);
    expect(result).toBe('auth.errors.networkError');
  });

  it('detects TypeError with "Network" (case-insensitive)', () => {
    const error = new TypeError('Network request failed');
    const result = mapNetworkError(error, t);
    expect(result).toBe('auth.errors.networkError');
  });

  it('returns null for non-network errors', () => {
    const error = new Error('Something went wrong');
    const result = mapNetworkError(error, t);
    expect(result).toBeNull();
  });

  it('returns null for TypeError without "network" in message', () => {
    const error = new TypeError('Cannot read property of undefined');
    const result = mapNetworkError(error, t);
    expect(result).toBeNull();
  });

  it('returns null for null error', () => {
    const result = mapNetworkError(null, t);
    expect(result).toBeNull();
  });

  it('returns null for undefined error', () => {
    const result = mapNetworkError(undefined, t);
    expect(result).toBeNull();
  });
});
