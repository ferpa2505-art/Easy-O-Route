import fs from 'fs';
import path from 'path';
import { OMNIROUTE } from './constants';

// Claude Code pointed at the local gateway. The env vars mirror what the
// OmniRoute panel documents: the "combo/<nome>" model ids are resolved by the
// gateway, so the /model picker of Claude Code ends up choosing a tier.

export const CLAUDE_COMBOS = ['economico', 'rapido', 'melhores'] as const;
export type ClaudeCombo = (typeof CLAUDE_COMBOS)[number];

export const CLAUDE_TIERS = ['haiku', 'sonnet', 'opus'] as const;
export type ClaudeTier = (typeof CLAUDE_TIERS)[number];
export type ClaudeTierMap = Record<ClaudeTier, ClaudeCombo>;

export const DEFAULT_TIER_MAP: ClaudeTierMap = {
  haiku: 'rapido',
  sonnet: 'economico',
  opus: 'melhores',
};

// Launcher names follow the combo so `claude-eco`, `claude-rapido` and
// `claude-melhores` can coexist and be picked per task.
export const COMBO_ALIASES: Record<ClaudeCombo, string> = {
  economico: 'eco',
  rapido: 'rapido',
  melhores: 'melhores',
};

export const DEFAULT_LAUNCHER_PREFIX = 'claude';

export const isClaudeCombo = (value: string): value is ClaudeCombo =>
  (CLAUDE_COMBOS as readonly string[]).includes(value);

export interface ClaudeEnvOptions {
  // `null` disables the tier map: every variable points to the same combo.
  tierMap?: ClaudeTierMap | null;
  baseUrl?: string;
}

// Pure function: easier to test and reused by both launcher builders.
export const buildClaudeEnv = (
  combo: ClaudeCombo,
  options: ClaudeEnvOptions = {}
): Record<string, string> => {
  const tierMap = options.tierMap === undefined ? DEFAULT_TIER_MAP : options.tierMap;
  const baseUrl = options.baseUrl ?? OMNIROUTE.LOCAL_URL;
  const comboModel = (target: ClaudeCombo): string => `combo/${target}`;
  const forTier = (tier: ClaudeTier): string => comboModel(tierMap ? tierMap[tier] : combo);

  return {
    ANTHROPIC_BASE_URL: baseUrl,
    ANTHROPIC_MODEL: comboModel(combo),
    ANTHROPIC_DEFAULT_OPUS_MODEL: forTier('opus'),
    ANTHROPIC_DEFAULT_SONNET_MODEL: forTier('sonnet'),
    ANTHROPIC_DEFAULT_HAIKU_MODEL: forTier('haiku'),
    ANTHROPIC_SMALL_FAST_MODEL: forTier('haiku'),
    CLAUDE_CODE_SUBAGENT_MODEL: forTier('haiku'),
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '100000',
    CLAUDE_CODE_AUTO_MODE_SERVER: '0',
  };
};

export const sanitizeLauncherName = (name: string, fallback: string): string => {
  const cleaned = name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
};

// `--name eco` -> `claude-eco`; without --name the combo decides (`claude-eco`,
// `claude-rapido`, `claude-melhores`).
export const defaultLauncherName = (combo: ClaudeCombo, name?: string): string => {
  const fallback = COMBO_ALIASES[combo];
  const raw = (name ?? '').trim().replace(/^claude-/i, '');
  const prefix = sanitizeLauncherName(raw, fallback);
  return `${DEFAULT_LAUNCHER_PREFIX}-${prefix}`;
};

export interface LauncherKeyFileOptions {
  omnirouteDir: string;
  keyFile?: string;
}

export interface LauncherKeyFile {
  path: string;
  exists: boolean;
}

// The generated launcher reads the key at run time (never at generation time),
// so the secret is never written into a file created by this CLI.
export const resolveLauncherKeyFile = (options: LauncherKeyFileOptions): LauncherKeyFile => {
  if (options.keyFile) {
    return { path: options.keyFile, exists: fs.existsSync(options.keyFile) };
  }

  if (fs.existsSync(options.omnirouteDir)) {
    const candidates = fs
      .readdirSync(options.omnirouteDir)
      .filter((name) => name.toLowerCase().endsWith('.key'))
      .sort();
    if (candidates.length > 0) {
      const found = path.join(options.omnirouteDir, candidates[0]);
      return { path: found, exists: true };
    }
  }

  return { path: path.join(options.omnirouteDir, 'omniroute.key'), exists: false };
};

export interface ClaudeBinaryCandidates {
  homeDir: string;
  appData?: string;
  platform?: NodeJS.Platform;
}

export interface ResolvedBinary {
  path: string;
  exists: boolean;
}

// Prefer the native installer location, then the npm global bin, then PATH.
export const resolveClaudeBinary = (candidates: ClaudeBinaryCandidates): ResolvedBinary => {
  const isWindows = (candidates.platform ?? process.platform) === 'win32';
  const known = [
    path.join(candidates.homeDir, '.local', 'bin', isWindows ? 'claude.exe' : 'claude'),
    candidates.appData ? path.join(candidates.appData, 'npm', isWindows ? 'claude.cmd' : 'claude') : '',
  ].filter((candidate) => candidate.length > 0);

  for (const candidate of known) {
    if (fs.existsSync(candidate)) {
      return { path: candidate, exists: true };
    }
  }
  return { path: 'claude', exists: false };
};

export interface LauncherBuildOptions {
  combo: ClaudeCombo;
  keyFile: string;
  claudeBinary: string;
  homeDir: string;
  name: string;
  tierMap?: ClaudeTierMap | null;
  baseUrl?: string;
}

const COMBO_DESCRIPTIONS: Record<ClaudeCombo, string> = {
  economico: 'gratuitos na frente, pagos por ultimo',
  rapido: 'somente gratuitos e rapidos',
  melhores: 'modelos fortes para codigo',
};

const windowsPath = (filePath: string, homeDir: string): string => {
  const resolved = path.resolve(filePath);
  const rel = path.relative(homeDir, resolved);
  const inside = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  const normalized = (inside ? `%USERPROFILE%\\${rel}` : resolved).split('/').join('\\');
  return normalized;
};

// ASCII only: cmd.exe reads .cmd files with the OEM code page, so accents break
// the script on a pt-BR Windows.
export const buildWindowsLauncher = (options: LauncherBuildOptions): string => {
  const env = buildClaudeEnv(options.combo, {
    tierMap: options.tierMap,
    baseUrl: options.baseUrl,
  });
  const keyFile = windowsPath(options.keyFile, options.homeDir);
  const binary = options.claudeBinary.includes('\\') || options.claudeBinary.includes('/')
    ? windowsPath(options.claudeBinary, options.homeDir)
    : options.claudeBinary;

  const lines = [
    '@echo off',
    `rem ${options.name} - Claude Code via OmniRoute, combo "${options.combo}" (${COMBO_DESCRIPTIONS[options.combo]}).`,
    'rem Gerado por easy-o-route claude. O comando "claude" normal continua indo direto para a Anthropic.',
    'rem A chave do gateway e lida do arquivo em tempo de execucao e nunca e gravada aqui.',
    'setlocal',
    `set "KEYFILE=${keyFile}"`,
    'if not exist "%KEYFILE%" (',
    `  echo [${options.name}] Chave nao encontrada em %KEYFILE%`,
    '  echo Crie uma chave no painel do OmniRoute (Endpoint -^> Chaves Registradas).',
    '  exit /b 1',
    ')',
    'set /p ANTHROPIC_AUTH_TOKEN=<"%KEYFILE%"',
    'if not defined ANTHROPIC_AUTH_TOKEN (',
    `  echo [${options.name}] O arquivo %KEYFILE% esta vazio.`,
    '  exit /b 1',
    ')',
    'set "ANTHROPIC_API_KEY="',
    `set "ANTHROPIC_BASE_URL=${env.ANTHROPIC_BASE_URL}"`,
    'rem O /model do Claude Code escolhe a faixa do OmniRoute:',
    `rem   haiku  -> ${env.ANTHROPIC_DEFAULT_HAIKU_MODEL}`,
    `rem   sonnet -> ${env.ANTHROPIC_DEFAULT_SONNET_MODEL}`,
    `rem   opus   -> ${env.ANTHROPIC_DEFAULT_OPUS_MODEL}`,
    `set "ANTHROPIC_MODEL=${env.ANTHROPIC_MODEL}"`,
    `set "ANTHROPIC_DEFAULT_OPUS_MODEL=${env.ANTHROPIC_DEFAULT_OPUS_MODEL}"`,
    `set "ANTHROPIC_DEFAULT_SONNET_MODEL=${env.ANTHROPIC_DEFAULT_SONNET_MODEL}"`,
    `set "ANTHROPIC_DEFAULT_HAIKU_MODEL=${env.ANTHROPIC_DEFAULT_HAIKU_MODEL}"`,
    `set "ANTHROPIC_SMALL_FAST_MODEL=${env.ANTHROPIC_SMALL_FAST_MODEL}"`,
    `set "CLAUDE_CODE_SUBAGENT_MODEL=${env.CLAUDE_CODE_SUBAGENT_MODEL}"`,
    'rem Os modelos gratuitos tem janela menor (~131k no Groq); compacta antes de estourar.',
    `set "CLAUDE_CODE_AUTO_COMPACT_WINDOW=${env.CLAUDE_CODE_AUTO_COMPACT_WINDOW}"`,
    'rem O OmniRoute nao repassa os server-side checks do auto mode.',
    `set "CLAUDE_CODE_AUTO_MODE_SERVER=${env.CLAUDE_CODE_AUTO_MODE_SERVER}"`,
    binary.includes('\\') ? `"${binary}" %*` : `${binary} %*`,
    'endlocal',
    '',
  ];

  return lines.join('\r\n');
};

export const buildUnixLauncher = (options: LauncherBuildOptions): string => {
  const env = buildClaudeEnv(options.combo, {
    tierMap: options.tierMap,
    baseUrl: options.baseUrl,
  });
  const rel = path.relative(options.homeDir, path.resolve(options.keyFile));
  const inside = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  const keyFile = inside ? `$HOME/${rel.split(path.sep).join('/')}` : path.resolve(options.keyFile);

  const lines = [
    '#!/bin/sh',
    `# ${options.name} - Claude Code via OmniRoute, combo "${options.combo}".`,
    '# Gerado por easy-o-route claude. A chave do gateway e lida em tempo de execucao.',
    'set -e',
    `KEYFILE="${keyFile}"`,
    'if [ ! -f "$KEYFILE" ]; then',
    `  echo "[${options.name}] Chave nao encontrada em $KEYFILE" >&2`,
    '  exit 1',
    'fi',
    'ANTHROPIC_AUTH_TOKEN="$(tr -d \'\\r\\n\' < "$KEYFILE")"',
    'if [ -z "$ANTHROPIC_AUTH_TOKEN" ]; then',
    `  echo "[${options.name}] O arquivo $KEYFILE esta vazio." >&2`,
    '  exit 1',
    'fi',
    'export ANTHROPIC_AUTH_TOKEN',
    'unset ANTHROPIC_API_KEY',
    `export ANTHROPIC_BASE_URL="${env.ANTHROPIC_BASE_URL}"`,
    `export ANTHROPIC_MODEL="${env.ANTHROPIC_MODEL}"`,
    `export ANTHROPIC_DEFAULT_OPUS_MODEL="${env.ANTHROPIC_DEFAULT_OPUS_MODEL}"`,
    `export ANTHROPIC_DEFAULT_SONNET_MODEL="${env.ANTHROPIC_DEFAULT_SONNET_MODEL}"`,
    `export ANTHROPIC_DEFAULT_HAIKU_MODEL="${env.ANTHROPIC_DEFAULT_HAIKU_MODEL}"`,
    `export ANTHROPIC_SMALL_FAST_MODEL="${env.ANTHROPIC_SMALL_FAST_MODEL}"`,
    `export CLAUDE_CODE_SUBAGENT_MODEL="${env.CLAUDE_CODE_SUBAGENT_MODEL}"`,
    `export CLAUDE_CODE_AUTO_COMPACT_WINDOW="${env.CLAUDE_CODE_AUTO_COMPACT_WINDOW}"`,
    `export CLAUDE_CODE_AUTO_MODE_SERVER="${env.CLAUDE_CODE_AUTO_MODE_SERVER}"`,
    `exec ${options.claudeBinary} "$@"`,
    '',
  ];

  return lines.join('\n');
};
export interface WriteLauncherResult {
  written: boolean;
  backupPath: string | null;
}

// Refuses to overwrite an existing launcher unless --force was used (and then
// keeps a .bak next to it).
export const writeLauncher = (
  filePath: string,
  content: string,
  options: { force?: boolean } = {}
): WriteLauncherResult => {
  const exists = fs.existsSync(filePath);
  if (exists && !options.force) {
    return { written: false, backupPath: null };
  }

  let backupPath: string | null = null;
  if (exists) {
    backupPath = `${filePath}.bak`;
    fs.copyFileSync(filePath, backupPath);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  return { written: true, backupPath };
};

export interface LauncherInfo {
  path: string;
  combo: string | null;
  pointsToLocalGateway: boolean;
  readsKeyAtRuntime: boolean;
}

// Used by `check` and by `claude` to know what already exists in ~/.local/bin.
export const findClaudeLaunchers = (binDir: string): LauncherInfo[] => {
  if (!fs.existsSync(binDir)) {
    return [];
  }

  return fs
    .readdirSync(binDir)
    .filter((name) => name.startsWith('claude-') && !name.endsWith('.bak'))
    .map((name) => path.join(binDir, name))
    .filter((filePath) => {
      try {
        return fs.statSync(filePath).isFile();
      } catch {
        return false;
      }
    })
    .map((filePath) => {
      const content = (() => {
        try {
          return fs.readFileSync(filePath, 'utf8');
        } catch {
          return '';
        }
      })();
      const comboMatch = content.match(/combo\/([A-Za-z0-9_-]+)/);
      return {
        path: filePath,
        combo: comboMatch ? comboMatch[1] : null,
        pointsToLocalGateway: content.includes('localhost:20128') || content.includes('127.0.0.1:20128'),
        readsKeyAtRuntime: /KEYFILE|tr -d/.test(content),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
};