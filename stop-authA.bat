@echo off
title authA - Stop Server
setlocal
set "PIDFILE=%~dp0server.pid"
if exist "%PIDFILE%" (
  set /p PID=<"%PIDFILE%"
  taskkill /F /PID %PID% >nul 2>&1
  if errorlevel 1 (
    echo Server was not running.
  ) else (
    echo authA server (PID %PID%) stopped.
  )
  del "%PIDFILE%" >nul 2>&1
) else (
  echo No server.pid found. Server might not be running.
  echo Hint: start it with start-authA.bat
)
echo.
pause