@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist config.json (
  echo [ATENCAO] Rode o INICIAR-Windows.bat uma vez antes, para salvar a chave do OmniRoute.
  pause
  exit /b 1
)
wscript.exe "%~dp0iniciar-oculto.vbs" instalar
if not exist "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Easy-o-Route.lnk" (
  echo [ERRO] Nao consegui criar o atalho de inicializacao.
  pause
  exit /b 1
)
echo.
echo OK! Inicio automatico ativado.
echo Toda vez que voce entrar no Windows, o Easy-o-Route inicia sozinho, sem janela,
echo e abre o painel no navegador assim que o OmniRoute estiver no ar.
echo.
echo Iniciando agora em segundo plano (feche a janela preta do INICIAR, se estiver aberta)...
wscript.exe "%~dp0iniciar-oculto.vbs"
pause
