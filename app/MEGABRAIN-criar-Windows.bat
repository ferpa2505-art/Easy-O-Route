@echo off
chcp 65001 >nul
title Easy-o-Route - criar MEGABRAIN
cd /d "%~dp0"
node easy-o-route.mjs megabrain
pause
