@echo off
setlocal
chcp 65001 >nul
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0Workhome.exe" "%~dp0resources\app.asar.unpacked\out\main\cli.js" guide %*
exit /b %ERRORLEVEL%
