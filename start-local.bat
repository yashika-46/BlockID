@echo off
rem BlockID - one-click local launcher for Windows. Double-click this file.
rem Opens the Hardhat node, the backend and the frontend in their own windows,
rem deploys and seeds the contracts when the chain is empty, then opens the app.
rem Stop everything again with stop-local.bat.

setlocal
title BlockID launcher
set "ROOT=%~dp0"
set "ROOT=%ROOT:~0,-1%"
cd /d "%ROOT%"
set "HELPER=%ROOT%\scripts\local-launcher.js"

echo.
echo  ===== BlockID local launcher =====
echo  Project folder: %ROOT%
echo.

rem ---------- 1. Node.js ----------
where node >nul 2>nul
if errorlevel 1 goto :no_node
set "NODEVER="
for /f "delims=" %%v in ('node -v') do set "NODEVER=%%v"
set "NODEMAJOR="
for /f "tokens=1 delims=v." %%m in ("%NODEVER%") do set "NODEMAJOR=%%m"
echo  Node.js %NODEVER% found.
if "%NODEMAJOR%"=="20" goto :node_ok
if "%NODEMAJOR%"=="22" goto :node_ok
echo.
echo  WARNING: Node.js %NODEVER% is not a version Hardhat supports.
echo  Install Node.js 22 LTS (or 20 LTS) from https://nodejs.org/en/download
echo  Newer versions such as v25 can make "npx hardhat node" fail.
echo.
choice /C YN /M " Continue anyway"
if errorlevel 2 exit /b 1
:node_ok

rem ---------- 2. Dependencies ----------
if exist "%ROOT%\node_modules\hardhat\" goto :root_deps_ok
echo.
echo  Installing project dependencies (npm install, 1-2 minutes)...
call npm install
if errorlevel 1 goto :npm_failed
:root_deps_ok
if exist "%ROOT%\frontend\node_modules\vite\" goto :front_deps_ok
echo.
echo  Installing frontend dependencies (npm install in frontend)...
pushd "%ROOT%\frontend"
call npm install
set "NPMERR=%errorlevel%"
popd
if not "%NPMERR%"=="0" goto :npm_failed
:front_deps_ok

rem ---------- 3. Hardhat node (port 8545) ----------
echo.
node "%HELPER%" status hardhat
if errorlevel 2 goto :port_8545_busy
if errorlevel 1 goto :start_hardhat
echo  Hardhat node is already running.
goto :hardhat_up
:start_hardhat
echo  Starting the Hardhat node in a new window...
start "BlockID - Hardhat node" /D "%ROOT%" cmd /k npx hardhat node
node "%HELPER%" wait hardhat 90
if errorlevel 1 goto :hardhat_failed
echo  Hardhat node is up on http://127.0.0.1:8545
:hardhat_up

rem ---------- 4. Deploy + seed (only when the chain has no contracts) ----------
node "%HELPER%" deployed
if not errorlevel 1 goto :already_deployed
echo.
echo  Deploying contracts...
call npx hardhat run scripts/deploy.js --network localhost
if errorlevel 1 goto :deploy_failed
echo.
echo  Seeding demo data...
call npx hardhat run scripts/seed.js --network localhost
if errorlevel 1 goto :deploy_failed
goto :deploy_done
:already_deployed
echo  Contracts are already deployed on this chain - skipping deploy and seed.
:deploy_done

rem ---------- 5. Backend (port 4000) ----------
echo.
node "%HELPER%" status backend
if errorlevel 2 goto :port_4000_busy
if errorlevel 1 goto :start_backend
echo  Backend is already running.
goto :backend_up
:start_backend
echo  Starting the backend in a new window...
start "BlockID - Backend" /D "%ROOT%" cmd /k npm run backend
node "%HELPER%" wait backend 60
if errorlevel 1 goto :backend_failed
echo  Backend is up on http://127.0.0.1:4000
:backend_up

rem ---------- 6. Frontend (port 3000, or 3001+ when 3000 is taken) ----------
echo.
set "FRONT_PORT="
for /f %%p in ('node "%HELPER%" status frontend') do set "FRONT_PORT=%%p"
if defined FRONT_PORT goto :frontend_running
echo  Starting the frontend in a new window...
start "BlockID - Frontend" /D "%ROOT%\frontend" cmd /k npm run dev
for /f %%p in ('node "%HELPER%" wait frontend 90') do set "FRONT_PORT=%%p"
if not defined FRONT_PORT goto :frontend_failed
goto :frontend_up
:frontend_running
echo  Frontend is already running.
:frontend_up
set "APP_URL=http://localhost:%FRONT_PORT%"
echo  Frontend is up on %APP_URL%

rem ---------- 7. Open the app ----------
start "" "%APP_URL%"

echo.
echo  ================================================================
echo   BlockID is running
echo  ================================================================
echo    App      : %APP_URL%
echo    RPC      : http://127.0.0.1:8545   (chain ID 31337)
echo    Backend  : http://127.0.0.1:4000
echo.
echo   MetaMask, first time only:
echo    1. Add a network: name "Hardhat Local", RPC URL http://127.0.0.1:8545,
echo       chain ID 31337, currency symbol ETH. Then select it.
echo    2. Import these demo accounts (Add account - Import account - private key).
echo       They are Hardhat's public test keys: never send real funds to them.
echo       #0 Admin   0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
echo       #1 Manager 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
echo       #2 Auditor 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a
echo       #3 User1   0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6
echo       #4 User2   0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a
echo.
echo   Every time the chain restarts (this launcher started a new Hardhat node):
echo    - MetaMask - Settings - Advanced - Clear activity tab data, for each account.
echo    - If the role shows NONE, press Ctrl+Shift+R and reselect Hardhat Local.
echo.
echo   Keep the three "BlockID -" windows open while you use the app.
echo   To stop everything, double-click stop-local.bat.
echo  ================================================================
echo.
pause
exit /b 0

rem ---------- errors ----------
:no_node
echo.
echo  ERROR: Node.js is not installed (or not on PATH).
echo  Install Node.js 22 LTS from https://nodejs.org/en/download, then run this file again.
goto :fail
:npm_failed
echo.
echo  ERROR: npm install failed. Read the messages above, fix the problem and run this file again.
goto :fail
:port_8545_busy
echo.
echo  ERROR: port 8545 is used by another program that is not a Hardhat node (chain 31337).
echo  Close that program (or run stop-local.bat) and run this file again.
goto :fail
:hardhat_failed
echo.
echo  ERROR: the Hardhat node did not start. Look at the "BlockID - Hardhat node" window.
goto :fail
:deploy_failed
echo.
echo  ERROR: deploying or seeding the contracts failed. Read the messages above.
goto :fail
:port_4000_busy
echo.
echo  ERROR: port 4000 is used by another program, so the backend cannot start.
echo  Close that program (or run stop-local.bat) and run this file again.
goto :fail
:backend_failed
echo.
echo  ERROR: the backend did not start. Look at the "BlockID - Backend" window.
echo  Without it, sign-in, the vault and credentials do not work.
goto :fail
:frontend_failed
echo.
echo  ERROR: the frontend did not start. Look at the "BlockID - Frontend" window.
goto :fail
:fail
echo.
pause
exit /b 1
