#!/usr/bin/env node
// IA Barata de Verdade - cria os combos economico, rapido e melhores
// a partir dos modelos que VOCE tem conectados no OmniRoute, seguindo a Regra de Ouro:
// gratuitos que aguentam pedidos grandes na frente, lentos/instaveis no fim, pagos por ultimo.
//
// Uso:  node criar-combos.mjs            (mostra o plano e pergunta antes de criar)
//       node criar-combos.mjs --sim      (cria sem perguntar)
// Variaveis: OMNIROUTE_URL (padrao http://localhost:20128), OMNIROUTE_KEY (chave com permissao manage)
// Sem dependencias. Node.js 22+.

import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const OMNI = (process.env.OMNIROUTE_URL || "http://localhost:20128").replace(/\/+$/, "");
const rl = readline.createInterface({ input: stdin, output: stdout });
let KEY = process.env.OMNIROUTE_KEY || "";

async function api(path, opts = {}) {
  const r = await fetch(OMNI + path, {
    ...opts,
    headers: { "content-type": "application/json", ...(KEY ? { authorization: `Bearer ${KEY}` } : {}), ...(opts.headers || {}) },
    signal: AbortSignal.timeout(20000),
  });
  const t = await r.text();
  if (!r.ok) { const e = new Error(`HTTP ${r.status}: ${t.slice(0, 200)}`); e.status = r.status; throw e; }
  return t ? JSON.parse(t) : {};
}

// Preferencias do livro (capitulos 6 e 7). Ordem = prioridade dentro do grupo.
// paid: provedor pago (vai por ultimo). big: recusa pedidos grandes (vai perto do fim). slow: lento (fim).
const PREFS = [
  { re: /mistral|codestral/i,               tag: "Mistral",     fast: true },
  { re: /nvidia|nemotron|nim/i,             tag: "NVIDIA" },
  { re: /gemini/i,                          tag: "Gemini",      fast: true },
  { re: /ollama/i,                          tag: "Ollama",      slow: true },
  { re: /cloudflare|@cf\//i,                tag: "Cloudflare" },
  { re: /openrouter|:free/i,                tag: "OpenRouter",  slow: true },
  { re: /groq/i,                            tag: "Groq",        fast: true, big: true },
  { re: /z\.?ai|glm/i,                      tag: "Z.AI",        slow: true },
  { re: /deepseek/i,                        tag: "DeepSeek",    paid: true },
  { re: /anthropic|claude|haiku/i,          tag: "Anthropic",   paid: true },
];
const MIN_CTX = 100000; // o menor passo manda: deixe so modelos de 100 mil tokens ou mais

function classify(m) {
  const s = `${m.owned_by} ${m.id}`;
  const p = PREFS.find((x) => x.re.test(s));
  return { id: m.id, owner: m.owned_by, ctx: m.context_length || m.max_input_tokens || 0, tag: p?.tag || m.owned_by,
    paid: !!p?.paid, big: !!p?.big, slow: !!p?.slow, fast: !!p?.fast, rank: p ? PREFS.indexOf(p) : 99 };
}
const group = (c) => (c.paid ? 3 : c.big ? 2 : c.slow ? 1 : 0);
const order = (a, b) => group(a) - group(b) || a.rank - b.rank;

async function main() {
  console.log("\n=== IA Barata de Verdade: criar combos economico, rapido e melhores ===\n");
  try { await api("/api/health"); } catch { console.error(`OmniRoute nao responde em ${OMNI}. Abra o OmniRoute e tente de novo.`); process.exit(1); }
  if (!KEY) KEY = (await rl.question("Chave do OmniRoute com permissao manage (API Keys > Criar): ")).trim();

  const models = (await api("/v1/models")).data || [];
  const text = models.filter((m) => m.owned_by !== "combo" && (!m.output_modalities || m.output_modalities.includes("text")))
    .filter((m) => !/-web$|web-/i.test(m.owned_by)) // regra do livro: nada de provedor por cookie
    .map(classify).filter((c) => c.rank < 99);
  const ok = text.filter((c) => !c.ctx || c.ctx >= MIN_CTX);
  const small = text.filter((c) => c.ctx && c.ctx < MIN_CTX);

  // ate 2 modelos por provedor no economico, 1 por provedor nos outros
  const pick = (list, perTag) => { const n = {}; return list.filter((c) => (n[c.tag] = (n[c.tag] || 0) + 1) <= perTag); };
  const economico = pick(ok.slice().sort(order), 2).slice(0, 16);
  const rapido = pick(ok.filter((c) => c.fast && !c.paid).sort((a, b) => a.big - b.big || a.rank - b.rank), 2).slice(0, 8);
  const melhores = pick(ok.filter((c) => /pro|ultra|large|codestral|70b|120b|405b|reasoner|v4|flash/i.test(c.id)).sort(order), 1).slice(0, 8);

  const plan = { economico, rapido, melhores };
  for (const [name, list] of Object.entries(plan)) {
    console.log(`combo/${name}  (priority, ${list.length} passos)`);
    list.forEach((c, i) => console.log(`  ${String(i + 1).padStart(2)}. ${c.id}${c.paid ? "   [pago]" : ""}${c.big ? "   [recusa pedido grande]" : ""}`));
    if (!list.length) console.log("  (nenhum modelo adequado conectado)");
    console.log("");
  }
  if (small.length) console.log(`Fora (contexto < 100 mil tokens): ${small.map((c) => c.id).join(", ")}\n`);
  if (!economico.length) { console.log("Conecte pelo menos 3 provedores gratuitos (Mistral, NVIDIA, Gemini) e rode de novo."); process.exit(0); }

  if (!process.argv.includes("--sim")) {
    const a = (await rl.question("Criar estes combos? Combos com o mesmo nome NAO sao alterados. (s/n) ")).trim().toLowerCase();
    if (!a.startsWith("s")) { console.log("Nada foi alterado."); process.exit(0); }
  }
  const existing = ((await api("/api/combos")).combos || []).map((c) => String(c.name).toLowerCase());
  for (const [name, list] of Object.entries(plan)) {
    if (!list.length) continue;
    if (existing.includes(name)) { console.log(`- ${name}: ja existe, mantido como esta.`); continue; }
    await api("/api/combos", { method: "POST", body: JSON.stringify({ name, strategy: "priority", description: "IA Barata de Verdade - Regra de Ouro", models: list.map((c) => c.id) }) });
    console.log(`+ ${name}: criado.`);
  }
  console.log("\nTeste:  combo/economico  (veja o campo model da resposta para saber quem respondeu).");
  console.log("Revise os combos a cada 2 ou 3 semanas: modelos gratuitos aparecem e somem.");
}
main().catch((e) => { console.error("Erro:", e.message); process.exit(1); }).finally(() => rl.close());
