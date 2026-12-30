import fs from 'fs';
import path from 'path';
import { OMNIROUTE } from './constants';

// Thin client for the OmniRoute dashboard API (v3.8.53).
//
// Pricing endpoints, as observed on a real installation:
//   GET   /api/pricing                -> full price table
//   GET   /api/pricing/unpriced-usage -> models with recent usage but no price
//   PATCH /api/pricing                -> upsert-merge, body {provider: {model: {input, output}}}
//   POST / PUT                        -> 405
//   DELETE /api/pricing               -> 200 but WIPES every user price override. Never call it.
//
// Prices are USD per 1 million tokens. Requests authenticate with
// `Authorization: Bearer <gateway key>`.

export interface UnpricedModel {
  provider: string;
  model: string;
  requests: number;
  apiKeys: number;
  limitedApiKeys: number;
  lastSeenAt: string | null;
}

export interface UnpricedUsageReport {
  policy: string;
  sinceIso: string;
  models: UnpricedModel[];
  limitedApiKeysAffected: number;
}

export interface PricingEntry {
  input: number;
  output: number;
}

export type PricingPayload = Record<string, Record<string, PricingEntry>>;

export const ZERO_PRICE: PricingEntry = { input: 0, output: 0 };

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const asNumber = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

// The API returns {provider, model, requests, apiKeys, limitedApiKeys, lastSeenAt}.
// Older/other shapes are accepted defensively so the command degrades instead of crashing.
export const normalizeUnpricedModel = (raw: unknown): UnpricedModel | null => {
  if (typeof raw === 'string') {
    const [provider, ...rest] = raw.split('/');
    const model = rest.join('/');
    if (!provider || !model) {
      return null;
    }
    return {
      provider,
      model,
      requests: 0,
      apiKeys: 0,
      limitedApiKeys: 0,
      lastSeenAt: null,
    };
  }

  const record = asRecord(raw);
  if (!record) {
    return null;
  }

  const provider = asString(record.provider)?.trim();
  const model = asString(record.model)?.trim();
  if (!provider || !model) {
    return null;
  }

  return {
    provider,
    model,
    requests: asNumber(record.requests),
    apiKeys: asNumber(record.apiKeys),
    limitedApiKeys: asNumber(record.limitedApiKeys),
    lastSeenAt: asString(record.lastSeenAt) ?? null,
  };
};

export const normalizeUnpricedUsage = (raw: unknown): UnpricedUsageReport => {
  const record = asRecord(raw) ?? {};
  const rawModels = Array.isArray(record.models) ? record.models : [];
  const models = rawModels
    .map(normalizeUnpricedModel)
    .filter((model): model is UnpricedModel => model !== null);

  return {
    policy: asString(record.policy) ?? 'unknown',
    sinceIso: asString(record.sinceIso) ?? '',
    models,
    limitedApiKeysAffected: asNumber(record.limitedApiKeysAffected),
  };
};

// `--since <dias>` filters client-side: the endpoint always reports its own window.
export const filterModelsSince = (
  models: UnpricedModel[],
  days: number | undefined,
  now: number = Date.now()
): UnpricedModel[] => {
  if (days === undefined || !Number.isFinite(days) || days <= 0) {
    return models;
  }
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return models.filter((model) => {
    if (!model.lastSeenAt) {
      // No timestamp: keep it, it is safer to offer a zero price than to hide it.
      return true;
    }
    const timestamp = Date.parse(model.lastSeenAt);
    return Number.isNaN(timestamp) || timestamp >= cutoff;
  });
};

export const buildPricingPayload = (
  models: Array<Pick<UnpricedModel, 'provider' | 'model'>>,
  price: PricingEntry = ZERO_PRICE
): PricingPayload => {
  const payload: PricingPayload = {};
  for (const { provider, model } of models) {
    const providerKey = provider.trim();
    const modelKey = model.trim();
    if (!providerKey || !modelKey) {
      continue;
    }
    if (!payload[providerKey]) {
      payload[providerKey] = {};
    }
    payload[providerKey][modelKey] = { ...price };
  }
  return payload;
};

export const isFailClosedPolicy = (policy: string): boolean => policy === 'fail_closed';

export interface KeyResolutionOptions {
  keyFile?: string;
  omnirouteDir: string;
  env?: NodeJS.ProcessEnv;
}

export interface KeyResolution {
  key: string;
  source: string;
}

const readKeyFile = (filePath: string): string => {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo de chave não encontrado: ${filePath}`);
  }
  const key = fs.readFileSync(filePath, 'utf8').trim();
  if (!key) {
    throw new Error(`Arquivo de chave vazio: ${filePath}`);
  }
  return key;
};

// Resolution order documented in the issue: --key-file, first *.key in
// ~/.omniroute, then OMNIROUTE_API_KEY. The key value is never logged.
export const resolveGatewayKey = (options: KeyResolutionOptions): KeyResolution => {
  const env = options.env ?? process.env;

  if (options.keyFile) {
    return { key: readKeyFile(options.keyFile), source: options.keyFile };
  }

  if (fs.existsSync(options.omnirouteDir)) {
    const candidates = fs
      .readdirSync(options.omnirouteDir)
      .filter((name) => name.toLowerCase().endsWith('.key'))
      .sort();
    if (candidates.length > 0) {
      const filePath = path.join(options.omnirouteDir, candidates[0]);
      return { key: readKeyFile(filePath), source: filePath };
    }
  }

  const envKey = env.OMNIROUTE_API_KEY?.trim();
  if (envKey) {
    return { key: envKey, source: 'OMNIROUTE_API_KEY' };
  }

  throw new Error(
    `Nenhuma chave do OmniRoute encontrada. Crie uma em ${OMNIROUTE.LOCAL_URL} ` +
      `(Endpoint -> Chaves Registradas), salve em ${path.join(options.omnirouteDir, 'minha.key')} ` +
      'ou use --key-file <arquivo> / a variável OMNIROUTE_API_KEY.'
  );
};

const HTTP_HINTS: Record<number, string> = {
  401: 'chave ausente ou inválida',
  403: 'chave sem permissão para esta operação',
  404: 'endpoint não encontrado (versão do OmniRoute diferente?)',
  405: 'método não permitido por esta versão do OmniRoute',
};

const describeHttpError = (status: number, body: string): string => {
  const hint = HTTP_HINTS[status];
  const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 300);
  const suffix = hint ? ` - ${hint}` : '';
  return `OmniRoute respondeu HTTP ${status}${suffix}${snippet ? `: ${snippet}` : ''}`;
};

export interface OmnirouteApiClientOptions {
  key: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class OmnirouteApiClient {
  private readonly key: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: OmnirouteApiClientOptions) {
    this.key = options.key;
    this.baseUrl = (options.baseUrl ?? OMNIROUTE.LOCAL_URL).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15000;
  }

  private async request<T>(pathname: string, init: { method: 'GET' | 'PATCH'; body?: unknown }): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${pathname}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${this.key}`,
          Accept: 'application/json',
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      });

      const text = await response.text();
      if (!response.ok) {
        throw new Error(describeHttpError(response.status, text));
      }
      return (text ? JSON.parse(text) : {}) as T;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Tempo esgotado ao falar com ${this.baseUrl} (${this.timeoutMs} ms)`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async getUnpricedUsage(): Promise<UnpricedUsageReport> {
    const raw = await this.request<unknown>('/api/pricing/unpriced-usage', { method: 'GET' });
    return normalizeUnpricedUsage(raw);
  }

  async getPricing(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('/api/pricing', { method: 'GET' });
  }

  // PATCH only. Never DELETE: on OmniRoute 3.8.53 DELETE /api/pricing returns 200
  // and deletes every price override the user has configured.
  async patchPricing(payload: PricingPayload): Promise<unknown> {
    return this.request<unknown>('/api/pricing', { method: 'PATCH', body: payload });
  }

  async isHealthy(): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/health`, {
        method: 'GET',
        signal: AbortSignal.timeout ? AbortSignal.timeout(this.timeoutMs) : undefined,
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
