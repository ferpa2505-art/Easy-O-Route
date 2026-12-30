import axios from 'axios';
import { OMNIROUTE } from './constants';
import { ComboLike, maskEmails } from './omniroute';

export interface TestReply {
  status: number;
  message?: string;
}

export interface ComboResult {
  combo: string;
  ok: boolean;
  detail: string;
}

export type SendTest = (model: string) => Promise<TestReply>;

/** Manda uma mensagem curta de verdade ao combo (consome alguns tokens). */
export function sendTestMessage(apiKey: string | null): SendTest {
  return async model => {
    const response = await axios.post(
      `${OMNIROUTE.API_BASE}/chat/completions`,
      { model, messages: [{ role: 'user', content: 'Reply with exactly: pong' }], max_tokens: 64, stream: false },
      {
        timeout: 120000,
        validateStatus: () => true,
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      }
    );
    return { status: response.status, message: response.data?.error?.message };
  };
}

/** Testa um combo por vez, para não disparar limites de taxa dos provedores gratuitos. */
export async function testCombos(combos: ComboLike[], send: SendTest): Promise<ComboResult[]> {
  const results: ComboResult[] = [];
  for (const { name, id } of combos) {
    const combo = name || id;
    if (!combo) continue;
    try {
      const { status, message } = await send(combo);
      const ok = status === 200;
      const reason = message ? `: ${maskEmails(message).slice(0, 160)}` : '';
      results.push({ combo, ok, detail: ok ? 'respondeu' : `HTTP ${status}${reason}` });
    } catch (error: unknown) {
      results.push({ combo, ok: false, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

/** Em "pipeline" todos os passos rodam em sequência: um passo com erro derruba o combo. */
export function findPipelineCombos(combos: ComboLike[]): string[] {
  return combos.filter(c => c.strategy === 'pipeline').map(c => c.name || c.id || '(sem nome)');
}
