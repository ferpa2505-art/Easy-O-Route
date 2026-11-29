@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist easy-o-route.pid (
  echo O Easy-o-Route nao esta rodando em segundo plano.
  pause
  exit /b 0
)
set /p PID=<easy-o-route.pid
taskkill /FI "PID eq %PID%" /FI "IMAGENAME eq node.exe" /F >nul 2>nul
del easy-o-route.pid 2>nul
echo Easy-o-Route parado.
pause
