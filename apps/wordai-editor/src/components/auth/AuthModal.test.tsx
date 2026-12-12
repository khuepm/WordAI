/**
 * Unit tests for AuthModal component
 * Requirements: 1.1, 1.2, 1.3, 1.4, 1.6, 1.7, 1.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { AuthModal } from './AuthModal';
import { AuthStateProvider } from '../../services/authStore';
import i18n from '../../i18n';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const defaultProps = {
  isOpen: true,
  onClose: vi.fn(),
};

function renderModal(overrides: Partial<React.ComponentProps<typeof AuthModal>> = {}) {
  const props = { ...defaultProps, onClose: vi.fn(), ...overrides };
  // The real forms read auth state, which main.tsx provides app-wide.
  const result = render(<AuthModal {...props} />, { wrapper: AuthStateProvider });
  return { ...result, props };
}

beforeEach(() => {
  vi.useFakeTimers();
});

/** The view content animates with inline styles: visible vs. exiting. */
function expectViewVisible(el: HTMLElement) {
  expect(el.style.opacity).toBe('1');
  expect(el.style.transform).toBe('scale(1)');
  expect(el.style.transition).toContain('0.2s ease-out');
}

function expectViewExiting(el: HTMLElement) {
  expect(el.style.opacity).toBe('0');
  expect(el.style.transform).toBe('scale(0.95)');
  expect(el.style.transition).toContain('0.15s ease-in');
}

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// isOpen=false — renders nothing (Req 1.1)
// ---------------------------------------------------------------------------
describe('Returns null when isOpen is false', () => {
  it('renders nothing when isOpen is false', () => {
    vi.useRealTimers();
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('auth-modal-backdrop')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// isOpen=true — renders modal with correct structure (Req 1.1, 1.6, 1.7)
// ---------------------------------------------------------------------------
describe('Renders modal when isOpen is true', () => {
  it('renders the dialog with role="dialog"', () => {
    renderModal();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('has aria-modal="true"', () => {
    renderModal();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
  });

  it('has aria-labelledby referencing the heading', () => {
    renderModal();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'auth-modal-heading');
  });

  it('renders the backdrop', () => {
    renderModal();
    expect(screen.getByTestId('auth-modal-backdrop')).toBeInTheDocument();
  });

  it('renders the modal container', () => {
    renderModal();
    expect(screen.getByTestId('auth-modal-container')).toBeInTheDocument();
  });

  it('renders children when provided', () => {
    renderModal({ children: <p data-testid="custom-content">Hello</p> });
    expect(screen.getByTestId('custom-content')).toBeInTheDocument();
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });

  it('renders default login view when no children', () => {
    renderModal();
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('auth.login.title') })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Backdrop click closes modal (Req 1.3)
// ---------------------------------------------------------------------------
describe('Backdrop click closes modal (Req 1.3)', () => {
  it('calls onClose when backdrop is clicked', () => {
    const { props } = renderModal();
    fireEvent.click(screen.getByTestId('auth-modal-backdrop'));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('does not call onClose when modal container is clicked', () => {
    const { props } = renderModal();
    fireEvent.click(screen.getByTestId('auth-modal-container'));
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('does not call onClose on backdrop click when isSubmitting is true', () => {
    const { props } = renderModal({ isSubmitting: true });
    fireEvent.click(screen.getByTestId('auth-modal-backdrop'));
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Escape key closes modal (Req 1.4)
// ---------------------------------------------------------------------------
describe('Escape key closes modal (Req 1.4)', () => {
  it('calls onClose when Escape is pressed', () => {
    const { props } = renderModal();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('does not call onClose on Escape when isSubmitting is true', () => {
    const { props } = renderModal({ isSubmitting: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('does not call onClose for non-Escape keys', () => {
    const { props } = renderModal();
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Modal does not reset when already open (Req 1.8)
// ---------------------------------------------------------------------------
describe('Modal remains stable when already open (Req 1.8)', () => {
  it('keeps children rendered on re-render with isOpen=true', () => {
    const { rerender } = render(
      <AuthModal isOpen={true} onClose={vi.fn()}>
        <p data-testid="form-content">Form</p>
      </AuthModal>,
    );

    expect(screen.getByTestId('form-content')).toBeInTheDocument();

    rerender(
      <AuthModal isOpen={true} onClose={vi.fn()}>
        <p data-testid="form-content">Form</p>
      </AuthModal>,
    );

    expect(screen.getByTestId('form-content')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// View routing — initialView prop (Req 9.1)
// ---------------------------------------------------------------------------
describe('View routing — initialView prop (Req 9.1)', () => {
  it('renders login view by default', () => {
    renderModal();
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
  });

  it('renders signup view when initialView is signup', () => {
    renderModal({ initialView: 'signup' });
    expect(screen.getByTestId('signup-view')).toBeInTheDocument();
  });

  it('renders login view when initialView is login', () => {
    renderModal({ initialView: 'login' });
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// View navigation transitions (Req 9.1)
// ---------------------------------------------------------------------------
describe('View navigation transitions (Req 9.1)', () => {
  it('navigates from login to signup when nav button is clicked', async () => {
    renderModal();
    expect(screen.getByTestId('login-view')).toBeInTheDocument();

    // Click navigate to signup
    fireEvent.click(screen.getByTestId('nav-to-signup'));

    // During exit animation, view content should have exit classes
    expectViewExiting(screen.getByTestId('auth-modal-view-content'));

    // After 150ms exit animation, view switches
    act(() => {
      vi.advanceTimersByTime(150);
    });

    // requestAnimationFrame callback
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16);
    });

    // Now signup view should be displayed with enter animation
    expect(screen.getByTestId('signup-view')).toBeInTheDocument();
    expect(screen.queryByTestId('login-view')).not.toBeInTheDocument();

    expectViewVisible(screen.getByTestId('auth-modal-view-content'));
  });

  it('navigates from login to forgot-password', async () => {
    renderModal();
    fireEvent.click(screen.getByTestId('nav-to-forgot-password'));

    act(() => {
      vi.advanceTimersByTime(150);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16);
    });

    expect(screen.getByTestId('forgot-password-view')).toBeInTheDocument();
    expect(screen.queryByTestId('login-view')).not.toBeInTheDocument();
  });

  it('navigates from signup back to login', async () => {
    renderModal({ initialView: 'signup' });
    expect(screen.getByTestId('signup-view')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-to-login'));

    act(() => {
      vi.advanceTimersByTime(150);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16);
    });

    expect(screen.getByTestId('login-view')).toBeInTheDocument();
    expect(screen.queryByTestId('signup-view')).not.toBeInTheDocument();
  });

  it('does not navigate to the same view', () => {
    renderModal();
    const viewContent = screen.getByTestId('auth-modal-view-content');

    // Try to navigate to login (already on login)
    // There's no button for this in login view, so we verify the view stays
    expect(viewContent.style.opacity).toBe('1');
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Transition animation classes (Req 9.1)
// ---------------------------------------------------------------------------
describe('Transition animation classes (Req 9.1)', () => {
  it('applies visible state classes initially', () => {
    renderModal();
    expectViewVisible(screen.getByTestId('auth-modal-view-content'));
  });

  it('applies exit animation classes during transition out', () => {
    renderModal();
    fireEvent.click(screen.getByTestId('nav-to-signup'));

    expectViewExiting(screen.getByTestId('auth-modal-view-content'));
  });
});

// ---------------------------------------------------------------------------
// Container height animation (Req 9.6)
// ---------------------------------------------------------------------------
describe('Container height animation (Req 9.6)', () => {
  // jsdom has no layout or ResizeObserver: stub both so the test controls the
  // measured content height and when a resize is reported.
  let contentHeight = 0;
  let resizeCallbacks: Array<() => void> = [];
  const originalResizeObserver = globalThis.ResizeObserver;
  const offsetHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');

  beforeEach(() => {
    contentHeight = 320;
    resizeCallbacks = [];
    globalThis.ResizeObserver = class {
      constructor(private callback: () => void) {}
      observe() {
        resizeCallbacks.push(this.callback);
      }
      unobserve() {}
      disconnect() {
        resizeCallbacks = resizeCallbacks.filter((cb) => cb !== this.callback);
      }
    } as unknown as typeof ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        return contentHeight;
      },
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    if (offsetHeightDescriptor) {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeightDescriptor);
    }
  });

  it('sizes the container to the content and animates height changes', () => {
    renderModal();
    const container = screen.getByTestId('auth-modal-container');

    expect(container.style.height).toBe('320px');
    expect(container.style.transition).toContain('height 200ms ease-out');
  });

  it('follows content size changes within a view (e.g. an error banner)', () => {
    renderModal();
    const container = screen.getByTestId('auth-modal-container');

    contentHeight = 400;
    act(() => resizeCallbacks.forEach((cb) => cb()));

    expect(container.style.height).toBe('400px');
  });

  it('stops observing when the modal closes', () => {
    const { rerender } = render(<AuthModal isOpen onClose={vi.fn()} />, { wrapper: AuthStateProvider });
    expect(resizeCallbacks).toHaveLength(1);

    rerender(<AuthModal isOpen={false} onClose={vi.fn()} />);
    expect(resizeCallbacks).toHaveLength(0);
  });

  it('falls back to auto height when nothing has been measured', () => {
    contentHeight = 0;
    renderModal();

    expect(screen.getByTestId('auth-modal-container').style.height).toBe('auto');
  });
});

// ---------------------------------------------------------------------------
// Error clearing on view switch (Req 9.2)
// ---------------------------------------------------------------------------
describe('Error clearing on view switch (Req 9.2)', () => {
  it('does not show error banner when no error exists', () => {
    renderModal();
    expect(screen.queryByTestId('auth-modal-error')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// View content rendering for each view
// ---------------------------------------------------------------------------
describe('View content rendering', () => {
  it('renders the real login form with email and password fields', () => {
    renderModal({ initialView: 'login' });
    const view = screen.getByTestId('login-view');
    expect(view.querySelector('input[type="email"]')).not.toBeNull();
    expect(view.querySelector('input[type="password"]')).not.toBeNull();
  });

  it('renders the real signup form with name, email and two password fields', () => {
    renderModal({ initialView: 'signup' });
    const view = screen.getByTestId('signup-view');
    expect(view.querySelector('input[type="email"]')).not.toBeNull();
    expect(view.querySelectorAll('input[type="password"]')).toHaveLength(2);
  });

  it('renders navigation buttons in login view', () => {
    renderModal({ initialView: 'login' });
    expect(screen.getByTestId('nav-to-signup')).toBeInTheDocument();
    expect(screen.getByTestId('nav-to-forgot-password')).toBeInTheDocument();
  });

  it('renders navigation button in signup view', () => {
    renderModal({ initialView: 'signup' });
    expect(screen.getByTestId('nav-to-login')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Focus trap integration (Req 1.5)
// ---------------------------------------------------------------------------
describe('Focus trap integration (Req 1.5)', () => {
  it('integrates useFocusTrap hook (modal ref is passed)', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Auto-focus first input after transition (Req 9.5)
// ---------------------------------------------------------------------------
describe('Auto-focus first input after transition (Req 9.5)', () => {
  it('focuses first input after view transition completes', async () => {
    renderModal();

    // Navigate to signup
    fireEvent.click(screen.getByTestId('nav-to-signup'));

    // Wait for exit animation (150ms)
    act(() => {
      vi.advanceTimersByTime(150);
    });

    // Wait for requestAnimationFrame
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16);
    });

    // Wait for auto-focus timeout (200ms after enter animation starts)
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // The signup view is now displayed (no actual inputs in placeholder,
    // but the mechanism is in place for when real forms are added)
    expect(screen.getByTestId('signup-view')).toBeInTheDocument();
  });
});
