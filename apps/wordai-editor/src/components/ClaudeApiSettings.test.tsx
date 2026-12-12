import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ClaudeApiSettings, AI_SETTINGS_CHANGED_EVENT, type AiSettingsView } from './ClaudeApiSettings';

const mockInvoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const noKey: AiSettingsView = { provider: 'anthropic', model: 'claude-opus-5-5', endpoint: null, hasApiKey: false, apiKeySource: null };
const withKey: AiSettingsView = { ...noKey, hasApiKey: true, apiKeySource: 'keychain' };

function respond(get: AiSettingsView, save: AiSettingsView | Error = get) {
  mockInvoke.mockImplementation(async (command: string) => {
    if (command === 'get_ai_settings') return get;
    // Tauri rejects with the command's error value, a plain object.
    if (save instanceof Error) throw { code: 'AI_SETTINGS_INVALID', message: save.message };
    return save;
  });
}

const saveCall = () => mockInvoke.mock.calls.find(([command]) => command === 'save_ai_settings')?.[1];

describe('ClaudeApiSettings', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('shows that no key is configured and never shows a stored key', async () => {
    respond(noKey);
    render(<ClaudeApiSettings />);
    await waitFor(() => expect(screen.getByTestId('claude-api-key-state').textContent).toBe('settings.aiEngine.claudeApi.keyMissing'));
    expect((screen.getByTestId('claude-api-key-input') as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('claude-api-remove')).toBeNull();
  });

  it('saves the key, model and endpoint, then clears the key field', async () => {
    respond(noKey, { ...withKey, model: 'claude-sonnet-5-5', endpoint: 'https://gateway.example.com' });
    const changed = vi.fn();
    window.addEventListener(AI_SETTINGS_CHANGED_EVENT, changed);
    render(<ClaudeApiSettings />);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('get_ai_settings'));

    fireEvent.change(screen.getByTestId('claude-api-key-input'), { target: { value: '  test-key  ' } });
    fireEvent.change(screen.getByTestId('claude-model-select'), { target: { value: 'claude-sonnet-5-5' } });
    fireEvent.change(screen.getByTestId('claude-endpoint-input'), { target: { value: 'https://gateway.example.com' } });
    fireEvent.click(screen.getByTestId('claude-api-save'));

    await waitFor(() => expect(screen.getByTestId('claude-api-status').textContent).toBe('settings.aiEngine.claudeApi.saved'));
    expect(saveCall()).toEqual({ model: 'claude-sonnet-5-5', endpoint: 'https://gateway.example.com', apiKey: 'test-key' });
    expect((screen.getByTestId('claude-api-key-input') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('claude-api-key-state').textContent).toBe('settings.aiEngine.claudeApi.keySaved');
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(AI_SETTINGS_CHANGED_EVENT, changed);
  });

  it('leaves the stored key alone when the key field is empty', async () => {
    respond(withKey);
    render(<ClaudeApiSettings />);
    await waitFor(() => expect(screen.getByTestId('claude-api-remove')).toBeTruthy());
    fireEvent.click(screen.getByTestId('claude-api-save'));
    await waitFor(() => expect(saveCall()).toBeDefined());
    expect(saveCall()).toEqual({ model: 'claude-opus-5-5', endpoint: null, apiKey: undefined });
  });

  it('removes the stored key', async () => {
    respond(withKey, noKey);
    render(<ClaudeApiSettings />);
    await waitFor(() => expect(screen.getByTestId('claude-api-remove')).toBeTruthy());
    fireEvent.click(screen.getByTestId('claude-api-remove'));
    await waitFor(() => expect(screen.queryByTestId('claude-api-remove')).toBeNull());
    expect(saveCall().apiKey).toBe('');
  });

  it('keeps a model that is not in the list selectable', async () => {
    respond({ ...noKey, model: 'claude-custom-1' });
    render(<ClaudeApiSettings />);
    await waitFor(() => expect((screen.getByTestId('claude-model-select') as HTMLSelectElement).value).toBe('claude-custom-1'));
  });

  it('shows the error when saving fails', async () => {
    respond(noKey, new Error('Endpoint must start with https://'));
    render(<ClaudeApiSettings />);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('get_ai_settings'));
    fireEvent.click(screen.getByTestId('claude-api-save'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Endpoint must start with https://'));
  });
});
