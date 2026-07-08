@echo off
REM setup-all.bat - one-shot first-run setup for LIGHTMAN (Windows, local-only).
REM Right-click this file -> "Run as administrator" so the firewall step can add rules.
REM (It still runs without elevation; it just prints the firewall commands to run by hand.)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-all.ps1" %*
set EXITCODE=%ERRORLEVEL%

echo.
pause
exit /b %EXITCODE%
