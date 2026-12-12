/**
 * Firebase implementation of `AuthProvider`.
 *
 * The Firebase SDK is loaded and initialized on first use, not at import
 * time, so a missing or invalid config cannot blank the app on startup.
 * Firebase error codes (`auth/...`) are translated to `AuthErrorCode`.
 */

import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import { AuthProviderError, type AuthErrorCode, type AuthProvider } from './types';

export interface FirebaseAuthConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
}

type FirebaseAuthSdk = typeof import('firebase/auth');

interface FirebaseSession {
  auth: Auth;
  sdk: FirebaseAuthSdk;
}

const FIREBASE_APP_NAME = 'wordai-auth';

const FIREBASE_CODE_MAP: Record<string, AuthErrorCode> = {
  'auth/invalid-credential': 'invalid-credential',
  'auth/wrong-password': 'invalid-credential',
  'auth/invalid-email': 'invalid-credential',
  'auth/user-not-found': 'user-not-found',
  'auth/email-already-in-use': 'email-already-in-use',
  'auth/weak-password': 'weak-password',
  'auth/too-many-requests': 'too-many-requests',
  'auth/network-request-failed': 'network-request-failed',
  'auth/invalid-api-key': 'not-configured',
  'auth/api-key-not-valid': 'not-configured',
  'auth/configuration-not-found': 'not-configured',
};

export function toAuthProviderError(error: unknown): AuthProviderError {
  if (error instanceof AuthProviderError) return error;

  const firebaseCode =
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
  const code = FIREBASE_CODE_MAP[firebaseCode] ?? 'unknown';
  const message = error instanceof Error ? error.message : String(error);
  return new AuthProviderError(code, message, { cause: error });
}

export function createFirebaseAuthProvider(config: FirebaseAuthConfig): AuthProvider {
  const isConfigured = Boolean(config.apiKey && config.authDomain && config.projectId);
  let sessionPromise: Promise<FirebaseSession> | null = null;

  function loadSession(): Promise<FirebaseSession> {
    if (!isConfigured) {
      return Promise.reject(
        new AuthProviderError(
          'not-configured',
          'Firebase is not configured. Set VITE_FIREBASE_API_KEY, ' +
            'VITE_FIREBASE_AUTH_DOMAIN and VITE_FIREBASE_PROJECT_ID.',
        ),
      );
    }
    if (!sessionPromise) {
      sessionPromise = (async () => {
        const [appSdk, sdk] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
        const existing = appSdk.getApps().find((a: FirebaseApp) => a.name === FIREBASE_APP_NAME);
        const app = existing ?? appSdk.initializeApp(config, FIREBASE_APP_NAME);
        return { auth: sdk.getAuth(app), sdk };
      })().catch((error: unknown) => {
        // Allow a later call to retry (e.g. after a transient import failure).
        sessionPromise = null;
        throw error;
      });
    }
    return sessionPromise;
  }

  async function run<T>(op: (session: FirebaseSession) => Promise<T>): Promise<T> {
    try {
      return await op(await loadSession());
    } catch (error) {
      throw toAuthProviderError(error);
    }
  }

  return {
    id: 'firebase',

    signIn: (email, password) =>
      run(async ({ auth, sdk }) => {
        const credential = await sdk.signInWithEmailAndPassword(auth, email, password);
        return credential.user.getIdToken();
      }),

    signUp: (email, password, displayName) =>
      run(async ({ auth, sdk }) => {
        const credential = await sdk.createUserWithEmailAndPassword(auth, email, password);
        await sdk.updateProfile(credential.user, { displayName });
        return credential.user.getIdToken();
      }),

    resetPassword: (email) =>
      run(async ({ auth, sdk }) => {
        await sdk.sendPasswordResetEmail(auth, email);
      }),

    signOut: async () => {
      // Nobody can be signed in through an unconfigured provider.
      if (!isConfigured) return;
      await run(({ auth, sdk }) => sdk.signOut(auth));
    },

    getIdToken: async () => {
      if (!isConfigured) return null;
      return run(async ({ auth }) => (auth.currentUser ? auth.currentUser.getIdToken() : null));
    },
  };
}
