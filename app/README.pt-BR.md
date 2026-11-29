# Easy-o-Route

**Instale, configure e monitore o [OmniRoute](https://github.com/diegosouzapw/OmniRoute) do jeito fácil.**
Topologia dos provedores ao vivo, central de configuração baseada no método *“IA Barata de Verdade”*, MEGABRAIN (vários modelos + um juiz), em português e inglês.

🇺🇸 [Read in English](README.md)

![Topologia e central de configuração](docs/screenshot-config.png)

## O que ele faz

| | |
|---|---|
| **Instalar** | Dois cliques instalam o Node.js (pelo winget/Homebrew, se faltar) e o OmniRoute, iniciam tudo e abrem o painel. Início automático com o Windows, se você quiser. |
| **Configurar** | Central de configuração com checklist de 30 dias, guia de provedores, **saúde dos combos** (modelos mortos, lentos, instáveis ou de contexto pequeno), botão **Organizar pela Regra de Ouro** (gratuitos na frente, pagos por último), atalhos do Claude Code e links diretos para cada página de configuração do OmniRoute. |
| **Monitorar** | Topologia ao vivo movida pelo tráfego real, requisições recentes, CPU e memória, contagem de erros e uma aba **Economia** que compara o seu gasto real com o preço de tabela, sem prometer demais. |
| **MEGABRAIN** | Cria o combo `megabrain` (estratégia *fusion* do OmniRoute): vários modelos respondem ao mesmo tempo e um juiz escreve a resposta final. |

Tudo roda **no seu computador**. O painel só aceita conexões de `localhost`, e a chave do OmniRoute nunca chega ao navegador.

## Requisitos

- Windows 10/11, macOS ou Linux
- Node.js 22.22.2+ ou 24 LTS (o instalador do Windows instala para você)
- OmniRoute (instalado automaticamente se faltar)

## Começo rápido

1. Baixe o **easy-o-route.zip** mais recente em [Releases](https://github.com/ferpa2505-art/Easy-O-Route/releases) e descompacte numa pasta fixa.
2. **Windows:** dois cliques em `INICIAR-Windows.bat`.  **Mac:** botão direito em `INICIAR-Mac-Linux.command` › Abrir.  **Linux:** `./INICIAR-Mac-Linux.command`
3. Na primeira vez, abra o OmniRoute (`http://localhost:20128`), defina sua senha e crie uma chave de API com permissão **manage**. Cole na janela quando ela pedir. A chave fica só no `config.json`, no seu computador.
4. O painel abre em `http://localhost:8080` (ou na próxima porta livre). Clique em **⚙ Configurar** e siga a aba **Começar**.

Opcional (Windows): `ATIVAR-inicio-automatico.bat` liga o Easy-o-Route escondido no login e abre o painel assim que o OmniRoute estiver no ar. `DESATIVAR-…` desliga, `PARAR-…` encerra e `ABRIR-PAINEL.bat` reabre a aba.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `easy-o-route.mjs` | Ponte local (Node, sem dependências): serve o painel, lê o OmniRoute, API de configuração |
| `dashboard.html` | Painel de topologia |
| `ez-app.html` | Central de configuração + tradução PT/EN |
| `INICIAR-Windows.bat`, `INICIAR-Mac-Linux.command` | Instaladores / inicializadores |
| `MEGABRAIN-criar-Windows.bat` | Assistente no terminal para criar o MEGABRAIN |
| `ATIVAR-…`, `DESATIVAR-…`, `PARAR-…`, `ABRIR-PAINEL.bat`, `iniciar-oculto.vbs` | Início automático (Windows) |

## Segurança

- Escuta só em `127.0.0.1`, recusa outros cabeçalhos `Host` (DNS rebinding) e pedidos de escrita vindos de outros sites.
- A chave **manage** dá controle total do OmniRoute. Ela fica no `config.json`: **nunca compartilhe nem publique esse arquivo** (ele está no `.gitignore`).
- O próprio OmniRoute pode aceitar chamadas `/v1` da sua rede local sem chave. Em Wi-Fi público, ative “Require API key” no OmniRoute.
- Evite provedores por cookie ou conta pessoal (“web”): podem violar os termos de uso. O Easy-o-Route avisa quando há um conectado.

## Limites, de cara limpa

- Modelos gratuitos não equivalem aos pagos de ponta: falham mais e demoram mais. O combo cobre as falhas, não esconde.
- O “custo de tabela” do OmniRoute é estimativa a preço de lista, não dinheiro que você pagou. A aba Economia mostra intervalos e hipóteses.
- A topologia desenha um conjunto fixo de provedores; os demais aparecem em **Outros / Compatíveis**.
- Testado no Windows com o OmniRoute 3.8.5x. Mac e Linux seguem a mesma lógica, mas foram menos testados.

## O método

A central de configuração segue o método do livro **“IA Barata de Verdade”**, de Fernando Paulino ([comprar o livro](https://pay.hotmart.com/Y108719145Y)): IAs gratuitas na frente da fila e as pagas por último; modelos que aguentam pedidos grandes primeiro; lentos e instáveis no fim; revisar o combo a cada 2 ou 3 semanas; medir, comparar e decidir com os seus números.

## Aviso

Projeto independente. Não é produzido, apoiado nem aprovado pelos autores do OmniRoute nem por qualquer empresa de IA citada. Nomes e logotipos pertencem aos seus titulares. Preços e cotas gratuitas mudam sem aviso.

## Licença

[MIT](LICENSE) © 2026 Fernando Paulino
