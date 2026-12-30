import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  OmnirouteApiClient,
  buildPricingPayload,
  filterModelsSince,
  normalizeUnpricedUsage,
  resolveGatewayKey,
} from './omnirouteApi';

const FAKE_KEY = 'sk-teste-ficticio-000';

interface RecordedCall {
  url: string;
  method: string;
}

const makeFetch = (
  calls: RecordedCall[],
  response: unknown,
  status = 200
): typeof fetch =>
  (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET' });
    return new Response(JSON.stringify(response), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

const makeTempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'eor-api-'));

describe('normalizeUnpricedUsage', () => {
  it('reads the real payload shape from OmniRoute 3.8.53', () => {
    const report = normalizeUnpricedUsage({
      policy: 'fail_closed',
      sinceIso: '2026-01-01T00:00:00.000Z',
      limitedApiKeysAffected: 2,
      models: [
        {
          provider: 'deepseek',
          model: 'deepseek-chat',
          requests: 7,
          apiKeys: 1,
          limitedApiKeys: 1,
          lastSeenAt: '2026-01-02T10:00:00.000Z',
        },
      ],
    });

    expect(report.policy).toBe('fail_closed');
    expect(report.limitedApiKeysAffected).toBe(2);
    expect(report.models).toHaveLength(1);
    expect(report.models[0]).toEqual({
      provider: 'deepseek',
      model: 'deepseek-chat',
      requests: 7,
      apiKeys: 1,
      limitedApiKeys: 1,
      lastSeenAt: '2026-01-02T10:00:00.000Z',
    });
  });

  it('tolerates an empty or malformed payload', () => {
    expect(normalizeUnpricedUsage({ policy: 'count_as_zero', models: [] }).models).toEqual([]);
    expect(normalizeUnpricedUsage(null).policy).toBe('unknown');
    expect(normalizeUnpricedUsage({ models: [{ provider: 'x' }] }).models).toEqual([]);
  });
});

describe('filterModelsSince', () => {
  const now = Date.parse('2026-02-10T00:00:00.000Z');
  const models = [
    {
      provider: 'a',
      model: 'recente',
      requests: 1,
      apiKeys: 1,
      limitedApiKeys: 0,
      lastSeenAt: '2026-02-09T00:00:00.000Z',
    },
    {
      provider: 'a',
      model: 'antigo',
      requests: 1,
      apiKeys: 1,
      limitedApiKeys: 0,
      lastSeenAt: '2025-12-01T00:00:00.000Z',
    },
    {
      provider: 'a',
      model: 'sem-data',
      requests: 1,
      apiKeys: 1,
      limitedApiKeys: 0,
      lastSeenAt: null,
    },
  ];

  it('keeps everything when --since is absent', () => {
    expect(filterModelsSince(models, undefined, now)).toHaveLength(3);
  });

  it('filters by lastSeenAt and keeps models without a timestamp', () => {
    const result = filterModelsSince(models, 7, now);
    expect(result.map((model) => model.model)).toEqual(['recente', 'sem-data']);
  });
});

describe('buildPricingPayload', () => {
  it('groups models by provider with zero prices', () => {
    const payload = buildPricingPayload([
      { provider: 'deepseek', model: 'deepseek-chat' },
      { provider: 'deepseek', model: 'deepseek-coder' },
      { provider: 'groq', model: 'llama-3.1-70b' },
    ]);

    expect(payload).toEqual({
      deepseek: {
        'deepseek-chat': { input: 0, output: 0 },
        'deepseek-coder': { input: 0, output: 0 },
      },
      groq: {
        'llama-3.1-70b': { input: 0, output: 0 },
      },
    });
  });

  it('accepts a custom price and skips empty names', () => {
    const payload = buildPricingPayload(
      [
        { provider: 'groq', model: 'llama-3.1-70b' },
        { provider: '', model: 'x' },
        { provider: 'groq', model: '  ' },
      ],
      { input: 0.5, output: 1 }
    );

    expect(payload).toEqual({ groq: { 'llama-3.1-70b': { input: 0.5, output: 1 } } });
  });
});

describe('OmnirouteApiClient', () => {
  it('uses GET and PATCH only (never DELETE /api/pricing)', async () => {
    const calls: RecordedCall[] = [];
    const client = new OmnirouteApiClient({
      key: FAKE_KEY,
      fetchImpl: makeFetch(calls, {
        policy: 'count_as_zero',
        sinceIso: '',
        models: [],
        limitedApiKeysAffected: 0,
      }),
    });

    await client.getUnpricedUsage();
    await client.getPricing();
    await client.patchPricing(buildPricingPayload([{ provider: 'groq', model: 'm' }]));

    expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'PATCH']);
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    expect(calls.map((call) => call.method)).not.toContain('POST');
    expect(calls.map((call) => call.method)).not.toContain('PUT');
  });

  it('sends the bearer token and the PATCH payload', async () => {
    const seen: Array<{ headers: Record<string, string> | undefined; body: string | undefined }> =
      [];
    const fetchImpl = (async (
      _input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1]
    ) => {
      seen.push({
        headers: init?.headers as Record<string, string> | undefined,
        body: init?.body as string | undefined,
      });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const client = new OmnirouteApiClient({ key: FAKE_KEY, fetchImpl });
    await client.patchPricing({ groq: { m: { input: 0, output: 0 } } });

    expect(JSON.parse(seen[0].body ?? '{}')).toEqual({ groq: { m: { input: 0, output: 0 } } });
    expect((seen[0].headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_KEY}`);
  });

  it('explains HTTP errors without leaking the key', async () => {
    const client = new OmnirouteApiClient({
      key: FAKE_KEY,
      fetchImpl: makeFetch([], { error: 'unauthorized' }, 401),
    });

    await expect(client.getUnpricedUsage()).rejects.toThrow(/HTTP 401/);
    await expect(client.getUnpricedUsage()).rejects.not.toThrow(new RegExp(FAKE_KEY));
  });

  it('returns false when the health endpoint is unreachable', async () => {
    const fetchImpl = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const client = new OmnirouteApiClient({ key: FAKE_KEY, fetchImpl });
    await expect(client.isHealthy()).resolves.toBe(false);
  });
});

describe('resolveGatewayKey', () => {
  it('reads --key-file when provided', () => {
    const dir = makeTempDir();
    const keyFile = path.join(dir, 'minha.key');
    fs.writeFileSync(keyFile, `${FAKE_KEY}\n`, 'utf8');

    const resolved = resolveGatewayKey({ keyFile, omnirouteDir: dir, env: {} });
    expect(resolved.key).toBe(FAKE_KEY);
    expect(resolved.source).toBe(keyFile);
  });

  it('falls back to OMNIROUTE_API_KEY', () => {
    const dir = makeTempDir();
    const resolved = resolveGatewayKey({
      omnirouteDir: dir,
      env: { OMNIROUTE_API_KEY: FAKE_KEY },
    });

    expect(resolved.key).toBe(FAKE_KEY);
    expect(resolved.source).toBe('OMNIROUTE_API_KEY');
  });

  it('throws a clear error when no key exists and never prints a key', () => {
    const dir = makeTempDir();

    expect(() => resolveGatewayKey({ omnirouteDir: dir, env: {} })).toThrow(
      /Nenhuma chave do OmniRoute encontrada/
    );
  });
});
