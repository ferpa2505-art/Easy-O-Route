import { Command } from 'commander';
import {
  logError,
  logInfo,
  logItem,
  logList,
  logSection,
  logSuccess,
  logTable,
  logTitle,
  logWarn,
} from '../utils/logger';
import { OMNIROUTE } from '../utils/constants';
import { getPlatformPaths } from '../utils/platform';
import {
  OmnirouteApiClient,
  buildPricingPayload,
  filterModelsSince,
  isFailClosedPolicy,
  resolveGatewayKey,
} from '../utils/omnirouteApi';

const confirm = async (question: string): Promise<boolean> => {
  const readline = await import('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(`${question} [s/N] `, resolve);
    });
    return /^s(im)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
};

const formatLastSeen = (lastSeenAt: string | null): string => {
  if (!lastSeenAt) {
    return '-';
  }
  const date = new Date(lastSeenAt);
  if (Number.isNaN(date.getTime())) {
    return lastSeenAt;
  }
  return date.toLocaleString('pt-BR');
};

interface PricesOptions {
  list?: boolean;
  fillZero?: boolean;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
  since?: string;
  keyFile?: string;
}

export const pricesCommand = new Command('prices')
  .description('Listar e zerar o preço dos modelos com uso recente mas sem preço configurado')
  .option('-l, --list', 'Listar os modelos sem preço (padrão)')
  .option('-z, --fill-zero', 'Gravar preço zero (input/output) para os modelos listados')
  .option('-d, --dry-run', 'Mostrar o payload do PATCH sem enviar nada')
  .option('-y, --yes', 'Não pedir confirmação ao gravar')
  .option('--json', 'Saída em JSON (para scripts)')
  .option('--since <dias>', 'Considerar apenas modelos vistos nos últimos N dias')
  .option('--key-file <arquivo>', 'Arquivo com a chave do gateway (padrão: primeira *.key em ~/.omniroute)')
  .action(async (options: PricesOptions) => {
    const json = options.json === true;

    try {
      const paths = getPlatformPaths();
      const { key, source } = resolveGatewayKey({
        keyFile: options.keyFile,
        omnirouteDir: paths.omnirouteDir,
      });
      const client = new OmnirouteApiClient({ key });

      const since = options.since === undefined ? undefined : Number(options.since);
      if (options.since !== undefined && (!Number.isFinite(since) || (since as number) < 0)) {
        logError(`❌ --since inválido: "${options.since}". Use um número de dias.`);
        process.exitCode = 1;
        return;
      }

      const report = await client.getUnpricedUsage();
      const models = filterModelsSince(report.models, since);

      if (options.fillZero) {
        if (models.length === 0) {
          if (json) {
            console.log(JSON.stringify({ action: 'fill-zero', updated: 0, remaining: 0 }, null, 2));
          } else {
            logSuccess('✅ Nenhum modelo sem preço: nada a fazer.');
          }
          return;
        }

        const payload = buildPricingPayload(models);

        if (options.dryRun) {
          if (json) {
            console.log(JSON.stringify({ action: 'dry-run', payload }, null, 2));
          } else {
            logTitle('🧪 Dry-run: payload que seria enviado (PATCH /api/pricing)');
            console.log(JSON.stringify(payload, null, 2));
            logInfo('');
            logInfo(`Nada foi gravado. ${models.length} modelo(s) seriam zerados.`);
          }
          return;
        }

        if (!json) {
          logSection(`💰 Zerando preço de ${models.length} modelo(s)`);
          logWarn('⚠️ Isso marca o custo desses modelos como ZERO (USD por 1M tokens).');
          logInfo('   Use quando a cobrança é por assinatura ou o provedor é gratuito,');
          logInfo('   e você não quer que o painel sinalize "sem preço configurado".');
          if (isFailClosedPolicy(report.policy)) {
            logWarn(
              '⚠️ A política atual é fail_closed: modelos sem preço bloqueiam os limites de gasto.'
            );
          }
          logInfo('');
        }

        if (!options.yes && !json && process.stdin.isTTY) {
          const confirmed = await confirm('Gravar preço zero para esses modelos?');
          if (!confirmed) {
            logInfo('Operação cancelada. Nada foi gravado.');
            return;
          }
        } else if (!options.yes && !json && !process.stdin.isTTY) {
          logWarn('⚠️ Entrada não interativa: use --yes para gravar sem confirmação.');
          return;
        }

        await client.patchPricing(payload);

        // Releitura: a prova de que o contador zerou.
        const after = await client.getUnpricedUsage();
        if (json) {
          console.log(
            JSON.stringify(
              { action: 'fill-zero', updated: models.length, remaining: after.models.length },
              null,
              2
            )
          );
          return;
        }

        logSuccess(`✅ PATCH aplicado em ${models.length} modelo(s).`);
        if (after.models.length === 0) {
          logSuccess('✅ Releitura: 0 modelos sem preço restantes.');
        } else {
          logWarn(`⚠️ Releitura: ainda há ${after.models.length} modelo(s) sem preço.`);
          logList(
            after.models.map((model) => `${model.provider}/${model.model}`),
            'Modelos restantes'
          );
        }
        return;
      }

      // Default (and --list): report only.
      if (json) {
        console.log(
          JSON.stringify(
            {
              policy: report.policy,
              sinceIso: report.sinceIso,
              limitedApiKeysAffected: report.limitedApiKeysAffected,
              count: models.length,
              models,
            },
            null,
            2
          )
        );
        return;
      }

      logTitle('💰 Modelos com uso recente e sem preço');
      logItem('Gateway', OMNIROUTE.LOCAL_URL);
      logItem('Chave usada', source === 'OMNIROUTE_API_KEY' ? 'variável OMNIROUTE_API_KEY' : source);
      logItem('Política de preço', report.policy);
      if (report.sinceIso) {
        logItem('Janela do relatório', formatLastSeen(report.sinceIso));
      }
      logItem('Chaves afetadas por limite', report.limitedApiKeysAffected);

      if (models.length === 0) {
        logSuccess('✅ Nenhum modelo sem preço configurado.');
        return;
      }

      logInfo('');
      logTable(
        ['Provedor', 'Modelo', 'Requests', 'Último uso'],
        models.map((model) => [
          model.provider,
          model.model,
          String(model.requests),
          formatLastSeen(model.lastSeenAt),
        ])
      );

      logInfo('');
      if (isFailClosedPolicy(report.policy)) {
        logWarn(
          '⚠️ Política fail_closed: enquanto não houver preço, esses modelos bloqueiam os limites de gasto.'
        );
      }
      logInfo(`💡 Para zerar o contador: easy-o-route prices --fill-zero --dry-run`);
      logInfo(`💡 Depois: easy-o-route prices --fill-zero --yes`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (json) {
        console.log(JSON.stringify({ error: message }, null, 2));
      } else {
        logError(`❌ ${message}`);
        logInfo('💡 Verifique se o gateway está no ar: curl http://localhost:20128/api/health');
      }
      process.exitCode = 1;
    }
  });
