@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || goto missing
where npm.cmd >nul 2>&1 || goto missing
where cargo.exe >nul 2>&1 || goto missing
where rustc.exe >nul 2>&1 || goto missing
if not exist node_modules\.bin\tauri.cmd (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm run tauri -- build --bundles nsis
if errorlevel 1 goto failed
echo.
echo Build finished. Find the installer in src-tauri\target\release\bundle\nsis
start "" "%~dp0src-tauri\target\release\bundle\nsis"
pause
exit /b 0
:missing
echo Node.js LTS and Rust MSVC toolchain are required. See README-DrawerStudio.md.
pause
exit /b 1
:failed
echo Build failed. Read the output above. Visual Studio C++ Build Tools and WebView2 may be required.
pause
exit /b 1
