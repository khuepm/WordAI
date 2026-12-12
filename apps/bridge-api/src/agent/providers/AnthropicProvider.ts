/**
 * AI Agent Framework — Anthropic (Claude) LLM Provider
 *
 * Talks to the Claude Messages API through the official SDK and adapts it to the
 * framework's OpenAI-style message format.
 *
 * The framework keeps a conversation as plain `AgentMessage`s, which cannot hold what Claude
 * needs back on the next request: the `tool_use` blocks of an assistant turn and the
 * reasoning blocks that precede them. This provider therefore remembers the full content of
 * every assistant turn that asked for tools, keyed by tool-call id, and puts it back when it
 * sees the matching `tool` messages.
 *
 * @module agent/providers/AnthropicProvider
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  AgentMessage,
  CompletionParams,
  CompletionResult,
  ModelCapabilities,
  ToolCall,
} from '../types';
import { AgentError } from '../errors/AgentError';
import type { LLMProvider } from './LLMProvider';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/**
 * Claude reasons before it answers and that reasoning counts against `max_tokens`, so a cap
 * sized for the answer alone cuts turns off. Requests never go below this.
 */
const MIN_MAX_TOKENS = 16000;

/** Assistant turns remembered for replay. The oldest are dropped first. */
const MAX_REMEMBERED_TURNS = 500;

export interface AnthropicProviderConfig {
  /** Defaults to the SDK's own lookup (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`). */
  apiKey?: string;
  baseUrl?: string;
  /** Model for every request. Agents ask for the placeholder model `default`. */
  model?: string;
  /** For tests: a client to use instead of constructing one. */
  client?: Pick<Anthropic, 'messages'>;
}

export class AnthropicProvider implements LLMProvider {
  readonly providerId = 'anthropic';
  private readonly client: Pick<Anthropic, 'messages'>;
  private readonly model: string;
  /** tool-call id → content of the assistant turn that made the call. */
  private readonly turns = new Map<string, Anthropic.ContentBlock[]>();

  constructor(config: AnthropicProviderConfig = {}) {
    this.model = config.model || DEFAULT_ANTHROPIC_MODEL;
    this.client =
      config.client ?? new Anthropic({ apiKey: config.apiKey, baseURL: config.baseUrl });
  }

  async generateCompletion(params: CompletionParams): Promise<CompletionResult> {
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create(this.request(params));
    } catch (error) {
      throw toAgentError(error);
    }

    if (response.stop_reason === 'refusal') {
      throw new AgentError('PROVIDER_ERROR', 'The model declined this request');
    }

    const toolCalls: ToolCall[] = response.content
      .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
      .map((block) => ({
        id: block.id,
        type: 'function' as const,
        function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
      }));
    // A turn cut off at max_tokens can end inside a tool call; such calls are not run.
    const runTools = response.stop_reason === 'tool_use' && toolCalls.length > 0;
    if (runTools) {
      this.remember(toolCalls, response.content);
    }

    return {
      content: textOf(response.content),
      tokens_used: response.usage.input_tokens + response.usage.output_tokens,
      finish_reason: runTools
        ? 'tool_call'
        : response.stop_reason === 'max_tokens'
          ? 'max_tokens'
          : 'stop',
      ...(runTools ? { tool_calls: toolCalls } : {}),
    };
  }

  async *generateStream(params: CompletionParams): AsyncIterable<string> {
    try {
      const stream = this.client.messages.stream(this.request(params));
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield event.delta.text;
        }
      }
    } catch (error) {
      throw toAgentError(error);
    }
  }

  getModelCapabilities(): ModelCapabilities {
    return {
      max_context_length: 1_000_000,
      supports_function_calling: true,
      supports_streaming: true,
      supported_output_formats: ['text', 'json', 'markdown'],
    };
  }

  // -------------------------------------------------------------------------
  // Request building
  // -------------------------------------------------------------------------

  private request(params: CompletionParams): Anthropic.MessageCreateParamsNonStreaming {
    if (!params.messages || params.messages.length === 0) {
      throw new AgentError('INVALID_REQUEST', 'messages must contain at least 1 message');
    }
    const system = params.messages
      .filter((message) => message.role === 'system' && message.content)
      .map((message) => message.content)
      .join('\n\n');

    // `temperature` is not forwarded: current Claude models do not accept sampling parameters.
    return {
      model: params.model.startsWith('claude-') ? params.model : this.model,
      max_tokens: Math.max(params.max_tokens, MIN_MAX_TOKENS),
      ...(system ? { system } : {}),
      messages: this.toMessages(params.messages),
      ...(params.stop_sequences?.length ? { stop_sequences: params.stop_sequences } : {}),
      ...(params.tools?.length
        ? {
            tools: params.tools.map((tool) => ({
              name: tool.function.name,
              description: tool.function.description,
              input_schema: tool.function.parameters as Anthropic.Tool.InputSchema,
            })),
          }
        : {}),
    };
  }

  private toMessages(messages: AgentMessage[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = [];
    /** The remembered turn the tool results being collected belong to. */
    let openTurn: Anthropic.ContentBlock[] | undefined;

    for (const message of messages) {
      if (message.role === 'system') continue;

      if (message.role !== 'tool') {
        openTurn = undefined;
        if (message.content) out.push({ role: message.role, content: message.content });
        continue;
      }

      const turn = message.tool_call_id ? this.turns.get(message.tool_call_id) : undefined;
      if (!turn || !message.tool_call_id) {
        // The call is unknown (for example after a restart): keep its outcome as plain text.
        openTurn = undefined;
        out.push({
          role: 'user',
          content: `Result of tool ${message.name ?? 'call'}: ${message.content}`,
        });
        continue;
      }

      if (turn !== openTurn) {
        // The framework stored this turn as its text only; send the full turn instead.
        const last = out[out.length - 1];
        if (last?.role === 'assistant' && last.content === textOf(turn)) out.pop();
        out.push({ role: 'assistant', content: turn });
        out.push({ role: 'user', content: [] });
        openTurn = turn;
      }
      // Every result of one turn goes in a single user message.
      (out[out.length - 1].content as Anthropic.ContentBlockParam[]).push({
        type: 'tool_result',
        tool_use_id: message.tool_call_id,
        content: message.content,
        ...(message.content.startsWith('Error:') ? { is_error: true } : {}),
      });
    }
    return out;
  }

  private remember(toolCalls: ToolCall[], content: Anthropic.ContentBlock[]): void {
    for (const call of toolCalls) {
      this.turns.set(call.id, content);
    }
    while (this.turns.size > MAX_REMEMBERED_TURNS) {
      const oldest = this.turns.keys().next().value;
      if (oldest === undefined) break;
      this.turns.delete(oldest);
    }
  }
}

function textOf(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

/** Map an SDK error to the framework's taxonomy, most specific class first. */
function toAgentError(error: unknown): AgentError {
  if (error instanceof AgentError) return error;
  if (error instanceof Anthropic.RateLimitError) {
    return new AgentError('RATE_LIMITED', error.message);
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new AgentError('INVALID_REQUEST', error.message);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AgentError('PROVIDER_UNAVAILABLE', error.message);
  }
  if (error instanceof Anthropic.APIError) {
    if (error.status === 413) return new AgentError('CONTEXT_TOO_LONG', error.message);
    if (typeof error.status === 'number' && error.status >= 500) {
      return new AgentError('PROVIDER_UNAVAILABLE', error.message);
    }
    return new AgentError('PROVIDER_ERROR', error.message);
  }
  return new AgentError('PROVIDER_ERROR', error instanceof Error ? error.message : String(error));
}
