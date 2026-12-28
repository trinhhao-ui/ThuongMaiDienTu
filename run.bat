@echo off
chcp 65001 >nul
title UnoPizza — Khoi dong he thong
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.local\bin;%PATH%"

echo ============================================================
echo   UNOPIZZA — KHOI DONG HE THONG LOCAL
echo ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_local.ps1"
echo.
echo Dang mo trinh duyet den http://127.0.0.1:8000 ...
start "" "http://127.0.0.1:8000"
echo Hoan tat! Cua so nay se tu dong dong sau 3 giay.
timeout /t 3 /nobreak >nul
