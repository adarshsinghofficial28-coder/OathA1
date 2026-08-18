@echo off
title authA - Cloudflare Public URL

cd /d "%~dp0"

echo.
echo ===============================================
echo   authA - Cloudflare Public URL Generator
echo ===============================================
echo.

echo [1/3] Starting authA server (port 3000)...
start "authA" /min node server.exe
timeout /t 3 /nobreak >nul

echo.
echo [2/3] Starting Cloudflare tunnel...
echo.

echo.
echo.

:: Run cloudflared and capture the URL
for /f "usebackq delims=" %%L in ('"%~dp0cloudflared.exe" tunnel --url http://localhost:3000 2^>nul') do (
    set "LINE=%%L"
    echo %%L
    echo %%L | findstr /i "https://trycloudflare.com" >nul && (
        set "CLOUDFLARE_URL=%%L"
        exit /b
    )
)

if defined CLOUDFLARE_URL (
    echo.
    echo.
    echo ===============================================
    echo   YOUR PUBLIC URL - share it with the WHOLE WORLD!
    echo ===============================================
    echo.
    echo   %CLOUDFLARE_URL%
    echo.
    echo The tunnel is LIVE. Keep this window open.
    echo The server (port 3000) continues running in the background.
    echo.
    echo To close the tunnel, press Ctrl+C in this window
    echo or run: stop-authA.bat
    echo.
) else (
    echo.
    echo Failed to get Cloudflare tunnel URL.
    echo Check the output above for errors.
    echo.
    echo Server is still running on http://localhost:3000
    echo.
)

echo.
pause