# Bônus do livro “IA Barata de Verdade” (scripts)

Scripts gratuitos que acompanham o livro **IA Barata de Verdade**, de Fernando Paulino. O passo a passo completo, a planilha de economia e o guia dos bônus estão no livro: **[comprar na Hotmart](https://pay.hotmart.com/Y108719145Y)**.

| Pasta | O que faz |
|---|---|
| `2-atalhos-claude-code` | Instala os atalhos `claude-eco`, `claude-rap` e `claude-all`, que ligam o Claude Code aos combos `economico`, `rapido` e `melhores` (Windows: `INSTALAR-ATALHOS-Windows.bat`; Mac/Linux: `instalar-atalhos-mac-linux.sh`). |
| `3-modelos-de-combo` | Monta os combos `economico`, `rapido` e `melhores` com os provedores que **você** conectou, seguindo a Regra de Ouro (gratuitos na frente, pagos por último, nada abaixo de 100 mil tokens de contexto). Mostra o plano e só cria depois do seu “s”. |
| `4-teste-de-passos` | Testa cada passo dos seus combos e mostra quem está morto, lento ou com erro, com o que fazer. Gera um `.csv` que abre no Excel. |

Requisitos: OmniRoute aberto em `http://localhost:20128` e Node.js 22+. Os scripts de combo e de teste pedem uma chave do OmniRoute com permissão **manage**; os atalhos, uma chave **normal**. As chaves ficam só no seu computador.

Prefere botões em vez de terminal? Use o [Easy-O-Route App](../app/).

> Nunca cole chaves de API em chats, issues ou prints. Projeto independente; preços e cotas mudam sem aviso.
