/**
 * Unit tests for auth provider selection and the facade functions.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  authSignIn,
  authSignOut,
  createConfiguredAuthProvider,
  resetAuthProvider,
  setAuthProvider,
  type AuthProvider,
} from './index';

afterEach(() => {
  resetAuthProvider();
});

describe('createConfiguredAuthProvider', () => {
  it('defaults to the Firebase provider', () => {
    expect(createConfiguredAuthProvider({}).id).toBe('firebase');
  });

  it('honours VITE_AUTH_PROVIDER, ignoring case and whitespace', () => {
    expect(createConfiguredAuthProvider({ VITE_AUTH_PROVIDER: ' Firebase ' }).id).toBe('firebase');
  });

  it('returns a provider that reports not-configured for an unknown id', async () => {
    const provider = createConfiguredAuthProvider({ VITE_AUTH_PROVIDER: 'nope' });

    expect(provider.id).toBe('nope');
    await expect(provider.signIn('a@example.com', 'pw')).rejects.toMatchObject({
      code: 'not-configured',
    });
    await expect(provider.signOut()).resolves.toBeUndefined();
    await expect(provider.getIdToken()).resolves.toBeNull();
  });
});

describe('facade', () => {
  it('delegates to the provider set with setAuthProvider', async () => {
    const provider: AuthProvider = {
      id: 'mock',
      signIn: vi.fn().mockResolvedValue('token'),
      signUp: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn().mockResolvedValue(undefined),
      getIdToken: vi.fn(),
    };
    setAuthProvider(provider);

    await expect(authSignIn('a@example.com', 'pw')).resolves.toBe('token');
    await authSignOut();

    expect(provider.signIn).toHaveBeenCalledWith('a@example.com', 'pw');
    expect(provider.signOut).toHaveBeenCalled();
  });
});
