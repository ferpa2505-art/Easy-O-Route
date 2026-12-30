# Capítulo 6 — Claude Code via OmniRoute

O Claude Code fala com a Anthropic por padrão. Para ele usar os combos do OmniRoute (gratuitos na frente, pagos só no fim), o Easy-O-Route gera um launcher separado. O comando `claude` global não é alterado.

## O que o launcher faz

Na hora de abrir, o script:

1. Lê a chave do gateway de um arquivo de uma linha (`~/.omniroute/*.key`). A chave **não** fica dentro do script.
2. Exporta as variáveis abaixo e executa o binário do Claude Code, repassando os argumentos.

| Variável | Valor |
|----------|--------|
| `ANTHROPIC_BASE_URL` | `http://localhost:20128` |
| `ANTHROPIC_AUTH_TOKEN` | conteúdo do arquivo de chave |
| `ANTHROPIC_API_KEY` | vazio, para não conflitar com o token |
| `ANTHROPIC_MODEL` | `combo/<combo>` escolhido |
| `ANTHROPIC_DEFAULT_HAIKU_MODEL` | faixa haiku (veja a tabela) |
| `ANTHROPIC_DEFAULT_SONNET_MODEL` | faixa sonnet |
| `ANTHROPIC_DEFAULT_OPUS_MODEL` | faixa opus |
| `ANTHROPIC_SMALL_FAST_MODEL` | mesma faixa do haiku |
| `CLAUDE_CODE_SUBAGENT_MODEL` | mesma faixa do haiku |
| `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | `100000` (modelos grátis têm janela menor, ~131k) |
| `CLAUDE_CODE_AUTO_MODE_SERVER` | `0` (o OmniRoute não repassa os checks do auto mode; sem isso o Claude Code diz que a sessão não é elegível) |

## Faixas (`/model`)

Com o mapa ligado (padrão):

| Faixa no Claude Code | Combo no OmniRoute |
|----------------------|--------------------|
| haiku | `combo/rapido` |
| sonnet | `combo/economico` |
| opus | `combo/melhores` |

`--no-tier-map` faz todas as variáveis apontarem para o mesmo combo.

## Comandos

```bash
# Arquivo de chave: uma linha, sem aspas, em %USERPROFILE%\.omniroute\claude-eco.key
easy-o-route claude
easy-o-route claude --print
easy-o-route claude --combo rapido --name rapido
easy-o-route claude --no-tier-map --force
```

- Windows: `%USERPROFILE%\.local\bin\claude-eco.cmd` (só ASCII; o `cmd` lê em codepage OEM).
- macOS/Linux: `~/.local/bin/claude-eco`, com permissão de execução.
- Sem `--force`, um arquivo existente não é sobrescrito. Com `--force`, o anterior vira `.bak`.
- Abra um terminal novo para o PATH incluir `~/.local/bin`, depois rode `claude-eco`.

## Preços que o painel não conhece

O banner *"modelos com uso recente mas sem preço"* vem de `GET /api/pricing/unpriced-usage`. Preços são USD por 1 milhão de tokens.

```bash
easy-o-route prices
easy-o-route prices --fill-zero
easy-o-route prices --dry-run
```

`--fill-zero` envia `PATCH /api/pricing` com `{input: 0, output: 0}` e pede confirmação (`--yes` pula a pergunta). Use quando a cobrança é assinatura ou grátis e você só quer calar o alerta. Se a política for `fail_closed`, modelo sem preço pode bloquear chaves com limite.

Não use `DELETE /api/pricing`: a API responde 200 e apaga todas as sobrescritas. O CLI não chama esse método. `POST` e `PUT` respondem 405 nesta versão.

A chave sai de `--key-file`, da primeira `*.key` em `~/.omniroute/`, ou de `OMNIROUTE_API_KEY`. Ela não é impressa.

## Início automático

```bash
easy-o-route autostart enable
easy-o-route autostart status
easy-o-route autostart disable
```

O `enable` grava `~/.omniroute/autostart/omniroute-boot.cmd` (ou `.sh`) e registra um VBS na pasta Startup do Windows, ou um `.desktop` em `~/.config/autostart`. O log fica em `~/.omniroute/autostart.log`, com corte em 2 MB. `code=0` no log é esperado: `serve --tray` solta o worker e o script termina.

Rodar `omniroute autostart enable` depois disso sobrescreve o VBS e remove o log.

`easy-o-route setup --autostart` usa o mesmo mecanismo.

## Abrir o painel

```bash
easy-o-route open
easy-o-route open providers
easy-o-route open pricing
easy-o-route open settings
```

No Windows, se o OmniRoute foi instalado como PWA, a URL abre na janela do app, não numa aba nova.

Em **Configurações → Aparência → Paleta de cores**: `editions` é cobre/papel; `classic` é verde-lima.

No mapa de topologia, a aba **Automático** mostra só nós com tráfego. **Ligado** mostra a teia completa. O botão ⛶ ajusta o mapa à tela.

## Conferir

```bash
easy-o-route check
```

Além das verificações antigas, o `check` reporta modelos sem preço, o registro de autostart, os launchers `claude-*` e se há processo com `--tray`. `check --fix` pode criar o launcher padrão e habilitar o autostart. Não zera preços: isso continua pedindo confirmação em `prices --fill-zero`.
