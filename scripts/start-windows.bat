@echo off
setlocal
rem Lanza Fusion AI en este PC. Doble clic para usarlo; Ctrl+C para detenerlo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado. Descargalo de https://nodejs.org ^(version LTS^) y vuelve a intentarlo.
  pause
  exit /b 1
)
node "%~dp0..\bin\fusion-ai.js" %*
pause
