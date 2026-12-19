@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto missing
if not exist node_modules\.package-lock.json (
 echo Installing the locked dependencies...
 call npm ci --ignore-scripts --no-audit --no-fund
 if errorlevel 1 goto failed
)
echo Starting a sample firm. Close this window to discard the demo.
set PORT=3018
set NODE_ENV=development
set OPEN_DUESK_DEMO=1
node scripts\demo.js
if errorlevel 1 goto failed
exit /b 0
:missing
echo Install Node.js 24 or newer with npm from https://nodejs.org and reopen this file.
pause
exit /b 1
:failed
echo Could not start Duesk. See the message above and the README.
pause
exit /b 1
