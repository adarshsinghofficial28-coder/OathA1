@echo off
title authA Server
cd /d "%~dp0"
echo ===============================================
echo   authA - single server  (port 3000)
echo   Main    : http://localhost:3000
echo   Demo app: http://localhost:3000/demo
echo   Console : http://localhost:3000/console
echo   Logins  : http://localhost:3000/logins
echo ===============================================
echo.
echo Opening browser...
start "" http://localhost:3000
echo Starting server... (Ctrl+C to stop)
echo.
node server.js
echo.
echo Server stopped.
pause