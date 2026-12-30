import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import { spawnSync } from 'child_process';
import {
  logError,
  logInfo,
  logItem,
  logSection,
  logSuccess,
  logTitle,
  logWarn,
} from '../utils/logger';
import { expandHome, getPlatformPaths } from '../utils/platform';
import {
  CLAUDE_COMBOS,
  ClaudeCombo,
  buildUnixLauncher,
  buildWindowsLauncher,
  defaultLauncherName,
  isClaudeCombo,
  resolveClaudeBinary,
  resolveLauncherKeyFile,
  writeLauncher,
} from '../utils/claudeEnv';

interface ClaudeOptions {
  combo?: string;
  name?: string;
  keyFile?: string;
  claudeBin?: string;
  tierMap?: boolean;
  print?: boolean;
  force?: boolean;
}

export const claudeCommand = new Command('claude')
  .description('Criar launchers do Claude Code apontando para o OmniRoute (economia de tokens)')
  .option('-c, --combo <combo>', `Combo usado por padrão (${CLAUDE_COMBOS.join('|')})`, 'economico')
  .option('-n, --name <prefixo>', 'Nome do launcher (gera claude-<prefixo>)')
  .option('-k, --key-file <arquivo>', 'Arquivo com a chave do gateway (padrão: primeira *.key em ~/.omniroute)')
  .option('--claude-bin <caminho>', 'Binário do Claude Code (padrão: ~/.local/bin/claude[.exe] ou claude no PATH)')
  .option('--no-tier-map', 'Não mapear as faixas: todas as variáveis usam o mesmo combo')
  .option('-p, --print', 'Mostrar o conteúdo gerado sem escrever nada')
  .option('-f, --force', 'Sobrescrever o launcher existente (gera backup .bak)')
  .action(async (options: ClaudeOptions) => {
    try {
      const comboOption = options.combo ?? 'economico';
      if (!isClaudeCombo(comboOption)) {
        logError(`❌ Combo inválido: "${comboOption}". Use ${CLAUDE_COMBOS.join(', ')}.`);
        process.exitCode = 1;
        return;
      }
      const combo: ClaudeCombo = comboOption;

      const paths = getPlatformPaths();
      const launcherName = defaultLauncherName(combo, options.name);
      const launcherPath = path.join(paths.binDir, paths.isWindows ? `${launcherName}.cmd` : launcherName);

      const keyFile = options.keyFile
        ? expandHome(options.keyFile, paths.homeDir)
        : resolveLauncherKeyFile({ omnirouteDir: paths.omnirouteDir }).path;

      const binary =
        options.claudeBin !== undefined
          ? { path: expandHome(options.claudeBin, paths.homeDir), exists: true }
          : resolveClaudeBinary({
              homeDir: paths.homeDir,
              appData: process.env.APPDATA,
              platform: paths.platform,
            });

      const tierMap = options.tierMap === false ? null : undefined;

      const content = paths.isWindows
        ? buildWindowsLauncher({
            combo,
            keyFile,
            claudeBinary: binary.path,
            homeDir: paths.homeDir,
            name: launcherName,
            tierMap,
          })
        : buildUnixLauncher({
            combo,
            keyFile,
            claudeBinary: binary.path,
            homeDir: paths.homeDir,
            name: launcherName,
            tierMap,
          });

      if (options.print) {
        logTitle('🧪 Dry-run: conteúdo do launcher');
        logItem('Arquivo', launcherPath);
        logItem('Combo padrão', combo);
        logItem('Tier map', tierMap === null ? 'desligado' : 'ligado (padrão)');
        logInfo('');
        console.log(content);
        logWarn('⚠️ Nada foi escrito (--print).');
        return;
      }

      const exists = fs.existsSync(launcherPath);
      if (exists && !options.force) {
        logWarn(`⚠️ O launcher já existe: ${launcherPath}`);
        logInfo('💡 Nada foi alterado. Use --force para sobrescrever (gera backup .bak).');
        process.exitCode = 1;
        return;
      }

      logSection(`🐾 Criando ${launcherName}`);

      const result = writeLauncher(launcherPath, content, { force: options.force });
      if (!result.written) {
        logWarn(`⚠️ O launcher já existe: ${launcherPath}`);
        process.exitCode = 1;
        return;
      }
      if (result.backupPath) {
        logInfo(`Backup do anterior: ${result.backupPath}`);
      }

      if (!paths.isWindows) {
        fs.chmodSync(launcherPath, 0o755);
      }

      logSuccess(`✅ Launcher criado: ${launcherPath}`);
      logItem('Combo padrão', combo);
      logItem('Chave (lida em tempo de execução)', keyFile);
      logItem('Binário do Claude Code', binary.path);

      if (!fs.existsSync(keyFile)) {
        logWarn(`⚠️ A chave ainda não existe em ${keyFile}.`);
        logInfo('   Crie uma chave no painel (Endpoint → Chaves Registradas) e salve nesse arquivo.');
      }
      if (!binary.exists) {
        logWarn('⚠️ Não encontrei o binário do Claude Code; o launcher vai depender do PATH.');
        logInfo('   Instale com: npm install -g @anthropic-ai/claude-code');
      }

      logInfo('');
      logInfo('Próximos passos:');
      logInfo(`1. Abra um terminal novo (para o PATH incluir ${paths.binDir})`);
      logInfo(`2. Rode: ${launcherName}`);
      logInfo('3. Dentro do Claude Code, /model escolhe a faixa (haiku/sonnet/opus)');
      if (paths.isWindows) {
        logInfo('');
        logInfo('ℹ️ O comando "claude" normal continua indo direto para a Anthropic.');
      }

      const check = spawnSync(binary.path, ['--version'], {
        encoding: 'utf8',
        shell: paths.isWindows,
      });
      if (!check.error && check.status === 0) {
        logSuccess(`✅ Validação: claude --version respondeu ${String(check.stdout).trim()}`);
      } else {
        logWarn('⚠️ Não foi possível validar com "claude --version" (segue o launcher mesmo assim).');
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logError(`❌ ${message}`);
      process.exitCode = 1;
    }
  });
