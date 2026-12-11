@echo off
rem BlockID - stops what start-local.bat started. Double-click this file.
rem Only closes the "BlockID -" windows and node.exe processes of this project
rem listening on ports 8545, 4000 and 3000-3010. Nothing else is touched.

setlocal
title BlockID stop
set "ROOT=%~dp0"
set "ROOT=%ROOT:~0,-1%"
cd /d "%ROOT%"

echo.
echo  Stopping BlockID...
taskkill /FI "WINDOWTITLE eq BlockID - *" /T /F >nul 2>nul

where node >nul 2>nul
if errorlevel 1 goto :done
node "%ROOT%\scripts\local-launcher.js" stop

:done
echo.
echo  Done. The local chain is gone; start-local.bat deploys and seeds a fresh one.
echo.
pause
