@echo off
setlocal
cd /d "%~dp0"
title SLC Digital Exhibition 2026
py -3 -V >nul 2>&1
if errorlevel 1 goto tryPython
py -3 -B launch_dashboard.py
goto finish
:tryPython
python -V >nul 2>&1
if errorlevel 1 goto missing
python -B launch_dashboard.py
:finish
if errorlevel 1 pause
exit /b
:missing
echo Python 3 was not found. Install Python 3 with the Windows launcher or add it to PATH.
pause
