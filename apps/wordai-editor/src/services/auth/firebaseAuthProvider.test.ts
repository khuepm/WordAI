/**
 * Unit tests for the Firebase AuthProvider: lazy init, SDK calls, error mapping.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('firebase/app', () => ({
  getApps: vi.fn(() => []),
  initializeApp: vi.fn((config: unknown, name: string) => ({ name, options: config })),
}));

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({ currentUser: null })),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
}));

import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { createFirebaseAuthProvider, toAuthProviderError } from './firebaseAuthProvider';
import { AuthProviderError } from './types';

const config = { apiKey: 'key', authDomain: 'example.firebaseapp.com', projectId: 'example' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createFirebaseAuthProvider — initialization', () => {
  it('does not touch the Firebase SDK until first use', () => {
    createFirebaseAuthProvider(config);
    expect(initializeApp).not.toHaveBeenCalled();
    expect(getAuth).not.toHaveBeenCalled();
  });

  it('initializes the SDK once across calls', async () => {
    vi.mocked(sendPasswordResetEmail).mockResolvedValue(undefined);
    const provider = createFirebaseAuthProvider(config);

    await provider.resetPassword('a@example.com');
    await provider.resetPassword('b@example.com');

    expect(initializeApp).toHaveBeenCalledTimes(1);
    expect(getAuth).toHaveBeenCalledTimes(1);
  });

  it('rejects with not-configured when config is missing, without loading the SDK', async () => {
    const provider = createFirebaseAuthProvider({ apiKey: undefined, authDomain: '', projectId: '' });

    await expect(provider.signIn('a@example.com', 'pw')).rejects.toMatchObject({
      name: 'AuthProviderError',
      code: 'not-configured',
    });
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it('signOut and getIdToken are harmless when not configured', async () => {
    const provider = createFirebaseAuthProvider({});

    await expect(provider.signOut()).resolves.toBeUndefined();
    await expect(provider.getIdToken()).resolves.toBeNull();
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it('maps an invalid API key at init to not-configured and retries on the next call', async () => {
    vi.mocked(getAuth).mockImplementationOnce(() => {
      throw Object.assign(new Error('Firebase: Error (auth/invalid-api-key).'), {
        code: 'auth/invalid-api-key',
      });
    });
    vi.mocked(sendPasswordResetEmail).mockResolvedValue(undefined);
    const provider = createFirebaseAuthProvider(config);

    await expect(provider.resetPassword('a@example.com')).rejects.toMatchObject({
      code: 'not-configured',
    });
    await expect(provider.resetPassword('a@example.com')).resolves.toBeUndefined();
  });
});

describe('createFirebaseAuthProvider — operations', () => {
  it('signIn returns the ID token', async () => {
    const getIdToken = vi.fn().mockResolvedValue('id-token');
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({ user: { getIdToken } } as never);

    const token = await createFirebaseAuthProvider(config).signIn('user@example.com', 'pw');

    expect(signInWithEmailAndPassword).toHaveBeenCalledWith(expect.anything(), 'user@example.com', 'pw');
    expect(token).toBe('id-token');
  });

  it('signUp creates the user, sets the display name and returns the ID token', async () => {
    const user = { getIdToken: vi.fn().mockResolvedValue('new-token') };
    vi.mocked(createUserWithEmailAndPassword).mockResolvedValue({ user } as never);
    vi.mocked(updateProfile).mockResolvedValue(undefined);

    const token = await createFirebaseAuthProvider(config).signUp('new@example.com', 'pw', 'Jane');

    expect(createUserWithEmailAndPassword).toHaveBeenCalledWith(expect.anything(), 'new@example.com', 'pw');
    expect(updateProfile).toHaveBeenCalledWith(user, { displayName: 'Jane' });
    expect(token).toBe('new-token');
  });

  it('resetPassword sends the reset email', async () => {
    vi.mocked(sendPasswordResetEmail).mockResolvedValue(undefined);

    await createFirebaseAuthProvider(config).resetPassword('user@example.com');

    expect(sendPasswordResetEmail).toHaveBeenCalledWith(expect.anything(), 'user@example.com');
  });

  it('signOut signs out of the auth instance', async () => {
    vi.mocked(signOut).mockResolvedValue(undefined);

    await createFirebaseAuthProvider(config).signOut();

    expect(signOut).toHaveBeenCalledWith(expect.anything());
  });

  it('getIdToken returns null when no user is signed in', async () => {
    await expect(createFirebaseAuthProvider(config).getIdToken()).resolves.toBeNull();
  });

  it('translates Firebase error codes to AuthErrorCode', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(
      Object.assign(new Error('bad'), { code: 'auth/invalid-credential' }),
    );

    const error = await createFirebaseAuthProvider(config)
      .signIn('user@example.com', 'wrong')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AuthProviderError);
    expect(error).toMatchObject({ code: 'invalid-credential' });
  });
});

describe('toAuthProviderError', () => {
  it.each([
    ['auth/wrong-password', 'invalid-credential'],
    ['auth/user-not-found', 'user-not-found'],
    ['auth/email-already-in-use', 'email-already-in-use'],
    ['auth/weak-password', 'weak-password'],
    ['auth/too-many-requests', 'too-many-requests'],
    ['auth/network-request-failed', 'network-request-failed'],
    ['auth/something-new', 'unknown'],
  ])('maps %s to %s', (firebaseCode, expected) => {
    expect(toAuthProviderError({ code: firebaseCode }).code).toBe(expected);
  });

  it('maps errors without a code to unknown', () => {
    expect(toAuthProviderError(new Error('boom')).code).toBe('unknown');
  });

  it('passes AuthProviderError through unchanged', () => {
    const original = new AuthProviderError('weak-password');
    expect(toAuthProviderError(original)).toBe(original);
  });
});
