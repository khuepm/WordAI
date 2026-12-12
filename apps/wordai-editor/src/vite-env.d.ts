/// <reference types="vite/client" />

declare module "*.json" {
  const content: Record<string, unknown>;
  export default content;
}

interface ImportMetaEnv {
  /** Identity provider used for sign-in: "firebase" (default). */
  readonly VITE_AUTH_PROVIDER?: string;
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
}
