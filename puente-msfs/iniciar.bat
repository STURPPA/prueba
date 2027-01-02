@echo off
setlocal
title Puente FlyWithFer - Flight Simulator
rem Siempre trabajar en la carpeta de este archivo (aunque tenga espacios).
cd /d "%~dp0"

if not exist "%~dp0rumbo-puente.mjs" goto :sinzip

where node >nul 2>nul
if errorlevel 1 goto :sinnode

for /f "delims=" %%v in ('node -v') do set NODEV=%%v
echo  Node.js %NODEV% encontrado.

if exist "%~dp0node_modules\ws" goto :iniciar
echo  Instalando por primera vez, espera un momento...
call npm install --omit=dev --no-audit --no-fund > "%~dp0instalacion.log" 2>&1
if errorlevel 1 goto :fallonpm

:iniciar
node "%~dp0rumbo-puente.mjs" %*
if errorlevel 1 (
  echo.
  echo  El puente se detuvo con un error. Mira el archivo puente.log en esta carpeta.
)
goto :fin

:sinzip
echo.
echo  Primero descomprime el .zip: clic derecho sobre el archivo .zip y "Extraer todo".
echo  Despues abre iniciar.bat desde la carpeta extraida.
goto :fin

:sinnode
echo.
echo  Falta Node.js, o Windows no lo encuentra.
echo  1. Descarga la version LTS desde https://nodejs.org e instalala.
echo  2. Cierra esta ventana y vuelve a abrir iniciar.bat.
echo  Si ya lo instalaste, reinicia el PC para que Windows lo encuentre.
start "" https://nodejs.org/es/download
goto :fin

:fallonpm
echo.
echo  No se pudo instalar lo necesario. Revisa la conexion a internet.
echo  El detalle quedo en instalacion.log, en esta carpeta.
type "%~dp0instalacion.log"
goto :fin

:fin
echo.
pause
endlocal
