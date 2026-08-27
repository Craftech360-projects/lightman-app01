@echo off
REM setup-all.bat - one-shot first-run setup for LIGHTMAN (Windows, local-only).
REM
REM Just double-click it. There is no "right-click -> Run as administrator" step to
REM remember: if it is not already elevated it re-launches itself through UAC,
REM because step 6 cannot create the LAN firewall rules without Administrator.
REM Declining the prompt is fine too - it carries on unelevated and only skips
REM those rules, which just means other machines on the LAN can't reach this one.

REM `net session` succeeds only with an elevated token - the standard admin probe.
net session >nul 2>&1
if %ERRORLEVEL% EQU 0 goto :run

echo Requesting Administrator rights (needed to open the firewall for the LAN)...
echo A UAC prompt will appear, and setup continues in a new window.
echo.

REM Re-launch elevated. Start-Process -Verb RunAs is the only way to raise a UAC
REM prompt from here. Pass arguments through only when there are some: an empty
REM -ArgumentList '' would hand the script a spurious blank argument.
if "%~1"=="" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -ArgumentList '%*' -Verb RunAs"
)

if %ERRORLEVEL% EQU 0 (
  REM The elevated copy owns the run from here; this unelevated one is done.
  exit /b 0
)

echo.
echo Elevation was declined - continuing WITHOUT Administrator.
echo Everything still runs; only the firewall rules are skipped.
echo.

:run
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-all.ps1" %*
set EXITCODE=%ERRORLEVEL%

echo.
pause
exit /b %EXITCODE%
