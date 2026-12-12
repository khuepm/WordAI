/**
 * Auth provider registry and facade.
 *
 * Components and hooks import the functions below and never an identity
 * provider SDK. The active provider is chosen from `VITE_AUTH_PROVIDER`
 * (default `firebase`) the first time it is needed, so a missing or invalid
 * configuration surfaces as an `AuthProviderError('not-configured')` on use
 * instead of crashing the app at startup.
 *
 * Tests replace the provider with `setAuthProvider`.
 */

import { createFirebaseAuthProvider } from './firebaseAuthProvider';
import { AuthProviderError, type AuthProvider } from './types';

export { AuthProviderError } from './types';
export type { AuthProvider, AuthErrorCode } from './types';

function notConfiguredProvider(id: string, message: string): AuthProvider {
  const fail = async (): Promise<never> => {
    throw new AuthProviderError('not-configured', message);
  };
  return {
    id,
    signIn: fail,
    signUp: fail,
    resetPassword: fail,
    signOut: async () => undefined,
    getIdToken: async () => null,
  };
}

export function createConfiguredAuthProvider(
  env: Record<string, string | undefined> = import.meta.env,
): AuthProvider {
  const providerId = (env.VITE_AUTH_PROVIDER ?? 'firebase').trim().toLowerCase();

  switch (providerId) {
    case 'firebase':
      return createFirebaseAuthProvider({
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
      });
    default:
      return notConfiguredProvider(
        providerId,
        `Unknown auth provider "${providerId}" (VITE_AUTH_PROVIDER).`,
      );
  }
}

let activeProvider: AuthProvider | null = null;

export function getAuthProvider(): AuthProvider {
  if (!activeProvider) activeProvider = createConfiguredAuthProvider();
  return activeProvider;
}

/** Replace the active provider (tests, or a provider chosen at runtime). */
export function setAuthProvider(provider: AuthProvider): void {
  activeProvider = provider;
}

/** Drop the active provider; the next call builds it again from env. */
export function resetAuthProvider(): void {
  activeProvider = null;
}

export function authSignIn(email: string, password: string): Promise<string> {
  return getAuthProvider().signIn(email, password);
}

export function authSignUp(email: string, password: string, displayName: string): Promise<string> {
  return getAuthProvider().signUp(email, password, displayName);
}

export function authResetPassword(email: string): Promise<void> {
  return getAuthProvider().resetPassword(email);
}

export function authSignOut(): Promise<void> {
  return getAuthProvider().signOut();
}

export function authGetIdToken(): Promise<string | null> {
  return getAuthProvider().getIdToken();
}
