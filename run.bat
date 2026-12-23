@echo off
REM Starts the app and opens it in the browser.
cd /d "%~dp0"
if not exist dist\server.js (
  echo Please run setup.bat first.
  pause
  exit /b 1
)
start "" http://localhost:3000
call npm start
