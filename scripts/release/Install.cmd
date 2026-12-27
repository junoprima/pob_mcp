@echo off
if exist "%~dp0scripts\setup.ps1" goto setup
echo Extract the whole zip first: right-click it, "Extract All...", then open Install.cmd in the new folder.
pause
exit /b 1
:setup
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1" %*
if not errorlevel 1 exit /b 0
pause
exit /b 1
