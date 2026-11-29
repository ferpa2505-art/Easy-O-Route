#!/usr/bin/env node
// IA Barata de Verdade - testa cada passo dos seus combos e mostra quem esta morto, lento ou com erro.
// Uso:  node testar-passos.mjs            (todos os combos)
//       node testar-passos.mjs economico  (so um combo)
// Variaveis: OMNIROUTE_URL (padrao http://localhost:20128), OMNIROUTE_KEY (chave com permissao manage)
// Cada teste e uma pergunta minima ("Responda apenas: ok"). Provedores pagos cobram centavos por ela.

import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const OMNI = (process.env.OMNIROUTE_URL || "http://localhost:20128").replace(/\/+$/, "");
let KEY = process.env.OMNIROUTE_KEY || "";
const SLOW_MS = 20000;

async function api(path, opts = {}) {
  const r = await fetch(OMNI + path, { ...opts,
    headers: { "content-type": "application/json", ...(KEY ? { authorization: `Bearer ${KEY}` } : {}) },
    signal: AbortSignal.timeout(opts.timeout || 20000) });
  const t = await r.text();
  return { status: r.status, body: t };
}

const MEANING = {
  401: "chave errada ou vencida no provedor: confira a chave",
  402: "sem credito/saldo: recarregue ou tire do combo",
  403: "sem permissao ou cota gratis acabou: confira no site do provedor",
  404: "modelo nao existe mais: TIRE do combo",
  410: "modelo retirado pelo provedor: TIRE do combo",
  413: "pedido grande demais para ele: mande para o FIM da fila",
  429: "limite do minuto/dia: normal, o combo passa para o proximo",
  500: "erro no provedor: tente de novo mais tarde",
  503: "provedor sobrecarregado: se repetir, mande para o fim",
  529: "provedor sobrecarregado: se repetir, mande para o fim",
};

async function testModel(model) {
  const t0 = Date.now();
  try {
    const r = await api("/v1/chat/completions", { method: "POST", timeout: 60000,
      body: JSON.stringify({ model, max_tokens: 300, messages: [{ role: "user", content: "Responda apenas: ok" }] }) });
    return { model, status: r.status, ms: Date.now() - t0 };
  } catch { return { model, status: "timeout", ms: Date.now() - t0 }; }
}

async function main() {
  console.log("\n=== IA Barata de Verdade: teste de passos dos combos ===\n");
  if (!KEY) {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    KEY = (await rl.question("Chave do OmniRoute com permissao manage: ")).trim(); rl.close();
  }
  const c = await api("/api/combos");
  if (c.status !== 200) { console.error(`Nao consegui ler os combos (HTTP ${c.status}). Confira a chave e se o OmniRoute esta aberto.`); process.exit(1); }
  const only = process.argv[2];
  const combos = (JSON.parse(c.body).combos || []).filter((x) => !only || x.name === only);
  if (!combos.length) { console.log("Nenhum combo encontrado."); return; }
  const report = [];
  for (const combo of combos) {
    console.log(`combo/${combo.name}  [${combo.strategy}]`);
    const steps = (combo.models || []).map((m) => (typeof m === "string" ? m : m.model)).filter(Boolean);
    const res = await Promise.all(steps.map(testModel)); // em paralelo, para nao demorar
    res.forEach((r, i) => {
      const ok = r.status === 200;
      const tag = !ok ? (r.status === 404 || r.status === 410 ? "MORTO" : "ERRO ") : r.ms > SLOW_MS ? "LENTO" : "ok   ";
      const why = ok ? (r.ms > SLOW_MS ? "mande para o fim da fila" : "") : (MEANING[r.status] || (r.status === "timeout" ? "nao respondeu em 60 s: mande para o fim" : ""));
      console.log(`  ${String(i + 1).padStart(2)}. ${tag}  ${String(r.status).padEnd(7)} ${(r.ms / 1000).toFixed(1).padStart(5)}s  ${r.model}${why ? "  -> " + why : ""}`);
      report.push({ combo: combo.name, passo: i + 1, ...r, situacao: tag.trim(), acao: why });
    });
    console.log("");
  }
  const dead = report.filter((r) => r.situacao === "MORTO").length, slow = report.filter((r) => r.situacao === "LENTO").length, err = report.filter((r) => r.situacao === "ERRO").length;
  console.log(`Resumo: ${report.length} passos, ${dead} mortos, ${err} com erro, ${slow} lentos.`);
  console.log("Um teste de "ok" nao prova tudo: refaca em outro horario antes de tirar um modelo por erro 429/503.");
  const fs = await import("node:fs");
  const file = `teste-passos-${new Date().toISOString().slice(0, 10)}.csv`;
  fs.writeFileSync(file, "combo;passo;modelo;status;segundos;situacao;acao\n" + report.map((r) => [r.combo, r.passo, r.model, r.status, (r.ms / 1000).toFixed(1), r.situacao, r.acao].join(";")).join("\n"));
  console.log(`Relatorio salvo em ${file} (abre no Excel).`);
}
main().catch((e) => { console.error("Erro:", e.message); process.exit(1); });
