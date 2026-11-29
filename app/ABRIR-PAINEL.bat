@echo off
cd /d "%~dp0"
if not exist easy-o-route.pid (
  echo O Easy-o-Route nao esta rodando. Use INICIAR-Windows.bat ou ative o inicio automatico.
  pause
  exit /b 0
)
set PORT=8080
if exist easy-o-route.port set /p PORT=<easy-o-route.port
start "" http://localhost:%PORT%
