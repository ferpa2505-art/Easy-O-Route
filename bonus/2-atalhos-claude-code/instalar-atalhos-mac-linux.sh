#!/usr/bin/env bash
# IA Barata de Verdade — atalhos claude-eco / claude-rap / claude-all (Mac/Linux)
set -e
DEST="$HOME/.local/bin"; KEYDIR="$HOME/.omniroute"
mkdir -p "$DEST" "$KEYDIR"; chmod 700 "$KEYDIR"
echo "Cole a chave de API do OmniRoute (NORMAL, não a manage). Ela não aparece na tela:"
read -r -s KEY; echo
[ -n "$KEY" ] || { echo "Nenhuma chave digitada."; exit 1; }
for pair in eco:economico rap:rapido all:melhores; do
  a="${pair%%:*}"; b="${pair##*:}"
  printf '%s' "$KEY" > "$KEYDIR/claude-$a.key"; chmod 600 "$KEYDIR/claude-$a.key"
  cat > "$DEST/claude-$a" <<SH
#!/usr/bin/env bash
export ANTHROPIC_AUTH_TOKEN="\$(cat "\$HOME/.omniroute/claude-$a.key")"
unset ANTHROPIC_API_KEY
export ANTHROPIC_BASE_URL="http://localhost:20128"
for v in ANTHROPIC_MODEL ANTHROPIC_DEFAULT_OPUS_MODEL ANTHROPIC_DEFAULT_SONNET_MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL ANTHROPIC_SMALL_FAST_MODEL CLAUDE_CODE_SUBAGENT_MODEL; do export "\$v=combo/$b"; done
export CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000
exec claude "\$@"
SH
  chmod +x "$DEST/claude-$a"; echo "criado: $DEST/claude-$a"
done
unset KEY
case ":$PATH:" in *":$DEST:"*) ;; *) echo "Adicione ao seu ~/.zshrc ou ~/.bashrc:  export PATH=\"\$HOME/.local/bin:\$PATH\"";; esac
echo 'Teste:  claude-eco -p "Responda apenas: ok"'
