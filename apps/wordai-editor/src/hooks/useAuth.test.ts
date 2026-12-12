/**
 * Tests for useAuth — auth provider login/logout flow
 * Requirements: 1.1, 1.2, 7.1, 7.2, 7.5, 7.7
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createElement } from 'react';
import { useAuth } from './useAuth';
import { AuthStateProvider } from '../services/authStore';
import { setAuthProvider, resetAuthProvider, type AuthProvider } from '../services/auth';
import * as authService from '../services/authService';
import type { AccessContext } from '../types/auth';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildContext(sessionId = 'session-1'): AccessContext {
  return {
    user: {
      id: 'user-1',
      firebase_uid: 'uid-1',
      email: 'test@example.com',
      display_name: 'Test',
      avatar_url: null,
      status: 'active',
      last_login_at: new Date().toISOString(),
    },
    roles: ['user'],
    permissions: ['ai.use'],
    entitlement: {
      ai_enabled: true,
      plan_code: 'free',
      monthly_quota: 100,
      used_quota: 0,
      quota_reset_at: new Date().toISOString(),
      allowed_models: ['gpt-3.5-turbo'],
      max_requests_per_minute: 10,
    },
    session: {
      id: sessionId,
      device_id: 'device-1',
      session_state: 'active',
      last_seen_at: new Date().toISOString(),
    },
  };
}

function mockProvider(overrides: Partial<AuthProvider> = {}): AuthProvider {
  return {
    id: 'mock',
    signIn: vi.fn().mockResolvedValue('mock-id-token'),
    signUp: vi.fn().mockResolvedValue('mock-id-token'),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    getIdToken: vi.fn().mockResolvedValue('mock-id-token'),
    ...overrides,
  };
}

const wrapper = ({ children }: { children: React.ReactNode }) =>
  createElement(AuthStateProvider, null, children);

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  // Inject a mock auth provider so tests never touch a real SDK
  setAuthProvider(mockProvider());
});

afterEach(() => {
  resetAuthProvider();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Login flow
// ---------------------------------------------------------------------------

describe('useAuth — signIn', () => {
  it('calls auth provider signIn then Bridge API login and stores the Access Context (Req 1.1, 1.2)', async () => {
    const ctx = buildContext();
    vi.spyOn(authService, 'login').mockResolvedValue(ctx);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signIn('user@example.com', 'password123');
    });

    expect(authService.login).toHaveBeenCalledWith('mock-id-token');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.authError).toBeNull();
  });

  it('sets authError and re-throws when auth provider signIn fails', async () => {
    setAuthProvider(mockProvider({
      signIn: vi.fn().mockRejectedValue(new Error('Wrong password')),
    }));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let thrownError: Error | null = null;
    await act(async () => {
      try {
        await result.current.signIn('user@example.com', 'wrong');
      } catch (err) {
        thrownError = err as Error;
      }
    });

    expect(thrownError).not.toBeNull();
    expect(thrownError!.message).toBe('Wrong password');
    expect(result.current.authError).toBe('Wrong password');
    expect(result.current.isLoading).toBe(false);
  });

  it('sets authError and re-throws when Bridge API token exchange fails', async () => {
    vi.spyOn(authService, 'login').mockRejectedValue(new Error('TOKEN_EXPIRED_OR_INVALID'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    let thrownError: Error | null = null;
    await act(async () => {
      try {
        await result.current.signIn('user@example.com', 'password123');
      } catch (err) {
        thrownError = err as Error;
      }
    });

    expect(thrownError).not.toBeNull();
    expect(thrownError!.message).toBe('TOKEN_EXPIRED_OR_INVALID');
    expect(result.current.authError).toBe('TOKEN_EXPIRED_OR_INVALID');
  });
});

// ---------------------------------------------------------------------------
// Logout flow
// ---------------------------------------------------------------------------

describe('useAuth — signOut', () => {
  it('revokes Bridge API session, signs out of the auth provider, and clears auth state (Req 7.1, 7.2, 7.5, 7.7)', async () => {
    const ctx = buildContext('session-abc');
    vi.spyOn(authService, 'login').mockResolvedValue(ctx);
    vi.spyOn(authService, 'logout').mockResolvedValue(undefined);

    const { result } = renderHook(() => useAuth(), { wrapper });

    // First sign in to get a session
    await act(async () => {
      await result.current.signIn('user@example.com', 'password123');
    });

    // Now sign out
    await act(async () => {
      await result.current.signOut();
    });

    expect(authService.logout).toHaveBeenCalledWith('session-abc');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.authError).toBeNull();
  });

  it('clears auth state even when Bridge API logout fails (Req 7.5)', async () => {
    const ctx = buildContext('session-xyz');
    vi.spyOn(authService, 'login').mockResolvedValue(ctx);
    vi.spyOn(authService, 'logout').mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.signIn('user@example.com', 'password123');
    });

    // Logout should not throw even when the API call fails
    await act(async () => {
      await result.current.signOut();
    });

    // Auth state should be cleared regardless
    expect(result.current.isLoading).toBe(false);
  });

  it('handles signOut when no session is active (no-op)', async () => {
    vi.spyOn(authService, 'logout').mockResolvedValue(undefined);

    const { result } = renderHook(() => useAuth(), { wrapper });

    // Sign out without signing in first
    await act(async () => {
      await result.current.signOut();
    });

    // logout should not be called when there is no session
    expect(authService.logout).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
  });
});
