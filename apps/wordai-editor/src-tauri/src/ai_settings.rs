/// AI settings — which Claude model to use and how to reach the Anthropic API.
///
/// The API key lives in the operating system's credential store (Keychain, Credential
/// Manager, kernel keyring) and never goes back to the webview. Model and endpoint are not
/// secret and live in `ai_settings.json` in the app data directory. Without a stored key the
/// `ANTHROPIC_API_KEY` environment variable is used, which is convenient in development.
use crate::ai_service::AIServiceConnector;
use crate::models::IPCError;
use orchestra_anthropic::{AnthropicConfig, AnthropicProvider};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::Manager;

pub const DEFAULT_MODEL: &str = "claude-opus-5-5";
const KEYCHAIN_SERVICE: &str = "com.khuepm.wordai-editor";
const KEYCHAIN_ACCOUNT: &str = "anthropic-api-key";
const API_KEY_ENV: &str = "ANTHROPIC_API_KEY";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettings {
    pub model: String,
    /// Base URL of the API; `None` means api.anthropic.com.
    pub endpoint: Option<String>,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            model: DEFAULT_MODEL.to_string(),
            endpoint: None,
        }
    }
}

/// What the webview may know about the settings: everything but the key itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsView {
    pub provider: &'static str,
    pub model: String,
    pub endpoint: Option<String>,
    pub has_api_key: bool,
    /// "keychain" or "environment"; absent when there is no key.
    pub api_key_source: Option<&'static str>,
}

fn error(code: &str, message: impl std::fmt::Display) -> IPCError {
    IPCError {
        code: code.to_string(),
        message: message.to_string(),
    }
}

// ── Settings file ─────────────────────────────────────────────────────────────

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, IPCError> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|_| error("PATH_ERROR", "Cannot resolve app data directory"))?;
    Ok(base.join("ai_settings.json"))
}

/// A missing file means defaults. So does a file that cannot be parsed: the settings are two
/// values the user can set again, and refusing to start AI over them would be worse.
pub fn load_from(path: &Path) -> AiSettings {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_else(|e| {
            eprintln!("[ai_settings] WARNING: ignoring unreadable {:?}: {}", path, e);
            AiSettings::default()
        }),
        Err(_) => AiSettings::default(),
    }
}

pub fn save_to(path: &Path, settings: &AiSettings) -> Result<(), IPCError> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)
            .map_err(|e| error("FILE_IO_ERROR", format!("Cannot create settings directory: {}", e)))?;
    }
    let raw = serde_json::to_string_pretty(settings)
        .map_err(|e| error("SERIALIZE_ERROR", format!("Cannot serialize AI settings: {}", e)))?;
    fs::write(path, raw).map_err(|e| error("FILE_IO_ERROR", format!("Cannot write AI settings: {}", e)))
}

/// Check and normalize what the user typed. The API key is sent to `endpoint`, so anything
/// but HTTPS is refused, except a server on this machine.
pub fn normalize(model: &str, endpoint: Option<&str>) -> Result<AiSettings, IPCError> {
    let model = model.trim();
    if model.is_empty() {
        return Err(error("AI_SETTINGS_INVALID", "Model must not be empty"));
    }
    let endpoint = endpoint.map(str::trim).filter(|e| !e.is_empty());
    if let Some(url) = endpoint {
        let local = ["http://localhost", "http://127.0.0.1", "http://[::1]"]
            .iter()
            .any(|prefix| {
                url.strip_prefix(prefix)
                    .is_some_and(|rest| rest.is_empty() || rest.starts_with([':', '/']))
            });
        if !url.starts_with("https://") && !local {
            return Err(error(
                "AI_SETTINGS_INVALID",
                "Endpoint must start with https:// (http:// is allowed only for localhost)",
            ));
        }
    }
    Ok(AiSettings {
        model: model.to_string(),
        endpoint: endpoint.map(|e| e.trim_end_matches('/').to_string()),
    })
}

// ── API key ───────────────────────────────────────────────────────────────────

fn keychain_entry() -> Result<keyring::Entry, IPCError> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT)
        .map_err(|e| error("AI_KEYCHAIN_ERROR", format!("Cannot open the credential store: {}", e)))
}

fn stored_api_key() -> Result<Option<String>, IPCError> {
    match keychain_entry()?.get_password() {
        Ok(key) if key.is_empty() => Ok(None),
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(error(
            "AI_KEYCHAIN_ERROR",
            format!("Cannot read the API key from the credential store: {}", e),
        )),
    }
}

fn store_api_key(key: &str) -> Result<(), IPCError> {
    let entry = keychain_entry()?;
    let result = if key.is_empty() {
        match entry.delete_credential() {
            Err(keyring::Error::NoEntry) => Ok(()),
            other => other,
        }
    } else {
        entry.set_password(key)
    };
    result.map_err(|e| {
        error(
            "AI_KEYCHAIN_ERROR",
            format!("Cannot update the API key in the credential store: {}", e),
        )
    })
}

/// The key to use and where it came from. A credential store that cannot be read does not
/// hide a key supplied through the environment.
fn resolve_api_key() -> Result<Option<(String, &'static str)>, IPCError> {
    let from_env = || {
        std::env::var(API_KEY_ENV)
            .ok()
            .filter(|key| !key.is_empty())
            .map(|key| (key, "environment"))
    };
    match stored_api_key() {
        Ok(Some(key)) => Ok(Some((key, "keychain"))),
        Ok(None) => Ok(from_env()),
        Err(e) => from_env().map(Some).ok_or(e),
    }
}

fn view(settings: AiSettings) -> Result<AiSettingsView, IPCError> {
    let source = resolve_api_key()?.map(|(_, source)| source);
    Ok(AiSettingsView {
        provider: "anthropic",
        model: settings.model,
        endpoint: settings.endpoint,
        has_api_key: source.is_some(),
        api_key_source: source,
    })
}

// ── Used by the other AI commands ─────────────────────────────────────────────

/// The configured provider and settings, or `AI_NOT_CONFIGURED` when there is no API key.
pub fn provider(app: &tauri::AppHandle) -> Result<(Arc<AnthropicProvider>, AiSettings), IPCError> {
    let settings = load_from(&settings_path(app)?);
    let (key, _) = resolve_api_key()?.ok_or_else(|| {
        error(
            "AI_NOT_CONFIGURED",
            "No Claude API key is configured. Add one in Preferences → AI Engine.",
        )
    })?;
    let mut config = AnthropicConfig::new(key);
    if let Some(endpoint) = &settings.endpoint {
        config.base_url = endpoint.clone();
    }
    let provider = AnthropicProvider::new(config).map_err(|e| error("AI_CONFIG_ERROR", e))?;
    Ok((Arc::new(provider), settings))
}

pub fn connector(app: &tauri::AppHandle) -> Result<AIServiceConnector, IPCError> {
    let (provider, settings) = provider(app)?;
    Ok(AIServiceConnector::new(provider, settings.model))
}

pub fn is_configured() -> bool {
    matches!(resolve_api_key(), Ok(Some(_)))
}

// ── Commands ──────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_ai_settings(app: tauri::AppHandle) -> Result<AiSettingsView, IPCError> {
    view(load_from(&settings_path(&app)?))
}

/// Save model and endpoint. `api_key`: absent leaves the stored key alone, an empty string
/// removes it, anything else replaces it.
#[tauri::command]
pub fn save_ai_settings(
    app: tauri::AppHandle,
    model: String,
    endpoint: Option<String>,
    api_key: Option<String>,
) -> Result<AiSettingsView, IPCError> {
    let settings = normalize(&model, endpoint.as_deref())?;
    if let Some(key) = api_key {
        store_api_key(key.trim())?;
    }
    save_to(&settings_path(&app)?, &settings)?;
    view(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_or_broken_file_gives_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ai_settings.json");
        assert_eq!(load_from(&path), AiSettings::default());
        fs::write(&path, "{not json").unwrap();
        assert_eq!(load_from(&path), AiSettings::default());
        fs::write(&path, "{}").unwrap();
        assert_eq!(load_from(&path).model, DEFAULT_MODEL);
    }

    #[test]
    fn saved_settings_load_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("ai_settings.json");
        let settings = AiSettings {
            model: "claude-sonnet-5-5".to_string(),
            endpoint: Some("https://gateway.example.com".to_string()),
        };
        save_to(&path, &settings).unwrap();
        assert_eq!(load_from(&path), settings);
        let raw = fs::read_to_string(&path).unwrap();
        assert!(!raw.to_lowercase().contains("key"), "the file holds no key: {raw}");
    }

    #[test]
    fn normalize_trims_and_drops_an_empty_endpoint() {
        let settings = normalize("  claude-haiku-5-5 ", Some("  ")).unwrap();
        assert_eq!(settings.model, "claude-haiku-5-5");
        assert_eq!(settings.endpoint, None);
        let settings = normalize("m", Some("https://gateway.example.com/")).unwrap();
        assert_eq!(settings.endpoint.as_deref(), Some("https://gateway.example.com"));
    }

    #[test]
    fn normalize_refuses_an_empty_model_and_plain_http() {
        assert_eq!(normalize(" ", None).unwrap_err().code, "AI_SETTINGS_INVALID");
        for bad in [
            "http://gateway.example.com",
            "http://localhost.evil.com",
            "ftp://localhost",
            "gateway.example.com",
        ] {
            assert_eq!(
                normalize("m", Some(bad)).unwrap_err().code,
                "AI_SETTINGS_INVALID",
                "{bad}"
            );
        }
        for good in ["http://localhost:8787", "http://127.0.0.1:8787/v", "http://localhost"] {
            assert!(normalize("m", Some(good)).is_ok(), "{good}");
        }
    }
}
