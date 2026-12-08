@echo off
cd /d "%~dp0"
if not exist "%~dp0out\main\index.js" (
  echo Building Workhome first...
  call pnpm build
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
