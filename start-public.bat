@echo off
title Bana.li - PUBLIC launcher
cd /d "%~dp0"

echo.
echo   Bana.li - PUBLIC ACCESS (har koi khol sake)
echo   ============================================================
echo   Ye mode aapke computer ke server ko ek FREE PUBLIC URL
echo   deta hai - Cloudflare Tunnel (account / router setting
echo   ki zaroorat NAHI). Koi bhi banda - mobile data, doosra
echo   ghar, doosra country - us PUBLIC URL se aapki short
echo   links khol payega.
echo   ============================================================
echo.

:: 1) Node.js check
where node >nul 2>&1
if errorlevel 1 (
  echo   [X] Node.js nahi mila. Pehle https://nodejs.org se install karo.
  pause
  exit /b 1
)

:: 2) Download cloudflared.exe (single file, no install) if not present
if exist "tools\cloudflared.exe" goto have_cloudflared
echo   [i] cloudflared.exe mila nahi - pehli baar download ho raha hai (~80 MB)...
echo       (thodi der lagegi, internet speed par depend karta hai)
if not exist "tools" mkdir "tools"

curl.exe -L --fail --silent --show-error -o "tools\cloudflared.exe" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
if errorlevel 1 (
  echo   [i] curl fail hua - ab PowerShell se try karta hoon...
  powershell -NoProfile -Command "Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'tools\cloudflared.exe'"
)
if not exist "tools\cloudflared.exe" (
  echo.
  echo   [X] Download fail. Internet check karke dobara chalao.
  pause
  exit /b 1
)
:have_cloudflared

:: 3) Start the Bana server (localhost:3000)
echo   [OK] Bana.li server start ho raha hai...
start "Bana.li server" cmd /k "node server.js"
timeout /t 2 /nobreak >nul

:: 4) Public tunnel
echo.
echo   [i] PUBLIC URL ban raha hai - niche wala https://....trycloudflare.com
echo       dikhna shuru hoga. Use karne ka naya aasaan tarika:
echo.
echo       1) Apne browser me wahi PUBLIC URL kholo (aapka app wahan load hoga)
echo       2) Link short karo - ab app KHUD usi public URL ko base banayega:
echo          link aise banega:   https://....trycloudflare.com/adarshs5
echo       3) Wo link dosto ko bhejo, QR code scan karao - duniya me koi bhi
echo          mobile data / doosre ghar se open kar payega.
echo.
echo   !! Ye window band hote hi public URL hat jata hai !!
echo   ============================================================
"tools\cloudflared.exe" tunnel --url http://localhost:3000

echo.
pause