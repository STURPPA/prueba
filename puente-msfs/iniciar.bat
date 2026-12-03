@echo off
chcp 65001 >nul
title Puente Rumbo - Flight Simulator
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Falta Node.js. Descargalo de https://nodejs.org (version LTS), instalalo y vuelve a abrir este archivo.
  echo.
  start https://nodejs.org/es/download
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Instalando por primera vez, espera un momento...
  call npm install --omit=dev --no-audit --no-fund
)
node rumbo-puente.mjs %*
pause
