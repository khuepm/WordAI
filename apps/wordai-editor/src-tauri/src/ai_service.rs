/// AI Service Connector — the writing-assistant features on top of the Orchestra agent runtime.
///
/// Every feature is one agent run against the configured model provider (Claude, through
/// `orchestra-anthropic`). The connector only knows the provider port, so tests drive it with
/// a scripted provider.
/// Requirements: 6.3, 6.4, 16.1, 16.2, 16.3
use crate::models::{AISuggestion, ArchiveSuggestion, IPCError};
use chrono::Utc;
use orchestra_agent::{
    Agent, AgentConfig, AgentError, CancellationToken, FinishReason, Message, NoopSink, Provider,
    ProviderError, ToolRegistry,
};
use serde::Deserialize;
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

const CHAT_SYSTEM_PROMPT: &str = "You are a writing assistant inside a document editor. \
    Help the user with the document they are working on. Answer in the language the user writes in.";

/// Parsed suggestion from LLM JSON response
#[derive(Debug, Deserialize)]
struct RawSuggestion {
    suggested_text: String,
    explanation: String,
    confidence_score: f32,
}

/// Parsed archive suggestion from LLM JSON response
#[derive(Debug, Deserialize)]
struct RawArchiveSuggestion {
    category: String,
    title: String,
    description: String,
    relevance_score: f64,
}

/// One earlier turn of a chat, as the webview sends it.
#[derive(Debug, Clone, Deserialize)]
pub struct ChatTurn {
    /// "user" or "assistant"
    pub role: String,
    pub content: String,
}

// ── Connector ─────────────────────────────────────────────────────────────────

pub struct AIServiceConnector {
    provider: Arc<dyn Provider>,
    model: String,
}

impl AIServiceConnector {
    pub fn new(provider: Arc<dyn Provider>, model: String) -> Self {
        Self { provider, model }
    }

    /// Request writing suggestions for the given document context.
    /// Requirements: 6.3, 6.4
    pub async fn request_suggestion(
        &self,
        context: &str,
        selected_text: Option<&str>,
    ) -> Result<Vec<AISuggestion>, IPCError> {
        let suggestions_json = self
            .complete(
                "You are a writing assistant. Return ONLY a JSON array of suggestion objects \
                 with fields: suggested_text, explanation, confidence_score (0.0-1.0). \
                 No markdown, no extra text.",
                vec![Message::user(build_suggestion_prompt(context, selected_text))],
            )
            .await?;

        parse_suggestions(&suggestions_json, selected_text.unwrap_or(context))
    }

    /// Send a chat message with the conversation so far and, when given, the document text.
    /// Requirements: 23.2, 23.4
    pub async fn send_chat_message(
        &self,
        message: &str,
        history: &[ChatTurn],
        document_context: Option<&str>,
    ) -> Result<String, IPCError> {
        let system = match document_context.filter(|c| !c.trim().is_empty()) {
            Some(context) => format!(
                "{}\n\nThe document the user is working on:\n<document>\n{}\n</document>",
                CHAT_SYSTEM_PROMPT, context
            ),
            None => CHAT_SYSTEM_PROMPT.to_string(),
        };
        let mut messages: Vec<Message> = history
            .iter()
            .filter(|turn| !turn.content.is_empty())
            .map(|turn| match turn.role.as_str() {
                "assistant" => Message::assistant(turn.content.clone()),
                _ => Message::user(turn.content.clone()),
            })
            .collect();
        messages.push(Message::user(message));
        self.complete(&system, messages).await
    }

    /// Get archive suggestions for a document based on its context.
    /// Requirements: 2.7
    pub async fn get_archive_suggestions(
        &self,
        doc_context: &str,
    ) -> Result<Vec<ArchiveSuggestion>, IPCError> {
        let system_prompt = "You are a document management assistant. Analyze the given document context \
            and suggest items that could be archived. Return ONLY a JSON array of suggestion objects \
            with fields: category (string), title (string), description (string), relevance_score (0.0-1.0). \
            No markdown, no extra text.";

        let user_content = format!(
            "Document context:\n{}\n\nSuggest items from this document that could be archived.",
            doc_context
        );

        let response_json = self
            .complete(system_prompt, vec![Message::user(user_content)])
            .await?;

        parse_archive_suggestions(&response_json)
    }

    /// Generate a summary for archived content.
    /// Requirements: 2.8
    pub async fn generate_archive_summary(&self, content: &str) -> Result<String, IPCError> {
        let system_prompt = "You are a document summarization assistant. Provide a concise summary \
            of the given archived content. Return only the summary text, no extra formatting.";

        let user_content = format!(
            "Archived content:\n{}\n\nProvide a concise summary of this content.",
            content
        );

        self.complete(system_prompt, vec![Message::user(user_content)])
            .await
    }

    // ── Private helpers ───────────────────────────────────────────────────────

    /// One agent run without tools; returns the model's final text.
    async fn complete(&self, system: &str, messages: Vec<Message>) -> Result<String, IPCError> {
        let mut config = AgentConfig::new(self.model.clone());
        config.system = Some(system.to_string());
        let agent = Agent::new(self.provider.clone(), ToolRegistry::new(), config);
        let cancel = CancellationToken::new();

        let run = agent.run(messages, &NoopSink, &cancel);
        let outcome = tokio::time::timeout(REQUEST_TIMEOUT, run)
            .await
            .map_err(|_| IPCError {
                code: "AI_TIMEOUT".to_string(),
                message: format!(
                    "AI request timed out after {} seconds",
                    REQUEST_TIMEOUT.as_secs()
                ),
            })?
            .map_err(|e| agent_error_to_ipc(&e))?;

        match outcome.finish {
            FinishReason::Refusal => Err(IPCError {
                code: "AI_REFUSED".to_string(),
                message: "The model declined this request".to_string(),
            }),
            _ if outcome.final_text.trim().is_empty() => Err(IPCError {
                code: "AI_PARSE_ERROR".to_string(),
                message: "The model returned no text".to_string(),
            }),
            _ => Ok(outcome.final_text),
        }
    }
}

/// Map a failed agent run to the IPC error the webview shows.
pub fn agent_error_to_ipc(err: &AgentError) -> IPCError {
    let code = match &*err.source {
        ProviderError::Api { status: 401 | 403, .. } => "AI_AUTH_ERROR",
        ProviderError::Api { status: 429, .. } => "AI_RATE_LIMITED",
        ProviderError::Api { .. } | ProviderError::Stream { .. } | ProviderError::Protocol(_) => {
            "AI_API_ERROR"
        }
        ProviderError::Transport(_) => "AI_SERVICE_UNAVAILABLE",
        ProviderError::Config(_) => "AI_CONFIG_ERROR",
    };
    IPCError {
        code: code.to_string(),
        message: err.source.to_string(),
    }
}

// ── Free functions (testable without HTTP) ────────────────────────────────────

/// Build the user prompt for suggestion requests.
pub fn build_suggestion_prompt(context: &str, selected_text: Option<&str>) -> String {
    match selected_text {
        Some(sel) => format!(
            "Context:\n{}\n\nSelected text:\n{}\n\nProvide 3 suggestions to improve the selected text.",
            context, sel
        ),
        None => format!(
            "Context:\n{}\n\nProvide 3 suggestions to improve or continue this text.",
            context
        ),
    }
}

/// Parse a JSON string (array of RawSuggestion) into Vec<AISuggestion>.
pub fn parse_suggestions(
    json_str: &str,
    original_text: &str,
) -> Result<Vec<AISuggestion>, IPCError> {
    // Strip markdown code fences if present
    let cleaned = json_str
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let raw: Vec<RawSuggestion> = serde_json::from_str(cleaned).map_err(|e| IPCError {
        code: "AI_PARSE_ERROR".to_string(),
        message: format!("Failed to parse suggestions JSON: {}", e),
    })?;

    Ok(raw
        .into_iter()
        .map(|r| AISuggestion {
            id: Uuid::new_v4().to_string(),
            suggested_text: r.suggested_text,
            explanation: r.explanation,
            confidence_score: r.confidence_score.clamp(0.0, 1.0),
            original_text: original_text.to_string(),
        })
        .collect())
}

/// Parse a JSON string (array of RawArchiveSuggestion) into Vec<ArchiveSuggestion>.
pub fn parse_archive_suggestions(
    json_str: &str,
) -> Result<Vec<ArchiveSuggestion>, IPCError> {
    // Strip markdown code fences if present
    let cleaned = json_str
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let raw: Vec<RawArchiveSuggestion> = serde_json::from_str(cleaned).map_err(|e| IPCError {
        code: "AI_PARSE_ERROR".to_string(),
        message: format!("Failed to parse archive suggestions JSON: {}", e),
    })?;

    Ok(raw
        .into_iter()
        .map(|r| {
            let id = Uuid::new_v4().to_string();
            ArchiveSuggestion {
                id: id.clone(),
                archive_item_id: Uuid::new_v4().to_string(),
                category: r.category,
                title: r.title,
                description: r.description,
                archived_at: Utc::now().timestamp(),
                relevance_score: r.relevance_score.clamp(0.0, 1.0),
            }
        })
        .collect())
}

// ── Unit tests ────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_suggestion_prompt_with_selection() {
        let prompt = build_suggestion_prompt("Some context text", Some("selected part"));
        assert!(prompt.contains("Context:"));
        assert!(prompt.contains("Some context text"));
        assert!(prompt.contains("Selected text:"));
        assert!(prompt.contains("selected part"));
        assert!(prompt.contains("3 suggestions"));
    }

    #[test]
    fn test_build_suggestion_prompt_without_selection() {
        let prompt = build_suggestion_prompt("Some context text", None);
        assert!(prompt.contains("Context:"));
        assert!(prompt.contains("Some context text"));
        assert!(!prompt.contains("Selected text:"));
    }

    // ── 7.5: Response parsing ─────────────────────────────────────────────────

    #[test]
    fn test_parse_suggestions_valid_json() {
        let json_str = r#"[
            {"suggested_text": "Better text", "explanation": "More concise", "confidence_score": 0.9},
            {"suggested_text": "Another option", "explanation": "Different style", "confidence_score": 0.7}
        ]"#;

        let suggestions = parse_suggestions(json_str, "original").unwrap();
        assert_eq!(suggestions.len(), 2);
        assert_eq!(suggestions[0].suggested_text, "Better text");
        assert_eq!(suggestions[0].explanation, "More concise");
        assert!((suggestions[0].confidence_score - 0.9).abs() < 0.001);
        assert_eq!(suggestions[0].original_text, "original");
        // IDs should be valid UUIDs (non-empty)
        assert!(!suggestions[0].id.is_empty());
        assert_ne!(suggestions[0].id, suggestions[1].id);
    }

    #[test]
    fn test_parse_suggestions_strips_markdown_fences() {
        let json_str = "```json\n[{\"suggested_text\":\"A\",\"explanation\":\"B\",\"confidence_score\":0.5}]\n```";
        let suggestions = parse_suggestions(json_str, "orig").unwrap();
        assert_eq!(suggestions.len(), 1);
        assert_eq!(suggestions[0].suggested_text, "A");
    }

    #[test]
    fn test_parse_suggestions_clamps_confidence_score() {
        let json_str = r#"[{"suggested_text":"X","explanation":"Y","confidence_score":1.5}]"#;
        let suggestions = parse_suggestions(json_str, "orig").unwrap();
        assert!((suggestions[0].confidence_score - 1.0).abs() < 0.001);
    }

    #[test]
    fn test_parse_suggestions_invalid_json_returns_parse_error() {
        let result = parse_suggestions("not valid json", "orig");
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert_eq!(err.code, "AI_PARSE_ERROR");
    }

    #[test]
    fn test_parse_suggestions_empty_array() {
        let result = parse_suggestions("[]", "orig").unwrap();
        assert!(result.is_empty());
    }

    #[test]
    fn test_parse_bad_json_gives_parse_error_code() {
        let result = parse_suggestions("{bad}", "orig");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().code, "AI_PARSE_ERROR");
    }


    // ── Connector against a scripted provider ────────────────────────────────

    use async_trait::async_trait;
    use orchestra_agent::{
        Capabilities, ChatRequest, ChatResponse, ChatStream, ContentBlock, Role, StopReason,
        StreamEvent, Usage,
    };
    use std::sync::Mutex;

    /// Answers every request with the same scripted result and records the requests.
    struct Scripted {
        reply: Result<(String, StopReason), ProviderError>,
        requests: Mutex<Vec<ChatRequest>>,
    }

    impl Scripted {
        fn replying(text: &str) -> Arc<Self> {
            Self::with(Ok((text.to_string(), StopReason::EndTurn)))
        }

        fn with(reply: Result<(String, StopReason), ProviderError>) -> Arc<Self> {
            Arc::new(Self {
                reply,
                requests: Mutex::new(Vec::new()),
            })
        }

        fn connector(self: &Arc<Self>) -> AIServiceConnector {
            AIServiceConnector::new(self.clone(), "claude-test".to_string())
        }

        fn only_request(&self) -> ChatRequest {
            let requests = self.requests.lock().unwrap();
            assert_eq!(requests.len(), 1);
            requests[0].clone()
        }
    }

    #[async_trait]
    impl Provider for Scripted {
        fn name(&self) -> &str {
            "scripted"
        }

        fn capabilities(&self, _model: &str) -> Capabilities {
            Capabilities::default()
        }

        async fn stream(&self, request: &ChatRequest) -> Result<ChatStream, ProviderError> {
            self.requests.lock().unwrap().push(request.clone());
            let (text, stop_reason) = self.reply.clone()?;
            let response = ChatResponse {
                message: Message {
                    role: Role::Assistant,
                    content: vec![ContentBlock::Text { text }],
                },
                stop_reason,
                usage: Usage::default(),
                model: request.model.clone(),
            };
            let events = vec![Ok(StreamEvent::Done(Box::new(response)))];
            Ok(Box::pin(futures_util::stream::iter(events)))
        }
    }

    fn api_error(status: u16) -> ProviderError {
        ProviderError::Api {
            status,
            kind: "error".to_string(),
            message: "nope".to_string(),
            request_id: None,
            retry_after: None,
        }
    }

    #[tokio::test]
    async fn test_request_suggestion_runs_on_the_configured_model() {
        let provider = Scripted::replying(
            r#"[{"suggested_text":"Better","explanation":"Clearer","confidence_score":0.8}]"#,
        );
        let suggestions = provider
            .connector()
            .request_suggestion("Some context", Some("worse"))
            .await
            .unwrap();

        assert_eq!(suggestions.len(), 1);
        assert_eq!(suggestions[0].suggested_text, "Better");
        assert_eq!(suggestions[0].original_text, "worse");
        let request = provider.only_request();
        assert_eq!(request.model, "claude-test");
        assert!(request.tools.is_empty());
        assert!(request.system.unwrap().contains("JSON array"));
        assert!(request.messages[0].text().contains("Selected text:\nworse"));
    }

    #[tokio::test]
    async fn test_chat_sends_history_and_document_context() {
        let provider = Scripted::replying("Sure.");
        let history = vec![
            ChatTurn { role: "user".to_string(), content: "Hi".to_string() },
            ChatTurn { role: "assistant".to_string(), content: "Hello!".to_string() },
        ];
        let reply = provider
            .connector()
            .send_chat_message("Shorten it", &history, Some("Once upon a time"))
            .await
            .unwrap();

        assert_eq!(reply, "Sure.");
        let request = provider.only_request();
        let turns: Vec<(Role, String)> =
            request.messages.iter().map(|m| (m.role, m.text())).collect();
        assert_eq!(
            turns,
            vec![
                (Role::User, "Hi".to_string()),
                (Role::Assistant, "Hello!".to_string()),
                (Role::User, "Shorten it".to_string()),
            ]
        );
        assert!(request.system.unwrap().contains("<document>\nOnce upon a time\n</document>"));
    }

    #[tokio::test]
    async fn test_chat_without_document_has_no_document_block() {
        let provider = Scripted::replying("Hi.");
        provider.connector().send_chat_message("Hi", &[], Some("  ")).await.unwrap();
        assert!(!provider.only_request().system.unwrap().contains("<document>"));
    }

    #[tokio::test]
    async fn test_refusal_and_empty_reply_are_errors() {
        let refused = Scripted::with(Ok(("partial".to_string(), StopReason::Refusal)));
        let err = refused.connector().generate_archive_summary("x").await.unwrap_err();
        assert_eq!(err.code, "AI_REFUSED");

        let empty = Scripted::replying("  ");
        let err = empty.connector().generate_archive_summary("x").await.unwrap_err();
        assert_eq!(err.code, "AI_PARSE_ERROR");
    }

    #[tokio::test]
    async fn test_provider_errors_map_to_ipc_codes() {
        for (source, code) in [
            (api_error(401), "AI_AUTH_ERROR"),
            (api_error(403), "AI_AUTH_ERROR"),
            (api_error(400), "AI_API_ERROR"),
            (ProviderError::Config("bad".to_string()), "AI_CONFIG_ERROR"),
        ] {
            let provider = Scripted::with(Err(source));
            let err = provider.connector().generate_archive_summary("x").await.unwrap_err();
            assert_eq!(err.code, code);
        }
    }

    // ── Archive suggestion parsing ────────────────────────────────────────────

    #[test]
    fn test_parse_archive_suggestions_valid_json() {
        let json_str = r#"[
            {"category": "completed", "title": "Old Draft", "description": "No longer needed", "relevance_score": 0.85},
            {"category": "outdated", "title": "Legacy Notes", "description": "Superseded by new doc", "relevance_score": 0.72}
        ]"#;

        let suggestions = parse_archive_suggestions(json_str).unwrap();
        assert_eq!(suggestions.len(), 2);
        assert_eq!(suggestions[0].category, "completed");
        assert_eq!(suggestions[0].title, "Old Draft");
        assert_eq!(suggestions[0].description, "No longer needed");
        assert!((suggestions[0].relevance_score - 0.85).abs() < 0.001);
        // IDs should be valid UUIDs (non-empty)
        assert!(!suggestions[0].id.is_empty());
        assert!(!suggestions[0].archive_item_id.is_empty());
        assert_ne!(suggestions[0].id, suggestions[1].id);
    }

    #[test]
    fn test_parse_archive_suggestions_strips_markdown_fences() {
        let json_str = "```json\n[{\"category\":\"old\",\"title\":\"T\",\"description\":\"D\",\"relevance_score\":0.5}]\n```";
        let suggestions = parse_archive_suggestions(json_str).unwrap();
        assert_eq!(suggestions.len(), 1);
        assert_eq!(suggestions[0].category, "old");
    }

    #[test]
    fn test_parse_archive_suggestions_clamps_relevance_score() {
        let json_str = r#"[{"category":"c","title":"t","description":"d","relevance_score":1.5}]"#;
        let suggestions = parse_archive_suggestions(json_str).unwrap();
        assert!((suggestions[0].relevance_score - 1.0).abs() < 0.001);
    }

    #[test]
    fn test_parse_archive_suggestions_invalid_json_returns_error() {
        let result = parse_archive_suggestions("not valid json");
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert_eq!(err.code, "AI_PARSE_ERROR");
    }

    #[test]
    fn test_parse_archive_suggestions_empty_array() {
        let result = parse_archive_suggestions("[]").unwrap();
        assert!(result.is_empty());
    }
}
