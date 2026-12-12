/**
 * Unit tests for ResetSuccessView component
 * Requirements: 6.1, 6.2, 6.3, 6.4, 6.5
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ResetSuccessView, type ResetSuccessViewProps } from './ResetSuccessView';
import i18n from '../../i18n';

function renderResetSuccessView(overrides: Partial<ResetSuccessViewProps> = {}) {
  const defaultProps: ResetSuccessViewProps = {
    onNavigate: vi.fn(),
    ...overrides,
  };
  return { ...render(<ResetSuccessView {...defaultProps} />), props: defaultProps };
}

describe('ResetSuccessView — container styling (Req 6.1)', () => {
  it('renders a glassmorphism container with correct classes', () => {
    renderResetSuccessView();

    // Styled inline since the auth UI restyle (commit e240c76).
    const container = screen.getByRole('heading', { level: 2 }).closest('div') as HTMLElement;
    expect(container.style.backgroundColor).toBe('rgba(255, 255, 255, 0.8)');
    expect(container.style.borderRadius).toBe('1.5rem');
    expect(container.style.padding).toBe('3rem');
    expect(container.style.boxShadow).toContain('rgba(199, 196, 215, 0.15)');
  });

  it('renders a top glow gradient bar', () => {
    const { container } = renderResetSuccessView();

    const root = container.firstElementChild as HTMLElement;
    const glowBar = root.firstElementChild as HTMLElement;
    expect(glowBar.style.position).toBe('absolute');
    expect(glowBar.style.height).toBe('4px');
    expect(glowBar.getAttribute('style')).toContain('linear-gradient(to right, transparent, rgba(67, 67, 213, 0.3), transparent)');
  });
});

describe('ResetSuccessView — success icon (Req 6.2)', () => {
  it('renders a filled check_circle icon at 80px in primary color', () => {
    renderResetSuccessView();

    const icon = screen.getByText('check_circle');
    expect(icon).toHaveClass('material-symbols-outlined');
    expect(icon.style.fontSize).toBe('80px');
    expect(icon.getAttribute('style')).toContain('--md-sys-color-primary');
    expect(icon.getAttribute('style')).toContain("'FILL' 1");
  });

  it('renders a background glow behind the icon', () => {
    const { container } = renderResetSuccessView();

    const icon = screen.getByText('check_circle');
    const glow = icon.previousElementSibling as HTMLElement;
    expect(glow).not.toBeNull();
    expect(glow.style.borderRadius).toBe('50%');
    expect(glow.style.transform).toBe('scale(1.5)');
    expect(glow.getAttribute('style')).toContain('blur(20px)');
    expect(container).toContainElement(glow);
  });
});

describe('ResetSuccessView — heading (Req 6.3)', () => {
  it('displays the success heading with correct text', () => {
    renderResetSuccessView();

    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent(i18n.t('auth.resetSuccess.title'));
  });

  it('has correct styling classes on heading', () => {
    renderResetSuccessView();

    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveClass('font-headline');
    expect(heading).toHaveClass('font-bold');
    expect(heading).toHaveClass('tracking-tight');
  });
});

describe('ResetSuccessView — subtitle (Req 6.4)', () => {
  it('displays the subtitle text', () => {
    renderResetSuccessView();

    expect(screen.getByText(i18n.t('auth.resetSuccess.subtitle'))).toBeInTheDocument();
  });

  it('has correct styling classes on subtitle', () => {
    renderResetSuccessView();

    const subtitle = screen.getByText(i18n.t('auth.resetSuccess.subtitle'));
    expect(subtitle).toHaveClass('font-body');
    expect(subtitle).toHaveClass('text-lg');
    expect(subtitle).toHaveClass('text-on-surface-variant');
  });
});

describe('ResetSuccessView — back to login button (Req 6.5)', () => {
  it('renders the back to login button with correct text', () => {
    renderResetSuccessView();

    const button = screen.getByTestId('nav-to-login-from-success');
    expect(button).toHaveTextContent(i18n.t('auth.resetSuccess.backToLogin'));
  });

  it('has correct styling classes on button', () => {
    renderResetSuccessView();

    const button = screen.getByTestId('nav-to-login-from-success');
    expect(button).toHaveClass('bg-primary');
    expect(button).toHaveClass('text-on-primary');
    expect(button).toHaveClass('rounded-xl');
    expect(button).toHaveClass('font-headline');
    expect(button).toHaveClass('text-xs');
    expect(button).toHaveClass('uppercase');
    expect(button).toHaveClass('font-bold');
    expect(button).toHaveClass('px-10');
    expect(button).toHaveClass('py-4');
  });

  it('calls onNavigate with "login" when clicked', () => {
    const onNavigate = vi.fn();
    renderResetSuccessView({ onNavigate });

    const button = screen.getByTestId('nav-to-login-from-success');
    fireEvent.click(button);

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('login');
  });
});
