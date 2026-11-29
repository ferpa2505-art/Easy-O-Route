@echo off
chcp 65001 >nul
title Easy-o-Route
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js nao encontrado / Node.js not found.
  where winget >nul 2>nul
  if errorlevel 1 (
    echo     Instale o Node.js 24 LTS em https://nodejs.org e abra este arquivo de novo.
    echo     Install Node.js 24 LTS from https://nodejs.org and run this file again.
    pause
    exit /b 1
  )
  choice /C SN /M "Instalar o Node.js LTS agora com o winget? / Install Node.js LTS now with winget? (S=sim/yes, N=nao/no)"
  if errorlevel 2 exit /b 1
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  echo.
  echo Node.js instalado. Feche esta janela e abra o INICIAR de novo.
  echo Node.js installed. Close this window and run START again.
  pause
  exit /b 0
)

where omniroute >nul 2>nul
if errorlevel 1 (
  echo Instalando o OmniRoute pela primeira vez ^(1-3 minutos^)...
  echo Installing OmniRoute for the first time ^(1-3 minutes^)...
  call npm install -g omniroute
  if errorlevel 1 (
    echo [ERRO/ERROR] Falha ao instalar o OmniRoute / OmniRoute install failed.
    pause
    exit /b 1
  )
)

node easy-o-route.mjs
pause
