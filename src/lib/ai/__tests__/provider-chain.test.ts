// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveAiEndpoints } from '../provider';

const ENV_KEYS = ['SWISSCOM_QWEN_API_KEY', 'KICONNECT_API_KEY', 'OPENROUTER_API_KEY', 'KICONNECT_MODEL', 'SWISSCOM_FALLBACK_MODEL'] as const;
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
});

describe('resolveAiEndpoints', () => {
  it('orders Swisscom Qwen, KI-Connect, Swisscom GLM and switches thinking off only for Qwen', () => {
    process.env.SWISSCOM_QWEN_API_KEY = 'sw-key';
    process.env.KICONNECT_API_KEY = 'ki-key';
    const eps = resolveAiEndpoints({}, 'text');
    expect(eps.map((e) => [e.label, e.model])).toEqual([
      ['Swisscom', 'qwen3.5-397b-a17b'],
      ['KI-Connect NRW', 'inferenz-mistral-small-4-119b'],
      ['Swisscom', 'glm-5.3-flash'],
    ]);
    expect(eps[0].extraBody).toEqual({ chat_template_kwargs: { enable_thinking: false } });
    expect(eps[1].extraBody).toBeUndefined();
  });
});


describe('aiChat provider chain', () => {
  it('falls through Swisscom Qwen -> KI-Connect -> GLM and uses each provider model', async () => {
    const { aiChat } = await import('../client');
    process.env.SWISSCOM_QWEN_API_KEY = 'sw-key';
    process.env.KICONNECT_API_KEY = 'ki-key';
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(String((init as RequestInit).body));
      seen.push(`${String(url).split('/')[2]}:${body.model}:${body.chat_template_kwargs ? 'nothink' : '-'}`);
      if (seen.length < 3) return new Response('{}', { status: 400 });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
    });
    const res = await aiChat(
      { baseUrl: 'https://x/v1', apiKey: 'k' },
      { model: 'ignored', messages: [{ role: 'user', content: 'hi' }], retryDelayMs: 0 },
    );
    expect(res.ok).toBe(true);
    expect(seen).toEqual([
      'code.myai.swisscom.ch:qwen3.5-397b-a17b:nothink',
      'chat.kiconnect.nrw:inferenz-mistral-small-4-119b:-',
      'code.myai.swisscom.ch:glm-5.3-flash:-',
    ]);
  });
});
