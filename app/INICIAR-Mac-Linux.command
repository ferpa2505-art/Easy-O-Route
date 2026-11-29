#!/usr/bin/env bash
# Easy-o-Route — Mac/Linux
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "[!] Node.js não encontrado / Node.js not found."
  if command -v brew >/dev/null 2>&1; then
    read -r -p "Instalar com Homebrew? / Install with Homebrew? (s/y/n) " a
    case "$a" in s|S|y|Y) brew install node ;; *) exit 1 ;; esac
  else
    echo "Instale o Node.js 24 LTS: https://nodejs.org  /  Install Node.js 24 LTS: https://nodejs.org"
    read -r -p "Enter"; exit 1
  fi
fi

if ! command -v omniroute >/dev/null 2>&1; then
  echo "Instalando o OmniRoute (1-3 min)... / Installing OmniRoute (1-3 min)..."
  npm install -g omniroute || { echo "[ERRO] Tente / Try: sudo npm install -g omniroute"; read -r -p "Enter"; exit 1; }
fi

node easy-o-route.mjs
