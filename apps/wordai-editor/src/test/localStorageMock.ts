/**
 * In-memory localStorage for tests.
 *
 * Imported first by `vitest.setup.ts` so it is installed before any module
 * that reads localStorage at import time (e.g. `i18n/index`). Newer Node
 * versions expose their own `localStorage` global, which is undefined unless
 * Node is started with `--localstorage-file`, and it shadows jsdom's.
 */
import { vi } from 'vitest';

export const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = String(value);
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    key: vi.fn((index: number) => Object.keys(store)[index] ?? null),
    get length() {
      return Object.keys(store).length;
    },
  };
})();

Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  configurable: true,
});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: localStorageMock,
    configurable: true,
  });
}
