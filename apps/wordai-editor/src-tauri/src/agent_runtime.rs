/// Bridge to the Orchestra agent runtime (`orchestra-agent`).
///
/// `agent_run` drives one agent run and streams its progress to the webview over a Tauri
/// channel; `agent_cancel` stops it. The run has no tools yet: this is the wiring only.
use crate::ai_service::agent_error_to_ipc;
use crate::ai_settings;
use crate::models::IPCError;
use orchestra_agent::{
    Agent, AgentConfig, AgentEvent, CancellationToken, FinishReason, Message, ToolRegistry, Usage,
};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::ipc::Channel;

/// Managed state: the cancellation token of every run in flight, by run id.
#[derive(Default)]
pub struct AgentRuns {
    tokens: Mutex<HashMap<String, CancellationToken>>,
}

/// Removes a run from [`AgentRuns`] when the command returns, however it returns.
struct RunGuard<'a> {
    runs: &'a AgentRuns,
    run_id: String,
}

impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut tokens) = self.runs.tokens.lock() {
            tokens.remove(&self.run_id);
        }
    }
}

#[derive(Debug, Serialize)]
pub struct AgentRunResult {
    /// The conversation after the run. Send it back as `messages`, with the next user message
    /// appended, to continue.
    pub messages: Vec<Message>,
    pub final_text: String,
    pub finish: FinishReason,
    pub usage: Usage,
    pub steps: u32,
}

fn ipc_error(code: &str, message: impl std::fmt::Display) -> IPCError {
    IPCError {
        code: code.to_string(),
        message: message.to_string(),
    }
}

/// Run the agent on `messages` (which must end with a user message) until the model finishes,
/// streaming `AgentEvent`s to `on_event`. The provider, API key and default model come from
/// the AI settings; `model` overrides the model for this run.
#[tauri::command(rename_all = "snake_case")]
pub async fn agent_run(
    app: tauri::AppHandle,
    run_id: String,
    messages: Vec<Message>,
    model: Option<String>,
    system: Option<String>,
    on_event: Channel<AgentEvent>,
    state: tauri::State<'_, AgentRuns>,
) -> Result<AgentRunResult, IPCError> {
    let (provider, settings) = ai_settings::provider(&app)?;
    let model = model.filter(|m| !m.is_empty()).unwrap_or(settings.model);
    let mut config = AgentConfig::new(model);
    config.system = system.filter(|s| !s.is_empty());
    let agent = Agent::new(provider, ToolRegistry::new(), config);

    let cancel = CancellationToken::new();
    {
        let mut tokens = state
            .tokens
            .lock()
            .map_err(|_| ipc_error("AGENT_STATE_ERROR", "agent run state is poisoned"))?;
        if tokens.contains_key(&run_id) {
            return Err(ipc_error(
                "AGENT_RUN_EXISTS",
                format!("Agent run '{}' is already in progress", run_id),
            ));
        }
        tokens.insert(run_id.clone(), cancel.clone());
    }
    let _guard = RunGuard {
        runs: state.inner(),
        run_id,
    };

    // A failed send means the webview went away; the run is then stopped via `agent_cancel`
    // or ends by itself, so the error is not acted on here.
    let sink = move |event: AgentEvent| {
        let _ = on_event.send(event);
    };
    let outcome = agent
        .run(messages, &sink, &cancel)
        .await
        .map_err(|e| agent_error_to_ipc(&e))?;

    Ok(AgentRunResult {
        messages: outcome.messages,
        final_text: outcome.final_text,
        finish: outcome.finish,
        usage: outcome.usage,
        steps: outcome.steps,
    })
}

/// Cancel a run started with `agent_run`. Returns whether such a run was in flight.
#[tauri::command(rename_all = "snake_case")]
pub fn agent_cancel(run_id: String, state: tauri::State<'_, AgentRuns>) -> bool {
    match state.tokens.lock() {
        Ok(tokens) => tokens.get(&run_id).map(|token| token.cancel()).is_some(),
        Err(_) => false,
    }
}
