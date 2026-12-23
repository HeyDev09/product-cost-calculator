@echo off
REM One-time setup: installs the libraries and compiles the TypeScript code.
cd /d "%~dp0"
echo Installing libraries...
call npm install
echo Compiling TypeScript...
call npm run build
echo.
echo Setup done. Now double-click run.bat to start the app.
pause
