/**
 * Unit tests for UserMenuGuest component
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UserMenuGuest, type UserMenuGuestProps } from './UserMenuGuest';

// Uses the real i18n set up in vitest.setup.ts (English), so text assertions
// check the strings users actually see.

/** Inline style attribute, for values jsdom does not parse (e.g. var()). */
const styleAttr = (el: Element) => el.getAttribute('style') ?? '';

const GUEST_BANNER =
  'Sign in to sync your theme, typography, and unlock powerful AI models across all devices.';

function renderMenu(overrides: Partial<UserMenuGuestProps> = {}) {
  const defaultProps: UserMenuGuestProps = {
    onSignIn: vi.fn(),
    ...overrides,
  };
  return { ...render(<UserMenuGuest {...defaultProps} />), props: defaultProps };
}

describe('UserMenuGuest', () => {
  describe('Popover container (Req 8.2)', () => {
    it('renders with correct popover styling classes', () => {
      renderMenu();
      const container = screen.getByTestId('user-menu-guest');
      expect(container.style.width).toBe('340px');
      expect(container.style.backgroundColor).toBe('rgba(255, 255, 255, 0.8)');
      expect(container.style.borderRadius).toBe('1.25rem');
      expect(container.style.border).toContain('rgba(199, 196, 215, 0.15)');
      expect(container.style.boxShadow).toContain('rgba(25, 28, 29, 0.06)');
    });
  });

  describe('Info banner (Req 8.3)', () => {
    it('renders info banner with correct styling', () => {
      renderMenu();
      const banner = screen.getByText(GUEST_BANNER).parentElement!.parentElement as HTMLElement;
      expect(banner.style.padding).toBe('1.5rem');
      expect(banner.style.backgroundColor).toBe('rgba(67, 67, 213, 0.05)');
      expect(banner.style.borderBottom).toContain('rgba(199, 196, 215, 0.1)');
    });

    it('renders auto_awesome icon in circular container', () => {
      renderMenu();
      expect(screen.getByText('auto_awesome')).toBeInTheDocument();
    });

    it('renders value proposition text', () => {
      renderMenu();
      expect(screen.getByText(GUEST_BANNER)).toBeInTheDocument();
    });

    it('renders value proposition text with correct styling', () => {
      renderMenu();
      const text = screen.getByText(GUEST_BANNER);
      expect(text.style.fontSize).toBe('0.9rem');
      expect(text.style.fontWeight).toBe('500');
      expect(text.style.lineHeight).toBe('1.6');
      expect(styleAttr(text)).toContain('--md-sys-color-on-surface-variant');
    });
  });

  describe('Sign In / Sign Up button (Req 8.4, 8.6)', () => {
    it('renders Sign In / Sign Up button', () => {
      renderMenu();
      expect(screen.getByTestId('user-menu-signin-button')).toBeInTheDocument();
      expect(screen.getByText('Sign In / Sign Up')).toBeInTheDocument();
    });

    it('has correct styling classes', () => {
      renderMenu();
      const btn = screen.getByTestId('user-menu-signin-button');
      expect(btn.style.width).toBe('100%');
      expect(btn.style.padding).toBe('0.875rem 1.25rem');
      expect(btn.style.borderRadius).toBe('0.75rem');
      expect(btn.style.fontWeight).toBe('600');
      expect(btn.style.fontSize).toBe('0.95rem');
      expect(btn.style.letterSpacing).toBe('0.025em');
      expect(styleAttr(btn)).toContain('--md-sys-color-primary');
      expect(styleAttr(btn)).toContain('--md-sys-color-on-primary');
    });

    it('renders arrow_right_alt icon', () => {
      renderMenu();
      expect(screen.getByText('arrow_right_alt')).toBeInTheDocument();
    });

    it('calls onSignIn when clicked', () => {
      const onSignIn = vi.fn();
      renderMenu({ onSignIn });
      fireEvent.click(screen.getByTestId('user-menu-signin-button'));
      expect(onSignIn).toHaveBeenCalledTimes(1);
    });
  });

  describe('Explore Features link (Req 8.5)', () => {
    it('renders Explore Features link when onExploreFeatures is provided', () => {
      const onExploreFeatures = vi.fn();
      renderMenu({ onExploreFeatures });
      expect(screen.getByTestId('user-menu-explore-button')).toBeInTheDocument();
      expect(screen.getByText('Explore Features')).toBeInTheDocument();
    });

    it('does not render Explore Features link when onExploreFeatures is not provided', () => {
      renderMenu();
      expect(screen.queryByTestId('user-menu-explore-button')).not.toBeInTheDocument();
    });

    it('has correct styling classes', () => {
      const onExploreFeatures = vi.fn();
      renderMenu({ onExploreFeatures });
      const link = screen.getByTestId('user-menu-explore-button');
      expect(link.style.fontSize).toBe('0.8rem');
      expect(link.style.fontWeight).toBe('500');
      expect(link.style.textTransform).toBe('uppercase');
      expect(link.style.letterSpacing).toBe('0.05em');
      expect(styleAttr(link)).toContain('--md-sys-color-outline');
    });

    it('calls onExploreFeatures when clicked', () => {
      const onExploreFeatures = vi.fn();
      renderMenu({ onExploreFeatures });
      fireEvent.click(screen.getByTestId('user-menu-explore-button'));
      expect(onExploreFeatures).toHaveBeenCalledTimes(1);
    });
  });

  describe('Guest state restrictions (Req 8.7)', () => {
    it('does not render Profile, Subscription, My Library, or Sign Out items', () => {
      renderMenu();
      expect(screen.queryByText('Profile')).not.toBeInTheDocument();
      expect(screen.queryByText('Subscription')).not.toBeInTheDocument();
      expect(screen.queryByText('My Library')).not.toBeInTheDocument();
      expect(screen.queryByText('Sign Out')).not.toBeInTheDocument();
      expect(screen.queryByText('person')).not.toBeInTheDocument();
      expect(screen.queryByText('logout')).not.toBeInTheDocument();
      expect(screen.queryByText('folder')).not.toBeInTheDocument();
    });
  });
});
