import { Command } from 'commander';
import { execSync, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  logInfo,
  logSuccess,
  logError,
  logWarn,
  logTitle,
  logSection,
  logItem,
  logList,
} from '../utils/logger';
import {
  SUGGESTED_ECONOMIC_COMBO,
  getMissingFreeProviders,
} from '../utils/freeProviders';
import { OMNIROUTE } from '../utils/constants';
import { PlatformPaths, getPlatformPaths } from '../utils/platform';
import {
  AutostartMechanism,
  detectTrayProcess,
  enableAutostart,
  inspectAutostart,
  resolveNodeBinary,
  resolveOmnirouteCli,
} from '../utils/autostart';
import {
  buildUnixLauncher,
  buildWindowsLauncher,
  defaultLauncherName,
  findClaudeLaunchers,
  resolveClaudeBinary,
  resolveLauncherKeyFile,
  writeLauncher,
} from '../utils/claudeEnv';
import { OmnirouteApiClient, isFailClosedPolicy, resolveGatewayKey } from '../utils/omnirouteApi';

const MECHANISM_LABELS: Record<AutostartMechanism, string> = {
  'startup-vbs': 'atalho VBS na pasta Startup do Windows',
  'xdg-desktop': 'entrada .desktop em ~/.config/autostart',
  none: 'não suportado neste sistema',
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

interface CheckIssue {
  type: 'error' | 'warn' | 'info';
  message: string;
  fix?: string;
  // Preferred over `fix` when the correction can be done in-process: no shell
  // quoting, no dependency on the CLI being on PATH.
  action?: () => void;
  // Printed by --fix, never executed. Used for prices --fill-zero.
  manual?: boolean;
}

const BOOT_STALE_MS = 7 * 24 * 60 * 60 * 1000;

const createDefaultClaudeLauncher = (paths: PlatformPaths): string => {
  const launcherName = defaultLauncherName('economico');
  const launcherPath = path.join(paths.binDir, paths.isWindows ? `${launcherName}.cmd` : launcherName);
  const keyFile = resolveLauncherKeyFile({ omnirouteDir: paths.omnirouteDir }).path;
  const binary = resolveClaudeBinary({
    homeDir: paths.homeDir,
    appData: process.env.APPDATA,
    platform: paths.platform,
  });
  const content = paths.isWindows
    ? buildWindowsLauncher({
        combo: 'economico',
        keyFile,
        claudeBinary: binary.path,
        homeDir: paths.homeDir,
        name: launcherName,
      })
    : buildUnixLauncher({
        combo: 'economico',
        keyFile,
        claudeBinary: binary.path,
        homeDir: paths.homeDir,
        name: launcherName,
      });

  const written = writeLauncher(launcherPath, content);
  if (!written.written) {
    throw new Error(`Launcher já existe: ${launcherPath}. Use easy-o-route claude --force.`);
  }
  if (!paths.isWindows) {
    fs.chmodSync(launcherPath, 0o755);
  }
  return launcherPath;
};

export const checkCommand = new Command('check')
  .description('Verificar configuração do OmniRoute e sugerir melhorias')
  .option('-f, --fix', 'Tentar corrigir problemas automaticamente')
  .option('-v, --verbose', 'Exibir informações detalhadas')
  .action(async (options) => {
    try {
      logTitle('🔍 Verificação Completa do OmniRoute');

      // Track issues
      const issues: CheckIssue[] = [];
      const suggestions: string[] = [];
      const platformPaths = getPlatformPaths();

      // 1. Check if OmniRoute is installed
      logSection('1. Verificando Instalação do OmniRoute');
      
      try {
        const version = execSync('omniroute --version').toString().trim();
        logItem('Versão do OmniRoute', version);
        
        // Compare with the version this tool was tested against
        if (version.includes(OMNIROUTE.VERSION)) {
          logSuccess(`✅ OmniRoute está na versão testada (${OMNIROUTE.VERSION})`);
        } else {
          issues.push({
            type: 'warn',
            message: `OmniRoute ${version} difere da versão testada pelo Easy-O-Route (${OMNIROUTE.VERSION})`,
            fix: 'npm install -g omniroute'
          });
        }
      } catch {
        issues.push({
          type: 'error',
          message: 'OmniRoute não está instalado',
          fix: 'npm install -g omniroute'
        });
      }

      // 2. Check if OmniRoute is running
      logSection('2. Verificando se o OmniRoute está rodando');
      
      try {
        // Check if port 20128 is listening
        const netstatOutput = execSync('netstat -ano | findstr 20128 | findstr LISTENING 2>&1', { stdio: 'pipe' }).toString();
        if (netstatOutput.includes('LISTENING')) {
          logSuccess('✅ OmniRoute está rodando!');
        } else {
          throw new Error('Port not listening');
        }
      } catch {
        try {
          // Try to check using omniroute status command
          execSync('omniroute status 2>&1', { stdio: 'pipe' });
          logSuccess('✅ OmniRoute está rodando!');
        } catch {
          issues.push({
            type: 'warn',
            message: 'OmniRoute não está rodando ou não está acessível',
            fix: 'omniroute'
          });
        }
      }

      // 3. Check Node.js version
      logSection('3. Verificando Ambiente');
      
      try {
        const nodeVersion = execSync('node --version').toString().trim();
        const npmVersion = execSync('npm --version').toString().trim();
        
        logItem('Node.js', nodeVersion);
        logItem('npm', npmVersion);
        
        if (!nodeVersion.startsWith('v24') && !nodeVersion.startsWith('v22')) {
          issues.push({
            type: 'warn',
            message: `Node.js ${nodeVersion} - Recomendado: v24.x ou v22.x`,
            fix: 'Instale Node.js LTS em nodejs.org'
          });
        }
      } catch (error: any) {
        issues.push({
          type: 'error',
          message: 'Node.js não encontrado',
          fix: 'Instale Node.js em nodejs.org'
        });
      }

      // 4. Check providers
      logSection('4. Verificando Provedores Conectados');
      
      let connectedProviders: string[] = [];
      
      // Suggest free providers
      suggestions.push('💡 Provedores gratuitos recomendados:');
      suggestions.push('   • Groq: Alta velocidade, modelos gratuitos (llama-3.1-8b-instant)');
      suggestions.push('   • Mistral: Bom custo-benefício (mistral-tiny, mistral-small)');
      suggestions.push('   • OpenRouter: Acesso a múltiplos provedores');
      suggestions.push('   • Together: Centenas de modelos de código aberto');
      suggestions.push('   • Fireworks: Modelos otimizados');
      suggestions.push('');
      suggestions.push('💡 Use: easy-o-route providers --setup-guide para ver instruções detalhadas');
      suggestions.push('💡 Use: easy-o-route providers --recommended para ver a lista completa');
      
      // Try to list providers
      try {
        // Use spawnSync with full path to npx
        // Fixed command string (no user input), so shell use is safe here
        const result = spawnSync('npx omniroute providers list --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: true });
        const providersOutput = result.stdout || result.stderr || '';
        
        if (providersOutput && providersOutput.trim()) {
          // Remove any ANSI escape codes
          // eslint-disable-next-line no-control-regex
          const noAnsi = providersOutput.replace(/\u001b\[[0-9;]*m/g, '');
          // Find JSON in the output (starts with {)
          const jsonMatch = noAnsi.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const providers = JSON.parse(jsonMatch[0]);
            
            if (providers && providers.providers && providers.providers.length > 0) {
              const providersList = providers.providers;
              connectedProviders = providersList.map((p: any) => p.name || p.provider || p.id);
              logItem('Provedores conectados', `${providersList.length} provedores`);
              
              // Check for recommended providers
              const providerNames = connectedProviders.join(', ');
              logInfo(`Provedores: ${providerNames}`);
              
              // Suggest more providers if less than 3
              if (providersList.length < 3) {
                logWarn('⚠️ Recomendamos conectar pelo menos 3 provedores para melhor fallback');
              } else {
                logSuccess('✅ você tem uma boa quantidade de provedores conectados!');
              }
              
              // Check for paid providers
              const paidProviders = ['anthropic', 'deepseek'];
              const hasPaid = connectedProviders.some(p => 
                paidProviders.some(paid => p.toLowerCase().includes(paid))
              );
              
              if (!hasPaid) {
                logInfo('ℹ️ Considere adicionar um provedor pago (DeepSeek) como última reserva');
              }
              
              // Check for free providers and suggest missing ones
              const missingFreeProviders = getMissingFreeProviders(connectedProviders);
              if (missingFreeProviders.length > 0) {
                const missingNames = missingFreeProviders.map(p => p.displayName).join(', ');
                logInfo(`ℹ️ Adicione provedores gratuitos: ${missingNames.substring(0, 60)}${missingNames.length > 60 ? '...' : ''}`);
              } else {
                logSuccess('✅ Todos os provedores gratuitos recomendados estão conectados!');
              }
            } else {
              logWarn('⚠️ Nenhum provedor conectado');
              logInfo('ℹ️ Conecte provedores no painel: http://localhost:20128');
            }
          }
        }
      } catch (error: any) {
        // If we can't list providers, just show the suggestions
        logWarn('⚠️ Não foi possível listar provedores (verifique se o OmniRoute está rodando)');
      }

      // 5. Check combos
      logSection('5. Verificando Combos');
      
      // Suggest combo
      suggestions.push(`💡 Crie um combo "${SUGGESTED_ECONOMIC_COMBO.name}" para economia de tokens`);
      suggestions.push('   Provedores sugeridos: Groq, Mistral, OpenRouter, Together');
      suggestions.push('   Acesse: http://localhost:20128 → Combos → Novo Combo');
      suggestions.push('');
      
      // Try to list combos
      try {
        // Use spawnSync with full path to npx
        // Fixed command string (no user input), so shell use is safe here
        const result = spawnSync('npx omniroute combo list --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: true });
        const combosOutput = result.stdout || result.stderr || '';
        
        if (combosOutput && combosOutput.trim()) {
          // Remove any ANSI escape codes
          // eslint-disable-next-line no-control-regex
          const noAnsi = combosOutput.replace(/\u001b\[[0-9;]*m/g, '');
          // Find JSON in the output (starts with {)
          const jsonMatch = noAnsi.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const combosData = JSON.parse(jsonMatch[0]);
            const combos = combosData.combos || combosData;
            
            if (Array.isArray(combos) && combos.length > 0) {
              logItem('Combos configurados', `${combos.length} combos`);
              combos.forEach((combo: any) => {
                logInfo(`- ${combo.name || combo.id}: ${combo.models?.length || 0} modelos`);
              });
              
              // Suggest economico combo
              const hasEconomico = combos.some((c: any) => (c.name || c.id).toLowerCase().includes('economico'));
              if (!hasEconomico && connectedProviders.length >= 3) {
                logInfo(`ℹ️ Sugestão: Crie um combo "${SUGGESTED_ECONOMIC_COMBO.name}" com seus provedores`);
              } else {
                logSuccess('✅ Você já tem combos configurados!');
              }
            } else {
              logWarn('⚠️ Nenhum combo configurado');
              logInfo('ℹ️ Crie um combo no painel: http://localhost:20128');
            }
          }
        }
      } catch (error: any) {
        // If we can't list combos, just show the suggestions
        logWarn('⚠️ Não foi possível listar combos (verifique se o OmniRoute está rodando)');
      }

      // 6. Check if autostart is enabled
      logSection('6. Verificando Início Automático');
      
      try {
        const autostartStatus = execSync('omniroute autostart status').toString();
        logInfo(autostartStatus.trim());
        
        if (autostartStatus.includes('disabled')) {
          issues.push({
            type: 'warn',
            message: 'Início automático nativo do OmniRoute desativado',
            fix: 'easy-o-route autostart enable',
            manual: true,
          });
        }
      } catch {
        logWarn('⚠️ Não foi possível verificar início automático');
      }

      // 7. Check doctor
      logSection('7. Executando omniroute doctor');
      
      try {
        const doctorOutput = execSync('omniroute doctor').toString();
        logInfo('--- Output do omniroute doctor ---');
        console.log(doctorOutput);
        logInfo('-----------------------------------');
        
        // Parse doctor output for issues
        const doctorLines = doctorOutput.split('\n');
        doctorLines.forEach(line => {
          if (line.includes('ERROR') || line.includes('FAIL')) {
            issues.push({
              type: 'error',
              message: line.trim(),
              fix: 'omniroute doctor'
            });
          } else if (line.includes('WARN')) {
            issues.push({
              type: 'warn',
              message: line.trim(),
              fix: 'omniroute doctor'
            });
          }
        });
      } catch (error: any) {
        logWarn('⚠️ Não foi possível executar omniroute doctor');
      }

      // 8. Models with recent usage and no price. Never auto-filled.
      logSection('8. Modelos sem preço');
      try {
        const resolved = resolveGatewayKey({
          omnirouteDir: platformPaths.omnirouteDir,
          env: process.env,
        });
        const client = new OmnirouteApiClient({ key: resolved.key, baseUrl: OMNIROUTE.LOCAL_URL });
        const report = await client.getUnpricedUsage();
        logItem('Política de preço', report.policy || 'desconhecida');
        logItem('Modelos sem preço', String(report.models.length));
        logItem('Chave lida de', resolved.source);

        if (options.verbose) {
          for (const model of report.models) {
            logInfo(`- ${model.provider}/${model.model}: ${model.requests} pedidos, visto em ${model.lastSeenAt ?? 'n/d'}`);
          }
        }

        if (report.models.length > 0) {
          if (isFailClosedPolicy(report.policy)) {
            logWarn('⚠️ Política fail_closed: modelo sem preço pode bloquear chaves com limite de gasto.');
          }
          issues.push({
            type: 'warn',
            message: `${report.models.length} modelo(s) com uso recente e sem preço`,
            fix: 'easy-o-route prices --fill-zero',
            manual: true,
          });
          suggestions.push('💡 easy-o-route prices --list mostra os modelos; --fill-zero pede confirmação.');
        } else {
          logSuccess('✅ Nenhum modelo recente sem preço.');
        }
      } catch (error: unknown) {
        logWarn(`⚠️ Não foi possível consultar modelos sem preço: ${errorMessage(error)}`);
      }

      // 9. Our autostart registration (VBS / desktop file) and boot log.
      logSection('9. Início automático (easy-o-route)');
      try {
        const autostart = inspectAutostart(platformPaths);
        const bootScriptExists = fs.existsSync(autostart.bootScriptPath);
        logItem('Mecanismo', MECHANISM_LABELS[autostart.mechanism]);
        logItem('Registro', autostart.registrationPath ?? 'n/d');
        logItem('Registro presente', autostart.registrationExists ? 'sim' : 'não');
        logItem('Script de boot', autostart.bootScriptPath);
        logItem('Script presente', bootScriptExists ? 'sim' : 'não');
        logItem('Último boot', autostart.lastBootLine ?? 'nenhum');

        if (autostart.mechanism === 'none') {
          logWarn('⚠️ Este sistema não tem pasta de autostart conhecida.');
        } else if (!autostart.registrationExists || !bootScriptExists) {
          issues.push({
            type: 'warn',
            message: bootScriptExists
              ? 'Início automático do easy-o-route não está registrado'
              : 'O script de boot do easy-o-route não está instalado (o atalho de logon pode ser o do OmniRoute)',
            fix: 'easy-o-route autostart enable',
            action: () => {
              const cli = resolveOmnirouteCli({
                homeDir: platformPaths.homeDir,
                appData: process.env.APPDATA,
                platform: platformPaths.platform,
              });
              if (!cli) {
                throw new Error('CLI do OmniRoute não encontrado. Rode "npm install -g omniroute".');
              }
              const enabled = enableAutostart(platformPaths, {
                nodeBinary: resolveNodeBinary(),
                omnirouteCli: cli,
                baseUrl: OMNIROUTE.LOCAL_URL,
              });
              logItem('Registro criado', enabled.registrationPath ?? 'n/d');
              for (const warning of enabled.warnings) {
                logWarn(`⚠️ ${warning}`);
              }
            },
          });
        } else if (!autostart.lastBootLine) {
          issues.push({
            type: 'info',
            message: 'Autostart registrado, mas o log ainda não tem uma linha de boot',
            fix: `Confira ${autostart.logPath} no próximo logon`,
            manual: true,
          });
        } else if (fs.existsSync(autostart.logPath)) {
          const ageMs = Date.now() - fs.statSync(autostart.logPath).mtimeMs;
          if (ageMs > BOOT_STALE_MS) {
            issues.push({
              type: 'warn',
              message: 'O log de boot do autostart está parado há mais de 7 dias',
              fix: `Abra ${autostart.logPath} e confira a última linha ===== exit`,
              manual: true,
            });
          } else {
            logSuccess('✅ Autostart registrado e com boot recente no log.');
          }
        }
      } catch (error: unknown) {
        logWarn(`⚠️ Não foi possível inspecionar o autostart: ${errorMessage(error)}`);
      }

      // 10. Claude Code launchers that talk to the local gateway.
      logSection('10. Launchers do Claude Code');
      try {
        const launchers = findClaudeLaunchers(platformPaths.binDir);
        const local = launchers.filter((launcher) => launcher.pointsToLocalGateway);
        logItem('Launchers em', platformPaths.binDir);
        logItem('Encontrados', String(launchers.length));
        logItem('Apontam para o gateway local', String(local.length));

        if (launchers.length === 0) {
          issues.push({
            type: 'warn',
            message: 'Nenhum launcher claude-* para o OmniRoute',
            fix: 'easy-o-route claude',
            action: () => {
              const created = createDefaultClaudeLauncher(platformPaths);
              logItem('Launcher criado', created);
            },
          });
        } else if (local.length === 0) {
          issues.push({
            type: 'warn',
            message: 'Há launchers claude-*, mas nenhum aponta para localhost:20128',
            fix: 'easy-o-route claude --print',
            manual: true,
          });
        } else {
          const runtime = local.filter((launcher) => launcher.readsKeyAtRuntime);
          if (runtime.length === 0) {
            logWarn('⚠️ Algum launcher local pode ter a chave embutida. Prefira easy-o-route claude.');
          }
          logSuccess('✅ Há launcher do Claude Code apontando para o gateway local.');
        }
      } catch (error: unknown) {
        logWarn(`⚠️ Não foi possível listar launchers: ${errorMessage(error)}`);
      }

      // 11. Tray worker. Starting another serve from --fix is not safe.
      logSection('11. Bandeja do OmniRoute');
      const tray = detectTrayProcess(platformPaths.platform);
      if (tray === true) {
        logSuccess('✅ Processo com --tray em execução.');
      } else if (tray === false) {
        issues.push({
          type: 'warn',
          message: 'Nenhum processo do OmniRoute com --tray',
          fix: 'omniroute serve --tray',
          manual: true,
        });
      } else {
        logWarn('⚠️ Não foi possível detectar o processo da bandeja.');
      }

      // Display issues
      logSection('📋 Resumo da Verificação');
      
      const errors = issues.filter(i => i.type === 'error');
      const warns = issues.filter(i => i.type === 'warn');
      const infos = issues.filter(i => i.type === 'info');
      
      if (errors.length > 0) {
        logList(errors.map(i => `❌ ERRO: ${i.message}`), `❌ ERROS (${errors.length})`);
      }
      
      if (warns.length > 0) {
        logList(warns.map(i => `⚠️ AVISO: ${i.message}`), `⚠️ AVISOS (${warns.length})`);
      }

      if (infos.length > 0) {
        logList(infos.map(i => `ℹ️ ${i.message}`), `ℹ️ INFORMAÇÕES (${infos.length})`);
      }
      
      if (suggestions.length > 0) {
        logList(suggestions, '💡 SUGESTÕES');
      }
      
      if (errors.length === 0 && warns.length === 0 && suggestions.length === 0) {
        logSuccess('✅ Tudo está perfeito! Nenhum problema encontrado.');
      }

      // Fix issues if requested
      if (options.fix && issues.length > 0) {
        logSection('🔧 Tentando corrigir problemas...');
        
        for (const issue of issues) {
          if (issue.action) {
            logInfo(`Corrigindo: ${issue.message}`);
            try {
              issue.action();
              logSuccess(`✅ Corrigido: ${issue.message}`);
            } catch (fixError: unknown) {
              logError(`❌ Falha ao corrigir: ${issue.message} - ${errorMessage(fixError)}`);
            }
            continue;
          }
          if (issue.manual) {
            logInfo(`Correção manual (não executada): ${issue.message}`);
            if (issue.fix) {
              logInfo(`   ${issue.fix}`);
            }
            continue;
          }
          if (issue.fix) {
            logInfo(`Corrigindo: ${issue.message}`);
            try {
              execSync(issue.fix, { stdio: 'inherit' });
              logSuccess(`✅ Corrigido: ${issue.message}`);
            } catch (fixError: unknown) {
              logError(`❌ Falha ao corrigir: ${issue.message} - ${errorMessage(fixError)}`);
            }
          }
        }
      }

      logSection('✅ Verificação Concluída');
      
    } catch (error: any) {
      logError(`❌ Erro ao verificar configuração: ${error.message}`);
      process.exit(1);
    }
  });
