import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ProviderError, RequestStuckError } from '../src/core/errors.js';
import { DeepSeekProvider } from '../src/providers/deepseek/index.js';
import { ProviderHealthTracker } from '../src/providers/health-tracker.js';
import { ResilientProvider } from '../src/providers/resilient-provider.js';
import type { ChatCompletionRequest } from '../src/providers/types.js';

// 16 Dec 2026: VS Code's fetch hung and ignored its abort signal, so the 60s
// timeout and the Stop button both did nothing and Ava never said a word.

const mockFetch = vi.fn();
const request = { model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] } as unknown as ChatCompletionRequest;
const provider = () => new DeepSeekProvider({ apiKey: 'sk-test' });

/** A fetch that never answers, never fails, and never looks at its signal. */
const deaf = () => new Promise<Response>(() => {});
/** A slow server: no answer, but the request does stop when told to. */
const obedient = (_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
  init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
});

async function drain(p: DeepSeekProvider, signal?: AbortSignal) {
  for await (const _ of p.createStreamingCompletion(request, signal)) { /* read to the end */ }
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', mockFetch); mockFetch.mockReset(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a request that will not stop', () => {
  it('Stop ends the turn at once, even when fetch ignores the signal', async () => {
    mockFetch.mockImplementation(deaf);
    const stop = new AbortController();
    const turn = drain(provider(), stop.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    const err = await turn; // no timers advanced: it must not need any
    expect(err).toBeInstanceOf(DOMException);
    expect(err.name).toBe('AbortError');
  });

  it('says so after one timeout instead of retrying', async () => {
    mockFetch.mockImplementation(deaf);
    const turn = drain(provider()).catch((e) => e);
    await vi.advanceTimersByTimeAsync(61_500);
    const err = await turn;
    expect(err).toBeInstanceOf(RequestStuckError);
    expect(err.humanMessage).toMatch(/couldn't get through to DeepSeek/);
    expect(err.message).toBe(err.humanMessage);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('does not walk the other providers into the same wall', async () => {
    mockFetch.mockImplementation(deaf);
    const p = provider();
    const chain = new ResilientProvider({
      primary: { provider: p, model: p.listModels()[0] },
      fallbacks: [{ provider: p, model: p.listModels()[0] }],
      healthTracker: new ProviderHealthTracker(),
    });
    const turn = chain.createCompletion(request).catch((e) => e);
    await vi.advanceTimersByTimeAsync(61_500);
    expect(await turn).toBeInstanceOf(RequestStuckError);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('a slow server that does stop is still retried as before', async () => {
    mockFetch.mockImplementation(obedient);
    const turn = drain(provider()).catch((e) => e);
    await vi.advanceTimersByTimeAsync(4 * 60_000 + 7_000 + 100);
    const err = await turn;
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).not.toBeInstanceOf(RequestStuckError);
    expect(err.message).toMatch(/timed out after 60s/);
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });
});

describe('Stop during the quiet parts', () => {
  it('between retries', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));
    const stop = new AbortController();
    const turn = drain(provider(), stop.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    stop.abort();
    expect((await turn).name).toBe('AbortError');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('while the model is still reading the prompt, and lets the connection go', async () => {
    const cancelled = vi.fn();
    mockFetch.mockResolvedValue(new Response(new ReadableStream({ cancel: cancelled }), { status: 200 }));
    const stop = new AbortController();
    const turn = drain(provider(), stop.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    expect((await turn).name).toBe('AbortError');
    expect(cancelled).toHaveBeenCalled();
  });

  it('while a whole reply is being read', async () => {
    mockFetch.mockResolvedValue(new Response(new ReadableStream({}), { status: 200 }));
    const stop = new AbortController();
    const turn = provider().createCompletion(request, stop.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    expect((await turn).name).toBe('AbortError');
  });
});
