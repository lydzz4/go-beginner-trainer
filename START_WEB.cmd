@echo off
cd /d "%~dp0"
python scripts\serve_local.py
if errorlevel 1 pause