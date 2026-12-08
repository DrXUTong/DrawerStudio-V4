@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>&1 || goto failed
where cargo.exe >nul 2>&1 || goto failed
if not exist node_modules\.bin\tauri.cmd (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm run app
if errorlevel 1 goto failed
exit /b 0
:failed
echo See README-DrawerStudio.md for development prerequisites.
pause
exit /b 1
