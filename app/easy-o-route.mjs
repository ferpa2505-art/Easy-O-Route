#!/usr/bin/env node
// Easy-o-Route — ponte local entre o painel (dashboard.html) e o OmniRoute.
// Sem dependências: só Node.js 22+.
//
// O que faz:
//   1. Verifica se o OmniRoute está rodando (porta 20128). Se não estiver, tenta iniciá-lo.
//   2. Serve o painel em http://localhost:8080 (mesma origem => sem bloqueio de CORS/HTTPS).
//   3. Expõe /api/status juntando métricas, provedores e chamadas recentes do OmniRoute,
//      no formato que o painel entende. A chave do OmniRoute fica só no seu computador.
//
// Variáveis opcionais: PORT, OMNIROUTE_URL, OMNIROUTE_KEY, NO_OPEN=1, NO_AUTOSTART=1

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = path.join(DIR, "config.json");
const VERSION = "1.0.0";
const PORT = Number(process.env.PORT || 8080);
const HOST = "127.0.0.1";

// Idioma das mensagens do terminal: EOR_LANG=pt|en, ou o idioma do sistema.
const LANG_CLI = (process.env.EOR_LANG || Intl.DateTimeFormat().resolvedOptions().locale || "pt").toLowerCase().startsWith("pt") ? "pt" : "en";
const CLI_EN = [
  [/Node\.js (\S+) é antigo\. Instale o Node\.js 24 LTS em (\S+) e rode de novo\./, "Node.js $1 is too old. Install Node.js 24 LTS from $2 and run again."],
  [/OmniRoute já está rodando em/, "OmniRoute is already running at"], [/OmniRoute não está rodando\. Iniciando \(pode levar ~30 s na primeira vez\)…/, "OmniRoute is not running. Starting it (may take ~30 s the first time)…"],
  [/OmniRoute iniciado em/, "OmniRoute started at"], [/Não consegui iniciar o OmniRoute\. Abra outro terminal e rode:/, "Could not start OmniRoute. Open another terminal and run:"],
  [/O OmniRoute pede uma chave para o painel ler os dados\./, "OmniRoute needs a key so the dashboard can read its data."], [/Abra (\S+) e faça login\./, "Open $1 and log in."],
  [/Vá em "API Keys" e crie uma chave chamada easy-o-route com permissão "manage"\./, 'Go to "API Keys" and create a key named easy-o-route with the "manage" scope.'],
  [/Copie a chave \(começa com sk-\) e cole aqui\./, "Copy the key (starts with sk-) and paste it here."], [/^Chave do OmniRoute: /, "OmniRoute key: "],
  [/Chave recusada \(precisa do escopo 'manage'\)\. Tente de novo\./, "Key rejected (needs the 'manage' scope). Try again."], [/Chave salva em config\.json \(só neste computador\)\./, "Key saved in config.json (this computer only)."],
  [/Falta o arquivo dashboard\.html nesta pasta:/, "dashboard.html is missing in this folder:"],
  [/Sem chave salva: rode o INICIAR-Windows\.bat uma vez antes de usar o início automático\./, "No saved key: run INICIAR-Windows.bat once before using auto start."],
  [/aguardando o OmniRoute abrir em (\S+) \(sem limite de tempo\)/, "waiting for OmniRoute at $1 (no time limit)"], [/OmniRoute detectado/, "OmniRoute detected"],
  [/O painel já está rodando em outra janela: (\S+)\n  Abrindo no navegador\. Esta janela pode ser fechada\./, "The dashboard is already running in another window: $1\n  Opening it in the browser. You can close this window."],
  [/Erro ao abrir o servidor:/, "Error starting the server:"], [/porta (\d+) ocupada por outro programa, tentando (\d+)/, "port $1 is used by another program, trying $2"],
  [/Nenhuma porta livre entre (\d+) e (\d+)\./, "No free port between $1 and $2."],
  [/Painel no ar: (\S+)\n  \(deixe esta janela aberta; Ctrl\+C para parar\)/, "Dashboard is up: $1\n  (keep this window open; Ctrl+C to stop)"],
  [/MEGABRAIN: criar combo 'fusion' no OmniRoute/, "MEGABRAIN: create a 'fusion' combo in OmniRoute"], [/OmniRoute não está rodando\. Rode o INICIAR-Windows\.bat primeiro\./, "OmniRoute is not running. Run INICIAR-Windows.bat first."],
  [/Modelos disponíveis \(até 6 por provedor\):/, "Available models (up to 6 per provider):"], [/Cancelado\. Nada foi alterado\./, "Cancelled. Nothing was changed."],
  [/^✖ Erro:/, "✖ Error:"],
];
if (LANG_CLI === "en") {
  const trc = (a) => typeof a === "string" ? CLI_EN.reduce((s, [re, rep]) => s.replace(re, rep), a) : a;
  for (const k of ["log", "warn", "error"]) { const o = console[k].bind(console); console[k] = (...a) => o(...a.map(trc)); }
  const ow = process.stdout.write.bind(process.stdout); process.stdout.write = (c, ...r) => ow(trc(c), ...r);
}

const [major] = process.versions.node.split(".").map(Number);
if (major < 22) {
  console.error(`\n[ERRO] Node.js ${process.versions.node} é antigo. Instale o Node.js 24 LTS em https://nodejs.org e rode de novo.\n`);
  process.exit(1);
}

// ---------- configuração ----------
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch { return {}; }
}
function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}
const cfg = loadConfig();
const OMNI = (process.env.OMNIROUTE_URL || cfg.omnirouteUrl || "http://localhost:20128").replace(/\/+$/, "");
let KEY = process.env.OMNIROUTE_KEY || cfg.omnirouteKey || "";

// uma única interface de leitura para todas as perguntas (fecha quando a última termina)
let rlShared = null, rlLines = [], rlWaiters = [];
function ask(question) {
  if (!rlShared) {
    rlShared = readline.createInterface({ input: process.stdin, terminal: false });
    rlShared.on("line", (l) => { const w = rlWaiters.shift(); if (w) w(l.trim()); else rlLines.push(l.trim()); });
    rlShared.on("close", () => { while (rlWaiters.length) rlWaiters.shift()(""); });
  }
  process.stdout.write(question);
  return new Promise((res) => {
    if (rlLines.length) return res(rlLines.shift());
    rlWaiters.push(res);
  }).finally(() => { if (!rlWaiters.length && !rlLines.length) setTimeout(() => { if (!rlWaiters.length && rlShared) { rlShared.close(); rlShared = null; } }, 0); });
}

// ---------- mapeamento de provedores OmniRoute -> ids do painel ----------
const PROVIDER_MAP = {
  openai: "openai", "azure-openai": "openai",
  anthropic: "anthropic",
  claude: "claude-code",
  gemini: "gemini",
  deepseek: "deepseek",
  mistral: "mistral",
  groq: "groq",
  nvidia: "nvidia",
  kimi: "kimi", "kimi-coding": "kimi", "kimi-coding-apikey": "kimi", moonshot: "kimi",
  "ollama-local": "ollama-local", ollama: "ollama-local",
  "ollama-cloud": "ollama-cloud",
  "cloudflare-ai": "cf-workers",
  "cloudflare-playground": "cf-playground",
  "vercel-ai-gateway": "vercel", "v0-vercel": "vercel",
  "tavily-search": "tavily", tavily: "tavily",
  zai: "zai", glm: "zai", "glm-cn": "zai", glmt: "zai",
  venice: "venice",
};
const NAMES = {
  openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini", deepseek: "DeepSeek", mistral: "Mistral",
  groq: "Groq", nvidia: "NVIDIA NIM", kimi: "Kimi", "ollama-local": "Ollama Local", "ollama-cloud": "Ollama Cloud",
  "cf-workers": "Cloudflare Workers AI", "cf-playground": "Cloudflare AI Playground", "claude-code": "Claude Code",
  vercel: "Vercel AI", tavily: "TavilySearch", zai: "Z.AI", venice: "Venice.ai", "anthropic-compat": "Anthropic Compatible (Prod)", compat: "Outros / Compatíveis",
};
// nomes que você deu às conexões "compatíveis" (ex.: uma conexão openai-compatible chamada "Gemini")
let CONN_NAMES = {};
const NAME_HINTS = [
  [/gemini/i, "gemini"], [/mistral|codestral/i, "mistral"], [/groq/i, "groq"], [/deepseek/i, "deepseek"],
  [/ollama\s*local/i, "ollama-local"], [/ollama/i, "ollama-cloud"], [/kimi|moonshot/i, "kimi"],
  [/nvidia|nim/i, "nvidia"], [/z\.?\s*ai|glm/i, "zai"], [/venice/i, "venice"], [/tavily/i, "tavily"],
  [/vercel/i, "vercel"], [/cloudflare/i, "cf-workers"], [/^openai$/i, "openai"],
];
function mapProvider(omniId, comboName) {
  const raw = String(omniId || "");
  const id = raw.toLowerCase();
  if (!id || (comboName && raw === comboName)) return null; // linha do próprio combo
  if (PROVIDER_MAP[id]) return PROVIDER_MAP[id];
  if (id.startsWith("anthropic-compatible")) return "anthropic-compat";
  const name = CONN_NAMES[raw] || "";
  for (const [re, pid] of NAME_HINTS) if (re.test(name)) return pid;
  return "compat"; // qualquer outro provedor aparece no nó "Outros / Compatíveis"
}

// ---------- chamadas ao OmniRoute ----------
async function omni(p, timeoutMs = 4000) {
  const headers = { accept: "application/json" };
  if (KEY) headers.authorization = `Bearer ${KEY}`;
  const res = await fetch(OMNI + p, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 401 || res.status === 403) {
    const e = new Error("AUTH"); e.status = res.status; throw e;
  }
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}
async function isOmniUp() {
  try {
    const r = await fetch(OMNI + "/api/health", { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch { return false; }
}

// ---------- MEGABRAIN (combo "fusion" do OmniRoute) ----------
const MEGA_NAME = "megabrain";
let modelsCache = { at: 0, list: [] };
async function listModels() {
  if (Date.now() - modelsCache.at < 60000 && modelsCache.list.length) return modelsCache.list;
  const j = await omni("/v1/models", 8000);
  modelsCache = { at: Date.now(), list: Array.isArray(j?.data) ? j.data : [] };
  return modelsCache.list;
}
function stepModel(step) {
  if (typeof step === "string") return step;
  return step?.model || step?.target || step?.modelId || "";
}
// "alias/modelo" -> id do provedor no OmniRoute (owned_by)
function ownerOf(modelStr, models) {
  const hit = models.find((m) => m.id === modelStr);
  if (hit) return hit.owned_by;
  const prefix = String(modelStr).split("/")[0];
  const byPrefix = models.find((m) => String(m.id).split("/")[0] === prefix && m.owned_by !== "combo");
  return byPrefix ? byPrefix.owned_by : prefix;
}
let megaCache = { at: 0, info: { exists: false } };
async function megabrainInfo() {
  if (Date.now() - megaCache.at < 15000) return megaCache.info;
  let info = { exists: false };
  try {
    const j = await omni("/api/combos");
    const list = Array.isArray(j) ? j : j?.combos || [];
    const c = list.find((x) => String(x?.name).toLowerCase() === MEGA_NAME);
    if (c) {
      const models = await listModels().catch(() => []);
      const steps = (c.models || []).map(stepModel).filter(Boolean);
      const panel = [...new Set(steps.map((m) => mapProvider(ownerOf(m, models))).filter(Boolean))];
      info = { exists: true, name: c.name, strategy: c.strategy, size: steps.length, panel, judge: c.config?.judgeModel || steps[0] || null };
    }
  } catch {}
  megaCache = { at: Date.now(), info };
  return info;
}

// ---------- agregação para /api/status ----------
let lastSeenTs = 0;           // timestamp da chamada mais recente já enviada ao painel
let totals = { requests: 0, errors: 0, primed: false };
const seenModels = {};        // idPainel -> Set(modelos vistos nas chamadas)

function isError(row) {
  const s = Number(row?.status);
  return !(s >= 200 && s < 400);
}

async function buildStatus() {
  const [metrics, providers, logs] = await Promise.all([
    omni("/api/system/metrics").catch((e) => { if (e.message === "AUTH") throw e; return null; }),
    omni("/api/providers").catch((e) => { if (e.message === "AUTH") throw e; return null; }),
    omni(`/api/usage/call-logs?excludeTests=1&limit=${totals.primed ? 50 : 500}`).catch((e) => { if (e.message === "AUTH") throw e; return []; }),
  ]);

  const names = {};
  for (const c of providers?.connections || []) {
    if (!c?.provider) continue;
    if (!names[c.provider] || /^main$/i.test(names[c.provider])) names[c.provider] = c.name || "";
  }
  if (Object.keys(names).length) CONN_NAMES = names;
  const rows = (Array.isArray(logs) ? logs : [])
    .map((r) => ({ ...r, _ts: Date.parse(r.timestamp) || 0 }))
    .filter((r) => !r.active) // ignora chamadas ainda em andamento
    .sort((a, b) => a._ts - b._ts);

  for (const r of rows) {
    const pid = mapProvider(r.provider, r.comboName);
    if (pid && r.model && r.model !== "connection-test") (seenModels[pid] ||= new Set()).add(r.model);
  }

  let fresh;
  if (!totals.primed) {
    totals.requests = rows.length;
    totals.errors = rows.filter(isError).length;
    totals.primed = true;
    fresh = rows.slice(-6); // mostra as últimas ao abrir
  } else {
    fresh = rows.filter((r) => r._ts > lastSeenTs);
    totals.requests += fresh.length;
    totals.errors += fresh.filter(isError).length;
  }
  if (rows.length) lastSeenTs = Math.max(lastSeenTs, rows[rows.length - 1]._ts);

  const recentRequests = fresh.slice(-6).reverse().map((r) => ({
    model: r.model || r.requestedModel || "desconhecido",
    provider: NAMES[mapProvider(r.provider, r.comboName)] || (r.comboName && r.provider === r.comboName ? "combo " + r.comboName : r.provider) || "OmniRoute",
    providerId: mapProvider(r.provider, r.comboName),
    status: isError(r) ? "error" : "ok",
    latency: typeof r.duration === "number" ? r.duration : 0,
    timestamp: r.timestamp,
  }));

  // agrupa conexões por provedor do painel
  const byId = {};
  for (const c of providers?.connections || []) {
    if (c.isActive === false) continue;
    const pid = mapProvider(c.provider);
    if (!pid) continue;
    const cur = byId[pid] || { id: pid, name: NAMES[pid] || pid, active: false, status: "error", models: [] };
    // conexão conta como instalada, a não ser que o OmniRoute diga explicitamente que está desativada
    if (c.isActive !== false) cur.active = true;
    if (c.isActive !== false && c.testStatus !== "error" && c.testStatus !== "failed") cur.status = "active";
    byId[pid] = cur;
  }
  for (const pid of Object.keys(seenModels)) {
    if (!byId[pid]) byId[pid] = { id: pid, name: NAMES[pid] || pid, active: true, status: "active", models: [] };
  }
  for (const pid of Object.keys(byId)) byId[pid].models = [...(seenModels[pid] || [])].slice(0, 12);

  const mega = await megabrainInfo();
  const megaRuns = new Set(fresh.filter((r) => String(r.comboName || "").toLowerCase() === MEGA_NAME)
    .map((r) => r.comboExecutionKey || r.timestamp));
  const out = {
    megabrain: { ...mega, fires: megaRuns.size },
    providers: Object.values(byId),
    recentRequests,
    totalRequests: totals.requests,
    errors: totals.errors,
    errorCount: totals.errors, // o painel lê "errors || errorCount": evita "undefined" quando é 0
  };
  if (metrics?.host) {
    out.cpu = metrics.host.cpuPercent;
    out.memoryUsed = +(metrics.host.memory.usedBytes / 1024 ** 3).toFixed(1);
    out.memoryTotal = +(metrics.host.memory.totalBytes / 1024 ** 3).toFixed(1);
    out.cpuCount = os.cpus().length;
  }
  return out;
}

// ---------- servidor ----------
function findDashboard() {
  const names = ["dashboard.html", "index.html", "easy-o-route.html"];
  for (const n of names) {
    const p = path.join(DIR, n);
    if (fs.existsSync(p)) return p;
  }
  const any = fs.readdirSync(DIR).find((f) => f.toLowerCase().endsWith(".html"));
  return any ? path.join(DIR, any) : null;
}

// conecta sozinho ao abrir a página (sem precisar clicar em "Conectar OmniRoute")
const AUTOCONNECT = `
<script>
window.addEventListener("load", function () {
  setTimeout(function () {
    try {
      var u = document.getElementById("conn-url"); if (u) u.value = location.origin + "/api/status";
      if (window.EasyORoute && typeof EasyORoute.connect === "function") EasyORoute.connect(location.origin + "/api/status");
      else { var b = document.getElementById("btn-connect"); if (b) b.click(); }
    } catch (e) { console.warn("Easy-o-Route autoconnect:", e); }
  }, 600);
});
</script>`;

function send(res, code, type, body) {
  res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}


// ---------- API de configuração (/api/ez/*) ----------
// Proteção: só aceita chamadas do próprio painel (mesmo endereço), nunca de outros sites.
function hostOk(req) {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(req.headers.host || ""));
}
function sameOrigin(req) {
  const o = req.headers.origin;
  if (o && o !== `http://${req.headers.host}`) return false;
  return req.headers["x-easy-o-route"] === "1";
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = ""; req.on("data", (c) => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on("end", () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}
async function omniWrite(method, p, body) {
  const res = await fetch(OMNI + p, {
    method, headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const txt = await res.text();
  if (!res.ok) { const e = new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`); e.status = res.status; throw e; }
  try { return JSON.parse(txt); } catch { return {}; }
}
function autostartOn() {
  if (process.platform !== "win32") return null;
  const f = path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "Easy-o-Route.lnk");
  return fs.existsSync(f);
}
const stepModelId = (m) => (typeof m === "string" ? m : m?.model || "");

async function ezInfo() {
  let omniVersion = null;
  try { const h = await (await fetch(OMNI + "/api/health", { signal: AbortSignal.timeout(2000) })).json(); omniVersion = h.version || null; } catch {}
  let keyOk = false;
  try { await omni("/api/system/metrics"); keyOk = true; } catch {}
  return { version: VERSION, omniUrl: OMNI, omniUp: await isOmniUp(), omniVersion, keyOk, node: process.versions.node, platform: process.platform, autostart: autostartOn() };
}

// ---------- "IA barata de verdade": saúde e organização dos combos ----------
const PAID_PROVIDERS = new Set(["anthropic", "openai", "azure-openai", "deepseek", "xai", "venice", "moonshot", "perplexity", "cheaperinference", "claude"]);
const PAID_NAME = /openai|anthropic|claude|deepseek|grok|xai|venice|perplexity/i;
const MIN_CTX = 100000; // o livro: deixe só modelos que aceitam 100 mil tokens ou mais

async function comboData() {
  const [combosJ, logs, models, provs] = await Promise.all([
    omni("/api/combos"), omni("/api/usage/call-logs?excludeTests=1&limit=500"),
    listModels().catch(() => []), omni("/api/providers").catch(() => null),
  ]);
  for (const c of provs?.connections || []) if (c?.provider && (!CONN_NAMES[c.provider] || /^main$/i.test(CONN_NAMES[c.provider]))) CONN_NAMES[c.provider] = c.name || "";
  const combos = Array.isArray(combosJ) ? combosJ : combosJ?.combos || [];
  const stat = {};
  for (const r of Array.isArray(logs) ? logs : []) {
    if (!r.model || r.provider === r.comboName) continue;
    const e = (stat[String(r.model)] ||= { n: 0, ok: 0, ms: 0, last: null, lastAt: 0, big: 0 });
    e.n++;
    const t = Date.parse(r.timestamp) || 0;
    if (t > e.lastAt) { e.lastAt = t; e.last = r.status; }
    if (r.status === 413) e.big++;
    if (r.status >= 200 && r.status < 300) { e.ok++; e.ms += r.duration || 0; }
  }
  const lookup = (full) => {
    if (stat[full]) return stat[full];
    const parts = full.split("/"); for (let i = 1; i < parts.length; i++) { const k = parts.slice(i).join("/"); if (stat[k]) return stat[k]; }
    return null;
  };
  const ctxOf = (full) => { const m = models.find((x) => x.id === full); return m ? (m.context_length || m.max_input_tokens || null) : null; };
  const describe = (full) => {
    const s = lookup(full), owner = ownerOf(full, models);
    const paid = PAID_PROVIDERS.has(String(owner).toLowerCase()) || PAID_NAME.test(CONN_NAMES[owner] || "");
    const ctx = ctxOf(full);
    const rate = s && s.n ? s.ok / s.n : null, avg = s && s.ok ? s.ms / s.ok : null;
    let verdict = "nodata";
    if (s) {
      const onlyBig = s.big > 0 && s.big === s.n - s.ok; // só recusa pedido grande (413): vai para o fim, não sai
      if ([404, 410, 402].includes(s.last) || (s.n >= 3 && s.ok === 0 && !onlyBig)) verdict = "dead";
      else if (rate < 0.5) verdict = "failing";
      else if (avg > 20000) verdict = "slow";
      else verdict = "ok";
    }
    return { model: full, owner, paid, ctx, smallCtx: !!(ctx && ctx < MIN_CTX), n: s?.n || 0, ok: s?.ok || 0, avgMs: avg ? Math.round(avg) : null,
      last: s?.last ?? null, big: s?.big || 0, verdict };
  };
  return { combos, describe };
}

async function ezHealth() {
  const { combos, describe } = await comboData();
  return combos.map((c) => ({ id: c.id, name: c.name, strategy: c.strategy, models: (c.models || []).map((m) => describe(stepModelId(m))) }));
}

// Regra de Ouro: gratuitos que aguentam pedidos grandes na frente, lentos/instáveis no fim, pagos por último.
async function ezOrganize({ comboId, apply }) {
  const { combos, describe } = await comboData();
  const c = combos.find((x) => x.id === comboId);
  if (!c) throw new Error("combo não encontrado");
  const steps = (c.models || []).map((m) => ({ step: m, d: describe(stepModelId(m)) }));
  const remove = steps.filter((x) => x.d.verdict === "dead" || x.d.smallCtx);
  const keep = steps.filter((x) => !remove.includes(x));
  const group = (d) => (d.paid ? 3 : d.big > 0 ? 2 : d.verdict === "slow" || d.verdict === "failing" ? 1 : 0);
  const rate = (d) => (d.n ? d.ok / d.n : 0.5);
  const fixedOrder = c.strategy === "fusion" || c.strategy === "pipeline";
  const ordered = fixedOrder ? keep : keep.slice().sort((a, b) =>
    group(a.d) - group(b.d) || rate(b.d) - rate(a.d) || (a.d.avgMs ?? 15000) - (b.d.avgMs ?? 15000));
  const why = (d) => d.verdict === "dead" ? "dead" : d.smallCtx ? "smallCtx" : d.paid ? "paid" : d.big ? "big" : (d.verdict === "slow" || d.verdict === "failing") ? d.verdict : "ok";
  const proposal = {
    combo: c.name, strategy: c.strategy, reordered: !fixedOrder,
    before: steps.map((x) => x.d.model),
    after: ordered.map((x) => ({ model: x.d.model, why: why(x.d) })),
    remove: remove.map((x) => ({ model: x.d.model, why: why(x.d) })),
  };
  proposal.changed = JSON.stringify(proposal.before) !== JSON.stringify(proposal.after.map((x) => x.model));
  if (apply && proposal.changed) {
    if (!ordered.length) throw new Error("o combo ficaria vazio");
    await omniWrite("PUT", `/api/combos/${c.id}`, { models: ordered.map((x) => x.step) });
    proposal.applied = true;
  }
  return proposal;
}

// checklist do livro: o que dá para conferir sozinho
async function ezOverview() {
  const [provs, combosJ, usage] = await Promise.all([
    omni("/api/providers").catch(() => null), omni("/api/combos").catch(() => null),
    omni("/api/usage/call-logs?excludeTests=1&limit=200").catch(() => []),
  ]);
  const conns = provs?.connections || [];
  // não mostrar e-mails na tela (prints compartilhados vazariam o endereço)
  const mask = (t) => String(t || "").replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+)/g, "$1•••@$2");
  const active = conns.filter((c) => c.isActive !== false);
  const combos = Array.isArray(combosJ) ? combosJ : combosJ?.combos || [];
  const rows = Array.isArray(usage) ? usage : [];
  return {
    providersActive: active.length,
    providersFreeish: active.filter((c) => !PAID_PROVIDERS.has(String(c.provider).toLowerCase()) && !PAID_NAME.test(c.name || "")).length,
    webProviders: active.filter((c) => /-web$|web-|cookie/i.test(c.provider)).map((c) => `${c.provider} (${mask(c.name)})`),
    expired: conns.filter((c) => /expired|error|invalid/i.test(String(c.testStatus))).map((c) => `${c.provider} (${mask(c.name)})`),
    combos: combos.map((c) => c.name),
    priorityCombos: combos.filter((c) => c.strategy === "priority").length,
    comboTraffic: rows.some((r) => r.comboName),
    autostart: autostartOn(),
  };
}

async function ezUsage(range) {
  const r = ["1d", "7d", "30d", "90d"].includes(range) ? range : "30d";
  const j = await omni(`/api/usage/analytics?range=${r}`, 15000);
  const s = j?.summary || {};
  return { range: r, totalRequests: s.totalRequests || 0, promptTokens: s.promptTokens || 0, completionTokens: s.completionTokens || 0,
    cacheReadTokens: s.cacheReadTokens || s.cachedTokens || s.cachedInputTokens || 0, tableCost: s.totalCost || 0, successRatePct: s.successRatePct ?? null };
}

async function ezTestModel(model) {
  const t0 = Date.now();
  const body = JSON.stringify({ model, max_tokens: 300, messages: [{ role: "user", content: "Reply only: ok" }] });
  const call = (auth) => fetch(OMNI + "/v1/chat/completions", {
    method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${KEY}` } : {}) },
    body, signal: AbortSignal.timeout(45000),
  });
  let r = await call(true).catch(() => null);
  if (r && (r.status === 401 || r.status === 403)) r = await call(false).catch(() => null);
  if (!r) return { model, status: "timeout", ms: Date.now() - t0 };
  return { model, status: r.status, ms: Date.now() - t0 };
}

async function ezModels() {
  const list = (await listModels()).filter((m) => m.owned_by !== "combo" && (!m.output_modalities || m.output_modalities.includes("text")));
  const by = {};
  for (const m of list) (by[m.owned_by] ||= []).push(m.id);
  return by;
}

async function ezSaveMegabrain({ panel, judge }) {
  if (!Array.isArray(panel) || panel.length < 2 || panel.length > 8 || !judge) throw new Error("painel precisa de 2 a 8 modelos e 1 juiz");
  const combosJ = await omni("/api/combos");
  const combos = Array.isArray(combosJ) ? combosJ : combosJ?.combos || [];
  const ex = combos.find((c) => String(c.name).toLowerCase() === MEGA_NAME);
  const config = { judgeModel: judge, fusionTuning: { minPanel: Math.min(2, panel.length), stragglerGraceMs: 8000, panelHardTimeoutMs: 90000 } };
  if (ex) await omniWrite("PUT", `/api/combos/${ex.id}`, { models: panel, config });
  else await omniWrite("POST", "/api/combos", { name: MEGA_NAME, displayName: "MEGABRAIN", description: "Easy-o-Route: painel de modelos em paralelo + juiz", strategy: "fusion", models: panel, config });
  megaCache.at = 0;
  return { ok: true, updated: !!ex };
}

async function ezRemoveFromCombo({ comboId, model }) {
  const combosJ = await omni("/api/combos");
  const combos = Array.isArray(combosJ) ? combosJ : combosJ?.combos || [];
  const c = combos.find((x) => x.id === comboId);
  if (!c) throw new Error("combo não encontrado");
  const steps = (c.models || []).filter((m) => stepModelId(m) !== model);
  if (!steps.length) throw new Error("o combo ficaria vazio");
  if (steps.length === (c.models || []).length) return { ok: true, unchanged: true };
  await omniWrite("PUT", `/api/combos/${c.id}`, { models: steps });
  return { ok: true, removed: model, combo: c.name };
}

async function handleEz(req, res, url) {
  const json = (code, obj) => send(res, code, "application/json; charset=utf-8", JSON.stringify(obj));
  if (req.method === "GET" && url.pathname === "/api/ez/info") return json(200, await ezInfo());
  if (req.method === "GET" && url.pathname === "/api/ez/health") return json(200, await ezHealth());
  if (req.method === "GET" && url.pathname === "/api/ez/models") return json(200, await ezModels());
  if (req.method === "GET" && url.pathname === "/api/ez/overview") return json(200, await ezOverview());
  if (req.method === "GET" && url.pathname === "/api/ez/usage") return json(200, await ezUsage(url.searchParams.get("range")));
  if (req.method === "POST") {
    if (!sameOrigin(req)) return json(403, { error: "origem não permitida" });
    const body = await readBody(req);
    if (url.pathname === "/api/ez/test") {
      const models = (Array.isArray(body.models) ? body.models : [body.model]).filter(Boolean).slice(0, 12);
      return json(200, await Promise.all(models.map(ezTestModel)));
    }
    if (url.pathname === "/api/ez/megabrain") return json(200, await ezSaveMegabrain(body));
    if (url.pathname === "/api/ez/combo-remove") return json(200, await ezRemoveFromCombo(body));
    if (url.pathname === "/api/ez/organize") return json(200, await ezOrganize(body));
  }
  return json(404, { error: "not found" });
}

const server = http.createServer(async (req, res) => {
  if (!hostOk(req)) { res.writeHead(403); return res.end("forbidden"); } // bloqueia DNS rebinding
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/ez/")) return await handleEz(req, res, url);
    if (url.pathname === "/" || url.pathname === "/dashboard.html") {
      const file = findDashboard();
      if (!file) {
        return send(res, 404, "text/html; charset=utf-8",
          `<h2>Painel não encontrado</h2><p>Coloque o arquivo <b>dashboard.html</b> na pasta:<br><code>${DIR}</code></p>`);
      }
      const html = fs.readFileSync(file, "utf8");
      let extra = AUTOCONNECT;
      try { extra += fs.readFileSync(path.join(DIR, "ez-app.html"), "utf8"); } catch {}
      const out = html.includes("</body>") ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => extra + "</body>") : html + extra;
      return send(res, 200, "text/html; charset=utf-8", out);
    }
    if (url.pathname === "/api/status") {
      const data = await buildStatus();
      return send(res, 200, "application/json; charset=utf-8", JSON.stringify(data));
    }
    if (url.pathname === "/api/health") {
      return send(res, 200, "application/json", JSON.stringify({ bridge: "ok", version: VERSION, omniroute: (await isOmniUp()) ? "ok" : "down" }));
    }
    send(res, 404, "application/json", JSON.stringify({ error: "not found" }));
  } catch (e) {
    if (e.message === "AUTH") {
      return send(res, 401, "application/json", JSON.stringify({ error: "OmniRoute recusou a chave. Rode o instalador de novo e informe uma chave com escopo 'manage'." }));
    }
    const down = !(await isOmniUp());
    send(res, 502, "application/json", JSON.stringify({ error: down ? "OmniRoute não está rodando em " + OMNI : String(e.message) }));
  }
});

function openBrowser(u) {
  if (process.env.NO_OPEN) return;
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", u]]
    : process.platform === "darwin" ? ["open", [u]] : ["xdg-open", [u]];
  try { spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref(); } catch {}
}

async function ensureOmniRoute() {
  if (await isOmniUp()) { console.log(`✔ OmniRoute já está rodando em ${OMNI}`); return true; }
  if (process.env.NO_AUTOSTART) return false;
  console.log("… OmniRoute não está rodando. Iniciando (pode levar ~30 s na primeira vez)…");
  const child = spawn("omniroute", ["--no-open"], { shell: true, detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await isOmniUp()) { console.log(`✔ OmniRoute iniciado em ${OMNI}`); return true; }
  }
  console.error("✖ Não consegui iniciar o OmniRoute. Abra outro terminal e rode:  omniroute");
  return false;
}

async function ensureKey() {
  // testa se a chave atual (ou nenhuma) já basta
  try { await omni("/api/system/metrics"); return; } catch (e) { if (e.message !== "AUTH") return; }
  console.log(`
O OmniRoute pede uma chave para o painel ler os dados.
  1. Abra ${OMNI} e faça login.
  2. Vá em "API Keys" e crie uma chave chamada easy-o-route com permissão "manage".
  3. Copie a chave (começa com sk-) e cole aqui.
`);
  for (;;) {
    KEY = await ask("Chave do OmniRoute: ");
    try { await omni("/api/system/metrics"); break; }
    catch (e) { console.log(e.message === "AUTH" ? "✖ Chave recusada (precisa do escopo 'manage'). Tente de novo." : "✖ Erro: " + e.message); }
  }
  saveConfig({ ...loadConfig(), omnirouteKey: KEY, omnirouteUrl: OMNI });
  console.log("✔ Chave salva em config.json (só neste computador).");
}

async function criarMegabrain() {
  console.log("\n=== MEGABRAIN: criar combo 'fusion' no OmniRoute ===\n");
  if (!(await isOmniUp())) { console.error("✖ OmniRoute não está rodando. Rode o INICIAR-Windows.bat primeiro."); return; }
  await ensureKey();
  const existing = await megabrainInfo();
  if (existing.exists) {
    console.log(`O combo "${MEGA_NAME}" já existe (${existing.size} modelos). Para refazer, apague-o em Combos no OmniRoute e rode de novo.`);
    return;
  }
  const models = (await listModels()).filter((m) =>
    m.owned_by !== "combo" &&
    (!m.output_modalities || m.output_modalities.includes("text")));
  if (!models.length) { console.error("✖ Nenhum modelo de texto disponível. Conecte provedores no OmniRoute primeiro."); return; }
  const byOwner = {};
  for (const m of models) (byOwner[m.owned_by] ||= []).push(m.id);
  const owners = Object.keys(byOwner).sort();
  const menu = [];
  console.log("Modelos disponíveis (até 6 por provedor):\n");
  for (const o of owners) {
    console.log(`  [${o}]`);
    for (const id of byOwner[o].slice(0, 6)) {
      menu.push(id);
      console.log(`    ${String(menu.length).padStart(3)}. ${id}`);
    }
  }
  console.log(`
Escolha o PAINEL: os modelos que vão responder em paralelo.
Recomendado: 3 a 5 modelos de provedores DIFERENTES (cada um a mais multiplica o custo).`);
  const pickList = async (q, min, max) => {
    for (;;) {
      const a = await ask(q);
      const nums = [...new Set(a.split(/[\s,;]+/).filter(Boolean).map(Number))];
      if (nums.length >= min && nums.length <= max && nums.every((n) => Number.isInteger(n) && n >= 1 && n <= menu.length)) return nums.map((n) => menu[n - 1]);
      console.log(`✖ Digite de ${min} a ${max} números da lista, separados por vírgula.`);
    }
  };
  const panel = await pickList("Números do painel (ex.: 3,8,15): ", 2, 8);
  console.log("\nAgora o JUIZ: o modelo mais forte, que lê todas as respostas e escreve a final.");
  const [judge] = await pickList("Número do juiz: ", 1, 1);
  console.log(`\nResumo:\n  painel: ${panel.join(", ")}\n  juiz:   ${judge}\n  Cada pergunta ao megabrain = ${panel.length} chamadas em paralelo + 1 do juiz.`);
  const ok = (await ask("Criar o combo agora? (s/n): ")).toLowerCase();
  if (!ok.startsWith("s")) { console.log("Cancelado. Nada foi alterado."); return; }
  const body = {
    name: MEGA_NAME,
    displayName: "MEGABRAIN",
    description: "Easy-o-Route: painel de modelos em paralelo + juiz que sintetiza a resposta final",
    strategy: "fusion",
    models: panel,
    config: { judgeModel: judge, fusionTuning: { minPanel: Math.min(2, panel.length), stragglerGraceMs: 8000, panelHardTimeoutMs: 90000 } },
  };
  const res = await fetch(OMNI + "/api/combos", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  const txt = await res.text();
  if (!res.ok) { console.error(`✖ O OmniRoute recusou (HTTP ${res.status}): ${txt.slice(0, 400)}`); return; }
  console.log(`
✔ MEGABRAIN criado.
  Use o modelo  "${MEGA_NAME}"  em qualquer ferramenta ligada ao OmniRoute
  (endpoint ${OMNI}/v1, com uma chave de API normal, NÃO a manage).
  No painel, o centro vira MEGABRAIN e cada pergunta acende o painel inteiro.`);
}

(async () => {
  if (process.argv[2] === "megabrain") {
    try { await criarMegabrain(); } catch (e) { console.error("✖ Erro:", e.message); }
    return;
  }
  console.log("\n=== Easy-o-Route ===");
  if (!findDashboard()) console.warn(`⚠ Falta o arquivo dashboard.html nesta pasta: ${DIR}`);
  // Modo automático (início com o Windows): não inicia nem pergunta nada; espera o OmniRoute abrir.
  const WAIT = process.argv.includes("--aguardar") || !!process.env.WAIT_OMNI;
  if (WAIT) {
    if (!KEY) console.warn("⚠ Sem chave salva: rode o INICIAR-Windows.bat uma vez antes de usar o início automático.");
    console.log(`… aguardando o OmniRoute abrir em ${OMNI} (sem limite de tempo)`);
    while (!(await isOmniUp())) await new Promise((r) => setTimeout(r, 3000));
    console.log(`✔ OmniRoute detectado (${new Date().toLocaleTimeString("pt-BR")})`);
  } else {
    const up = await ensureOmniRoute();
    if (up) await ensureKey();
  }
  // Se o painel já estiver aberto em outra janela, só abre o navegador nele.
  for (let p = PORT; p < PORT + 10; p++) {
    try {
      const r = await fetch(`http://localhost:${p}/api/health`, { signal: AbortSignal.timeout(1500) });
      const j = await r.json();
      if (j && j.bridge === "ok") {
        console.log(`\n✔ O painel já está rodando em outra janela: http://localhost:${p}\n  Abrindo no navegador. Esta janela pode ser fechada.\n`);
        openBrowser(`http://localhost:${p}`);
        return;
      }
    } catch {}
  }

  // Procura uma porta livre a partir da 8080 (o painel conecta pelo próprio endereço, qualquer porta serve).
  const listen = (port) => new Promise((resolve, reject) => {
    const onErr = (e) => { server.off("listening", onOk); reject(e); };
    const onOk = () => { server.off("error", onErr); resolve(port); };
    server.once("error", onErr);
    server.once("listening", onOk);
    server.listen(port, HOST);
  });
  let port = null;
  for (let p = PORT; p < PORT + 20; p++) {
    try { port = await listen(p); break; }
    catch (e) {
      if (e.code !== "EADDRINUSE") { console.error("✖ Erro ao abrir o servidor:", e.message); process.exitCode = 1; return; }
      console.log(`… porta ${p} ocupada por outro programa, tentando ${p + 1}`);
    }
  }
  if (!port) { console.error(`✖ Nenhuma porta livre entre ${PORT} e ${PORT + 19}.`); process.exitCode = 1; return; }
  try { fs.writeFileSync(path.join(DIR, "easy-o-route.pid"), String(process.pid)); fs.writeFileSync(path.join(DIR, "easy-o-route.port"), String(port)); } catch {}
  process.on("exit", () => { try { fs.unlinkSync(path.join(DIR, "easy-o-route.pid")); } catch {} });
  for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(sig, () => process.exit(0));
  const u = `http://localhost:${port}`;
  console.log(`\n✔ Painel no ar: ${u}\n  (deixe esta janela aberta; Ctrl+C para parar)\n`);
  openBrowser(u);
})();
