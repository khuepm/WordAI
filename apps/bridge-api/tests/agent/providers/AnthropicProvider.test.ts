import { describe, it, expect, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicProvider } from '../../../src/agent/providers/AnthropicProvider';
import { AgentError } from '../../../src/agent/errors/AgentError';
import type { AgentMessage, CompletionParams, ToolDefinition } from '../../../src/agent/types';

const usage = { input_tokens: 10, output_tokens: 5 };

function message(content: unknown[], stop_reason = 'end_turn') {
  return { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason, usage };
}

function providerWith(...responses: unknown[]) {
  const create = vi.fn();
  for (const response of responses) {
    if (response instanceof Error) create.mockRejectedValueOnce(response);
    else create.mockResolvedValueOnce(response);
  }
  const client = { messages: { create } } as unknown as Pick<Anthropic, 'messages'>;
  return { provider: new AnthropicProvider({ client }), create };
}

function params(messages: AgentMessage[], extra: Partial<CompletionParams> = {}): CompletionParams {
  return { messages, model: 'default', temperature: 0.7, max_tokens: 4096, ...extra };
}

const searchTool: ToolDefinition = {
  type: 'function',
  function: { name: 'search', description: 'Search the web.', parameters: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } },
};

describe('AnthropicProvider', () => {
  it('maps a request to the Messages API', async () => {
    const { provider, create } = providerWith(message([{ type: 'text', text: 'Xin chào' }]));

    const result = await provider.generateCompletion(
      params(
        [
          { role: 'system', content: 'Be brief.' },
          { role: 'user', content: 'Chào' },
        ],
        { tools: [searchTool], stop_sequences: ['END'] },
      ),
    );

    expect(result).toEqual({ content: 'Xin chào', tokens_used: 15, finish_reason: 'stop' });
    expect(create).toHaveBeenCalledWith({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Chào' }],
      stop_sequences: ['END'],
      tools: [{ name: 'search', description: 'Search the web.', input_schema: searchTool.function.parameters }],
    });
    expect(create.mock.calls[0][0]).not.toHaveProperty('temperature');
  });

  it('uses the configured model, or the requested one when it is a Claude model', async () => {
    const create = vi.fn().mockResolvedValue(message([{ type: 'text', text: 'ok' }]));
    const client = { messages: { create } } as unknown as Pick<Anthropic, 'messages'>;
    const provider = new AnthropicProvider({ client, model: 'claude-sonnet-5-5' });

    await provider.generateCompletion(params([{ role: 'user', content: 'a' }]));
    await provider.generateCompletion(params([{ role: 'user', content: 'a' }], { model: 'claude-haiku-5-5', max_tokens: 32000 }));

    expect(create.mock.calls[0][0].model).toBe('claude-sonnet-5-5');
    expect(create.mock.calls[1][0].model).toBe('claude-haiku-5-5');
    expect(create.mock.calls[1][0].max_tokens).toBe(32000);
  });

  it('returns tool calls and sends the whole assistant turn back with their results', async () => {
    const turn = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: 'Let me look.' },
      { type: 'tool_use', id: 'toolu_1', name: 'search', input: { q: 'a' } },
      { type: 'tool_use', id: 'toolu_2', name: 'search', input: { q: 'b' } },
    ];
    const { provider, create } = providerWith(message(turn, 'tool_use'), message([{ type: 'text', text: 'Done.' }]));
    const conversation: AgentMessage[] = [{ role: 'user', content: 'Find a and b' }];

    const first = await provider.generateCompletion(params(conversation, { tools: [searchTool] }));

    expect(first.finish_reason).toBe('tool_call');
    expect(first.content).toBe('Let me look.');
    expect(first.tool_calls).toEqual([
      { id: 'toolu_1', type: 'function', function: { name: 'search', arguments: '{"q":"a"}' } },
      { id: 'toolu_2', type: 'function', function: { name: 'search', arguments: '{"q":"b"}' } },
    ]);

    // What BaseAgent appends: the assistant text, then one `tool` message per call.
    conversation.push(
      { role: 'assistant', content: first.content },
      { role: 'tool', content: '{"results":[1]}', tool_call_id: 'toolu_1', name: 'search' },
      { role: 'tool', content: 'Error: TOOL_TIMEOUT - too slow', tool_call_id: 'toolu_2', name: 'search' },
    );
    await provider.generateCompletion(params(conversation, { tools: [searchTool] }));

    expect(create.mock.calls[1][0].messages).toEqual([
      { role: 'user', content: 'Find a and b' },
      { role: 'assistant', content: turn },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '{"results":[1]}' },
          { type: 'tool_result', tool_use_id: 'toolu_2', content: 'Error: TOOL_TIMEOUT - too slow', is_error: true },
        ],
      },
    ]);
  });

  it('keeps the result of a tool call it does not remember as plain text', async () => {
    const { provider, create } = providerWith(message([{ type: 'text', text: 'ok' }]));

    await provider.generateCompletion(
      params([
        { role: 'user', content: 'Go' },
        { role: 'tool', content: '42', tool_call_id: 'toolu_gone', name: 'search' },
      ]),
    );

    expect(create.mock.calls[0][0].messages).toEqual([
      { role: 'user', content: 'Go' },
      { role: 'user', content: 'Result of tool search: 42' },
    ]);
  });

  it('does not run tool calls of a turn cut off at max_tokens', async () => {
    const { provider } = providerWith(
      message([{ type: 'tool_use', id: 'toolu_1', name: 'search', input: {} }], 'max_tokens'),
    );
    const result = await provider.generateCompletion(params([{ role: 'user', content: 'Go' }]));
    expect(result.finish_reason).toBe('max_tokens');
    expect(result.tool_calls).toBeUndefined();
  });

  it('turns a refusal and SDK errors into AgentErrors', async () => {
    const headers = new Headers();
    const cases: [unknown, string][] = [
      [message([], 'refusal'), 'PROVIDER_ERROR'],
      [new Anthropic.RateLimitError(429, undefined, 'slow down', headers), 'RATE_LIMITED'],
      [new Anthropic.BadRequestError(400, undefined, 'bad', headers), 'INVALID_REQUEST'],
      [new Anthropic.AuthenticationError(401, undefined, 'no key', headers), 'PROVIDER_ERROR'],
      [new Anthropic.InternalServerError(529, undefined, 'overloaded', headers), 'PROVIDER_UNAVAILABLE'],
      [new Anthropic.APIConnectionError({ message: 'offline' }), 'PROVIDER_UNAVAILABLE'],
    ];
    for (const [response, code] of cases) {
      const { provider } = providerWith(response);
      const error = await provider.generateCompletion(params([{ role: 'user', content: 'Go' }])).catch((e) => e);
      expect(error).toBeInstanceOf(AgentError);
      expect((error as AgentError).error_code).toBe(code);
    }
  });

  it('rejects an empty conversation without calling the API', async () => {
    const { provider, create } = providerWith();
    await expect(provider.generateCompletion(params([]))).rejects.toMatchObject({ error_code: 'INVALID_REQUEST' });
    expect(create).not.toHaveBeenCalled();
  });

  it('streams text deltas', async () => {
    const events = [
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Xin ' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'chào' } },
      { type: 'message_stop' },
    ];
    const stream = vi.fn().mockReturnValue((async function* () { yield* events; })());
    const client = { messages: { stream } } as unknown as Pick<Anthropic, 'messages'>;
    const provider = new AnthropicProvider({ client });

    const chunks: string[] = [];
    for await (const chunk of provider.generateStream(params([{ role: 'user', content: 'Chào' }]))) chunks.push(chunk);

    expect(chunks).toEqual(['Xin ', 'chào']);
  });
});

describe('anthropic as a configured provider', () => {
  it('is accepted for both tiers', async () => {
    const { validateConfig } = await import('../../../src/agent/config');
    expect(validateConfig({ turboProvider: 'anthropic', proProvider: 'anthropic' })).toEqual({ valid: true, errors: [] });
    expect(validateConfig({ turboProvider: 'claude' as never }).errors[0]).toContain('mock, openai, anthropic');
  });
});
