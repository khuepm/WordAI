/**
 * Unit tests for UserMenuAuthenticated component
 * Requirements: 7.1, 7.2, 7.3, 7.4, 7.5
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  UserMenuAuthenticated,
  type UserMenuAuthenticatedProps,
} from './UserMenuAuthenticated';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

/** Inline style attribute, for values jsdom does not parse (e.g. var(), animation). */
const styleAttr = (el: Element) => el.getAttribute('style') ?? '';

function renderMenu(overrides: Partial<UserMenuAuthenticatedProps> = {}) {
  const defaultProps: UserMenuAuthenticatedProps = {
    user: {
      displayName: 'John Doe',
      email: 'john@example.com',
    },
    onSignOut: vi.fn(),
    ...overrides,
  };
  return { ...render(<UserMenuAuthenticated {...defaultProps} />), props: defaultProps };
}

describe('UserMenuAuthenticated', () => {
  describe('Popover container (Req 7.1)', () => {
    it('renders with correct popover styling classes', () => {
      renderMenu();
      const container = screen.getByTestId('user-menu-authenticated');
      expect(container.style.width).toBe('320px');
      expect(container.style.backgroundColor).toBe('rgba(255, 255, 255, 0.8)');
      expect(container.style.borderRadius).toBe('0.75rem');
      expect(container.style.overflow).toBe('hidden');
    });
  });

  describe('Header Block (Req 7.2)', () => {
    it('displays user display name', () => {
      renderMenu();
      expect(screen.getByText('John Doe')).toBeInTheDocument();
    });

    it('displays user email', () => {
      renderMenu();
      expect(screen.getByText('john@example.com')).toBeInTheDocument();
    });

    it('displays plan badge when plan is provided', () => {
      renderMenu({ user: { displayName: 'Jane', email: 'jane@test.com', plan: 'PRO' } });
      expect(screen.getByText('PRO')).toBeInTheDocument();
    });

    it('does not display plan badge when plan is not provided', () => {
      renderMenu();
      expect(screen.queryByText('PRO')).not.toBeInTheDocument();
    });

    it('displays avatar image when avatarUrl is provided', () => {
      renderMenu({
        user: {
          displayName: 'Jane',
          email: 'jane@test.com',
          avatarUrl: 'https://example.com/avatar.png',
        },
      });
      const img = screen.getByAltText('Jane');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', 'https://example.com/avatar.png');
    });

    it('displays fallback person icon when no avatarUrl', () => {
      renderMenu();
      expect(screen.getByText('person')).toBeInTheDocument();
    });

    it('calls onOpenProfile when header block is clicked', () => {
      const onOpenProfile = vi.fn();
      renderMenu({ onOpenProfile });
      fireEvent.click(screen.getByTestId('user-menu-profile-button'));
      expect(onOpenProfile).toHaveBeenCalledTimes(1);
    });

    it('renders online indicator', () => {
      const { container } = renderMenu();
      const indicator = Array.from(container.querySelectorAll<HTMLElement>('div')).find(
        (el) => el.style.backgroundColor === 'rgb(16, 185, 129)',
      );
      expect(indicator).toBeDefined();
      expect(indicator!.style.borderRadius).toBe('50%');
    });
  });

  describe('Tonal dividers (Req 7.3)', () => {
    it('renders tonal dividers with correct classes', () => {
      renderMenu();
      const container = screen.getByTestId('user-menu-authenticated');
      const dividers = Array.from(container.children).filter(
        (el) => (el as HTMLElement).style.height === '8px',
      );
      expect(dividers.length).toBe(2);
      dividers.forEach((d) => expect(styleAttr(d)).toContain('--md-sys-color-surface-container-low'));
    });
  });

  describe('My Library item (Req 7.4)', () => {
    it('renders My Library button with folder icon', () => {
      renderMenu();
      expect(screen.getByText('folder')).toBeInTheDocument();
      expect(screen.getByTestId('user-menu-library-button')).toBeInTheDocument();
    });

    it('calls onOpenLibrary when clicked', () => {
      const onOpenLibrary = vi.fn();
      renderMenu({ onOpenLibrary });
      fireEvent.click(screen.getByTestId('user-menu-library-button'));
      expect(onOpenLibrary).toHaveBeenCalledTimes(1);
    });
  });

  describe('Sign Out item (Req 7.5)', () => {
    it('renders Sign Out button with logout icon', () => {
      renderMenu();
      expect(screen.getByText('logout')).toBeInTheDocument();
      expect(screen.getByTestId('user-menu-signout-button')).toBeInTheDocument();
    });

    it('calls onSignOut when clicked', () => {
      const onSignOut = vi.fn();
      renderMenu({ onSignOut });
      fireEvent.click(screen.getByTestId('user-menu-signout-button'));
      expect(onSignOut).toHaveBeenCalledTimes(1);
    });

    it('has error text color styling', () => {
      renderMenu();
      const btn = screen.getByTestId('user-menu-signout-button');
      expect(styleAttr(btn)).toContain('color: var(--md-sys-color-error');
    });
  });

  describe('isSigningOut state (Req 11.4)', () => {
    it('shows spinning progress_activity icon when isSigningOut is true', () => {
      renderMenu({ isSigningOut: true });
      const spinner = screen.getByText('progress_activity');
      expect(spinner).toBeInTheDocument();
      expect(styleAttr(spinner)).toContain('spin 1s linear infinite');
      expect(styleAttr(spinner)).toContain('--md-sys-color-error');
    });

    it('hides logout icon when isSigningOut is true', () => {
      renderMenu({ isSigningOut: true });
      expect(screen.queryByText('logout')).not.toBeInTheDocument();
    });

    it('disables other menu items when isSigningOut is true', () => {
      renderMenu({ isSigningOut: true });
      const profileBtn = screen.getByTestId('user-menu-profile-button');
      const libraryBtn = screen.getByTestId('user-menu-library-button');
      expect(profileBtn.style.pointerEvents).toBe('none');
      expect(profileBtn.style.opacity).toBe('0.5');
      expect(libraryBtn.style.pointerEvents).toBe('none');
      expect(libraryBtn.style.opacity).toBe('0.5');
      expect(screen.getByTestId('user-menu-signout-button')).toBeDisabled();
    });

    it('does not disable items when isSigningOut is false', () => {
      renderMenu({ isSigningOut: false });
      const profileBtn = screen.getByTestId('user-menu-profile-button');
      const libraryBtn = screen.getByTestId('user-menu-library-button');
      expect(profileBtn.style.pointerEvents).toBe('auto');
      expect(profileBtn.style.opacity).toBe('1');
      expect(libraryBtn.style.pointerEvents).toBe('auto');
      expect(libraryBtn.style.opacity).toBe('1');
      expect(screen.getByTestId('user-menu-signout-button')).not.toBeDisabled();
    });
  });
});
