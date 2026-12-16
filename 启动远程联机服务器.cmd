@echo off
chcp 65001 >nul
title Anshi Luan - Remote Server
cd /d "%~dp0"
echo Starting Anshi Luan remote server...
where node >nul 2>nul
if not errorlevel 1 (
  node "%~dp0remote-server.cjs"
  goto :done
)
if exist "C:\Users\11422\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" (
  "C:\Users\11422\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" "%~dp0remote-server.cjs"
  goto :done
)
echo Node.js not found. Please install Node.js 18+.
:done
echo.
pause
