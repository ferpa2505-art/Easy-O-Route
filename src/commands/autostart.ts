import fs from 'fs';
import { Command } from 'commander';
import {
  logError,
  logInfo,
  logItem,
  logSection,
  logSuccess,
  logTitle,
  logWarn,
} from '../utils/logger';
import { OMNIROUTE } from '../utils/constants';
import { getPlatformPaths } from '../utils/platform';
import {
  detectTrayProcess,
  disableAutostart,
  enableAutostart,
  inspectAutostart,
  resolveNodeBinary,
  resolveOmnirouteCli,
} from '../utils/autostart';

const ACTIONS = ['enable', 'disable', 'status'] as const;
type AutostartAction = (typeof ACTIONS)[number];

const healthOk = async (): Promise<boolean | null> => {
  try {
    const response = await fetch(`${OMNIROUTE.LOCAL_URL}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.status === 200;
  } catch {
    return null;
  }
};

const showStatus = async (): Promise<void> => {
  const paths = getPlatformPaths();
  const status = inspectAutostart(paths);

  logTitle('⚙️ Início automático do OmniRoute');
  logItem('Mecanismo', status.mechanism);
  logItem('Registro no logon', status.registrationPath ?? 'não suportado neste sistema');
  logItem('Registro existe', status.registrationExists);
  logItem('Launcher próprio', status.bootScriptPath);
  logItem('Launcher existe', fs.existsSync(status.bootScriptPath));
  logItem('Log', status.logPath);
  logItem('Última linha de boot', status.lastBootLine ?? 'nenhum boot registrado');
  logItem('Última linha do log', status.lastLogLine ?? 'log vazio ou inexistente');

  const tray = detectTrayProcess(paths.platform);
  logItem('Processo com --tray', tray === null ? 'não foi possível verificar' : tray);

  const healthy = await healthOk();
  logItem('Gateway /api/health', healthy === null ? 'sem resposta' : healthy ? 'HTTP 200' : 'resposta != 200');

  logInfo('');
  if (!status.registrationExists) {
    logWarn('⚠️ O início automático não está registrado para o seu usuário.');
    logInfo('💡 Habilite com: easy-o-route autostart enable');
    return;
  }

  if (status.lastBootLine) {
    logSuccess('✅ Há registro de boot no log (o launcher já rodou pelo menos uma vez).');
  } else {
    logWarn('⚠️ O registro existe mas o log não tem nenhum boot: o launcher ainda não rodou.');
    logInfo(`💡 Faça logoff/login ou rode manualmente: ${status.bootScriptPath}`);
  }
};

export const autostartCommand = new Command('autostart')
  .description('Configurar o início automático do OmniRoute de um jeito confiável (com log)')
  .argument('[acao]', `Uma das ações: ${ACTIONS.join('|')}`, 'status')
  .action(async (acao: string) => {
    const action = acao.toLowerCase() as AutostartAction;
    if (!ACTIONS.includes(action)) {
      logError(`❌ Ação inválida: "${acao}". Use ${ACTIONS.join(', ')}.`);
      process.exitCode = 1;
      return;
    }

    try {
      const paths = getPlatformPaths();

      if (action === 'status') {
        await showStatus();
        return;
      }

      if (action === 'disable') {
        logSection('🧹 Desativando início automático');
        const result = disableAutostart(paths);
        if (result.removed.length === 0) {
          logInfo('Nada para remover: já estava desativado.');
        } else {
          result.removed.forEach((filePath) => logSuccess(`✅ Removido: ${filePath}`));
        }
        logItem('omniroute autostart disable', result.omnirouteDisabled);
        result.warnings.forEach((warning) => logWarn(`⚠️ ${warning}`));
        logInfo('');
        logInfo('ℹ️ O log de boots anteriores foi mantido em ' + paths.autostartLog);
        return;
      }

      // enable
      logSection('⚙️ Habilitando início automático');

      const omnirouteCli = resolveOmnirouteCli({
        homeDir: paths.homeDir,
        appData: process.env.APPDATA,
        platform: paths.platform,
      });
      if (!omnirouteCli) {
        logError('❌ CLI do OmniRoute (omniroute.mjs) não encontrado.');
        logInfo('💡 Instale primeiro: npm install -g omniroute');
        process.exitCode = 1;
        return;
      }

      const result = enableAutostart(paths, {
        nodeBinary: resolveNodeBinary(),
        omnirouteCli,
      });

      logSuccess(`✅ Launcher gravado: ${result.bootScriptPath}`);
      logItem('Registro no logon', result.registrationPath ?? 'não suportado');
      logItem('Log', result.logPath);
      if (result.backups.length > 0) {
        logInfo(`Backups criados: ${result.backups.join(', ')}`);
      }

      logInfo('');
      logWarn('⚠️ Aviso importante:');
      result.warnings.forEach((warning) => logWarn(`   ${warning}`));

      logInfo('');
      logInfo('Próximos passos:');
      logInfo('1. Faça logoff/login (ou rode o launcher manualmente) para testar');
      logInfo('2. Confira o log: easy-o-route autostart status');
      logInfo(`3. Painel: ${OMNIROUTE.LOCAL_URL}`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logError(`❌ ${message}`);
      process.exitCode = 1;
    }
  });
