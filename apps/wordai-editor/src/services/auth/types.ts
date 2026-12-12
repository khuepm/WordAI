/**
 * Provider-agnostic authentication contract.
 *
 * The app talks to an identity provider (Firebase today, Lumibase later)
 * only through `AuthProvider`. Each provider translates its own errors into
 * `AuthProviderError` with a normalized `AuthErrorCode`, so UI code never
 * depends on provider-specific error strings.
 */

export type AuthErrorCode =
  | 'invalid-credential'
  | 'user-not-found'
  | 'email-already-in-use'
  | 'weak-password'
  | 'too-many-requests'
  | 'network-request-failed'
  | 'not-configured'
  | 'unknown';

export class AuthProviderError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message?: string, options?: { cause?: unknown }) {
    super(message ?? code);
    this.name = 'AuthProviderError';
    this.code = code;
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export interface AuthProvider {
  /** Provider id, e.g. 'firebase' or 'lumibase'. */
  readonly id: string;

  /** Sign in with email and password. Resolves with the provider's ID token. */
  signIn(email: string, password: string): Promise<string>;

  /** Create an account, set its display name, and resolve with an ID token. */
  signUp(email: string, password: string, displayName: string): Promise<string>;

  /** Send a password reset email. */
  resetPassword(email: string): Promise<void>;

  /** Sign out the current user. Resolves without error when nobody is signed in. */
  signOut(): Promise<void>;

  /** Current user's ID token (refreshed when needed), or null when signed out. */
  getIdToken(): Promise<string | null>;
}
