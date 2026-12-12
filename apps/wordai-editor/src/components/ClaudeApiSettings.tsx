/**
 * ClaudeApiSettings — connect the AI assistant to the Claude API.
 *
 * The API key is written to the operating system's credential store by the Rust side and
 * never comes back: this component only learns whether one is set.
 */

import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';

export interface AiSettingsView {
  provider: string;
  model: string;
  endpoint: string | null;
  hasApiKey: boolean;
  apiKeySource?: 'keychain' | 'environment' | null;
}

export const CLAUDE_MODELS = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'claude-fable-5-2',
] as const;

/** Fired on `window` after the settings change, so the app can re-check AI availability. */
export const AI_SETTINGS_CHANGED_EVENT = 'wordai:ai-settings-changed';

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string };

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return String(err);
}

const labelStyle = { fontSize: '0.75rem', fontWeight: 700, color: '#18181b', display: 'block', marginBottom: '0.375rem' } as const;
const inputStyle = {
  width: '100%', boxSizing: 'border-box', padding: '0.625rem 0.75rem', fontSize: '0.8125rem',
  border: '1px solid #e4e4e7', borderRadius: '0.5rem', background: '#fff', color: '#18181b', fontFamily: 'inherit',
} as const;

export function ClaudeApiSettings() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<AiSettingsView | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState<string>(CLAUDE_MODELS[0]);
  const [endpoint, setEndpoint] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const apply = useCallback((view: AiSettingsView) => {
    setSettings(view);
    setModel(view.model);
    setEndpoint(view.endpoint ?? '');
    setApiKey('');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const view = await invoke<AiSettingsView | undefined>('get_ai_settings');
        if (!cancelled && view) apply(view);
      } catch (err) {
        if (!cancelled) setStatus({ kind: 'error', message: errorMessage(err) });
      }
    })();
    return () => { cancelled = true; };
  }, [apply]);

  const save = useCallback(async (key: string | undefined) => {
    setStatus({ kind: 'saving' });
    try {
      const view = await invoke<AiSettingsView>('save_ai_settings', {
        model,
        endpoint: endpoint.trim() || null,
        apiKey: key,
      });
      apply(view);
      setStatus({ kind: 'saved' });
      window.dispatchEvent(new Event(AI_SETTINGS_CHANGED_EVENT));
    } catch (err) {
      setStatus({ kind: 'error', message: errorMessage(err) });
    }
  }, [model, endpoint, apply]);

  const models = CLAUDE_MODELS.includes(model as typeof CLAUDE_MODELS[number]) ? CLAUDE_MODELS : [model, ...CLAUDE_MODELS];
  const saving = status.kind === 'saving';
  const keyState = !settings
    ? ''
    : settings.apiKeySource === 'environment'
      ? t('settings.aiEngine.claudeApi.keyFromEnvironment')
      : settings.hasApiKey
        ? t('settings.aiEngine.claudeApi.keySaved')
        : t('settings.aiEngine.claudeApi.keyMissing');

  return (
    <div data-setting-id="ai-engine.claudeApi" data-testid="claude-api-settings">
      <div style={{ marginBottom: '1rem' }}>
        <h3 style={{ fontSize: '0.875rem', fontWeight: 700, color: '#18181b', margin: 0 }}>{t('settings.aiEngine.claudeApi.title')}</h3>
        <p style={{ fontSize: '0.75rem', color: '#71717a', marginTop: '2px' }}>{t('settings.aiEngine.claudeApi.description')}</p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.25rem', border: '1px solid #e4e4e7', borderRadius: '0.75rem', background: '#fafafa' }}>
        <div>
          <label htmlFor="claude-api-key" style={labelStyle}>{t('settings.aiEngine.claudeApi.keyLabel')}</label>
          <input
            id="claude-api-key"
            data-testid="claude-api-key-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={e => setApiKey(e.target.value)}
            placeholder={settings?.hasApiKey ? t('settings.aiEngine.claudeApi.keyPlaceholderSaved') : 'sk-ant-…'}
            style={inputStyle}
          />
          <p data-testid="claude-api-key-state" style={{ fontSize: '10px', color: settings?.hasApiKey ? '#059669' : '#a1a1aa', marginTop: '0.375rem' }}>{keyState}</p>
        </div>

        <div>
          <label htmlFor="claude-model" style={labelStyle}>{t('settings.aiEngine.claudeApi.modelLabel')}</label>
          <select id="claude-model" data-testid="claude-model-select" value={model} onChange={e => setModel(e.target.value)} style={inputStyle}>
            {models.map(id => <option key={id} value={id}>{id}</option>)}
          </select>
        </div>

        <div>
          <label htmlFor="claude-endpoint" style={labelStyle}>{t('settings.aiEngine.claudeApi.endpointLabel')}</label>
          <input
            id="claude-endpoint"
            data-testid="claude-endpoint-input"
            type="url"
            value={endpoint}
            onChange={e => setEndpoint(e.target.value)}
            placeholder="https://api.anthropic.com"
            style={inputStyle}
          />
          <p style={{ fontSize: '10px', color: '#a1a1aa', marginTop: '0.375rem' }}>{t('settings.aiEngine.claudeApi.endpointHint')}</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            data-testid="claude-api-save"
            onClick={() => save(apiKey.trim() || undefined)}
            disabled={saving}
            style={{ padding: '0.5rem 1rem', background: '#4343d5', color: '#fff', border: 'none', borderRadius: '0.5rem', fontSize: '0.75rem', fontWeight: 700, cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.6 : 1 }}
          >
            {t('settings.aiEngine.claudeApi.save')}
          </button>
          {settings?.apiKeySource === 'keychain' && (
            <button
              data-testid="claude-api-remove"
              onClick={() => save('')}
              disabled={saving}
              style={{ padding: '0.5rem 1rem', background: 'none', color: '#ba1a1a', border: '1px solid #e4e4e7', borderRadius: '0.5rem', fontSize: '0.75rem', fontWeight: 700, cursor: saving ? 'default' : 'pointer' }}
            >
              {t('settings.aiEngine.claudeApi.removeKey')}
            </button>
          )}
          {status.kind === 'saved' && <span data-testid="claude-api-status" style={{ fontSize: '0.75rem', color: '#059669' }}>{t('settings.aiEngine.claudeApi.saved')}</span>}
          {status.kind === 'error' && <span data-testid="claude-api-status" role="alert" style={{ fontSize: '0.75rem', color: '#ba1a1a' }}>{status.message}</span>}
        </div>
      </div>
    </div>
  );
}
