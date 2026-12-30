import { spawnSync } from 'child_process';
import { Command } from 'commander';
import { logError, logInfo, logItem, logSuccess, logTitle, logWarn } from '../utils/logger';
import { OMNIROUTE } from '../utils/constants';
import { getPlatformPaths } from '../utils/platform';

export const OPEN_ROUTES = {
  dashboard: '',
  providers: '/providers',
  pricing: '/pricing',
  settings: '/settings',
} as const;

export type OpenRoute = keyof typeof OPEN_ROUTES;

const isOpenRoute = (value: string): value is OpenRoute =>
  Object.prototype.hasOwnProperty.call(OPEN_ROUTES, value);

export const buildOpenUrl = (route: OpenRoute, baseUrl: string = OMNIROUTE.LOCAL_URL): string =>
  `${baseUrl.replace(/\/+$/, '')}${OPEN_ROUTES[route]}`;

const openInBrowser = (url: string, platform: NodeJS.Platform): boolean => {
  const command =
    platform === 'win32'
      ? { file: 'cmd', args: ['/c', 'start', '', url] }
      : platform === 'darwin'
        ? { file: 'open', args: [url] }
        : { file: 'xdg-open', args: [url] };

  const result = spawnSync(command.file, command.args, { stdio: 'ignore' });
  return !result.error && result.status === 0;
};

const gatewayIsUp = async (): Promise<boolean> => {
  try {
    const response = await fetch(`${OMNIROUTE.LOCAL_URL}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
};

export const openCommand = new Command('open')
  .description('Abrir o painel do OmniRoute (ou uma rota específica) no navegador padrão')
  .argument('[rota]', `Uma de: ${Object.keys(OPEN_ROUTES).join('|')}`, 'dashboard')
  .action(async (rota: string) => {
    try {
      if (!isOpenRoute(rota)) {
        logError(`❌ Rota inválida: "${rota}". Use ${Object.keys(OPEN_ROUTES).join(', ')}.`);
        process.exitCode = 1;
        return;
      }

      const paths = getPlatformPaths();
      const url = buildOpenUrl(rota);

      logTitle('🌐 Abrindo o painel do OmniRoute');
      logItem('URL', url);

      const up = await gatewayIsUp();
      if (!up) {
        logWarn('⚠️ O gateway não respondeu em /api/health. Abrindo mesmo assim.');
        logInfo('💡 Suba o gateway com: omniroute serve --tray');
        logInfo('💡 Ou habilite o início automático: easy-o-route autostart enable');
      }

      const opened = openInBrowser(url, paths.platform);
      if (opened) {
        logSuccess('✅ Comando de abertura enviado ao navegador padrão.');
      } else {
        logWarn('⚠️ Não consegui abrir o navegador automaticamente. Abra a URL acima.');
      }

      if (paths.isWindows) {
        logInfo('');
        logInfo('ℹ️ Se você instalou o OmniRoute como PWA no Chrome/Edge, a URL abre na');
        logInfo('   janela própria do app em vez de uma aba nova.');
      }

      if (rota === 'settings') {
        logInfo('');
        logInfo('💡 Paleta de cores: Configurações → Aparência → Paleta de cores');
        logInfo('   • editions = cobre/papel');
        logInfo('   • classic  = verde-lima');
        logInfo('');
        logInfo('💡 Mapa de topologia: a aba "Automático" mostra só os nós com tráfego;');
        logInfo('   "Ligado" mostra a teia completa; o botão ⛶ ajusta o mapa à tela.');
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logError(`❌ ${message}`);
      process.exitCode = 1;
    }
  });
