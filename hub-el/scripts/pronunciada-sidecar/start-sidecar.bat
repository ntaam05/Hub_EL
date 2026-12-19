@echo off
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..\..") do set "PROJECT_DIR=%%~fI"
set "SERVER_PY=%SCRIPT_DIR%server.py"
set "VENV_PYTHON="

if not "%PRONUNCIADA_PYTHON_PATH%"=="" (
  set "VENV_PYTHON=%PRONUNCIADA_PYTHON_PATH%"
  echo "!VENV_PYTHON!" | findstr /R "[\\/]" >nul
  if !errorlevel! equ 0 (
    if not exist "!VENV_PYTHON!" (
      if exist "%PROJECT_DIR%\!VENV_PYTHON!" (
        set "VENV_PYTHON=%PROJECT_DIR%\!VENV_PYTHON!"
      ) else (
        echo [ERROR] PRONUNCIADA_PYTHON_PATH not found at !VENV_PYTHON!
        exit /b 1
      )
    )
  ) else (
    where "!VENV_PYTHON!" >nul 2>&1
    if !errorlevel! neq 0 (
      echo [ERROR] PRONUNCIADA_PYTHON_PATH command "!VENV_PYTHON!" not found on PATH.
      exit /b 1
    )
  )
) else (
  for %%P in (
    "%SCRIPT_DIR%.venv\Scripts\python.exe"
    "%SCRIPT_DIR%venv\Scripts\python.exe"
    "%PROJECT_DIR%\.venv\Scripts\python.exe"
    "%PROJECT_DIR%\venv\Scripts\python.exe"
  ) do (
    if "!VENV_PYTHON!"=="" (
      if exist "%%~fP" set "VENV_PYTHON=%%~fP"
    )
  )
  if "!VENV_PYTHON!"=="" (
    where python >nul 2>&1
    if not errorlevel 1 set "VENV_PYTHON=python"
  )
)

if "%VENV_PYTHON%"=="" (
  echo [ERROR] Python executable not found. Create a .venv in scripts\pronunciada-sidecar or hub-el, or set PRONUNCIADA_PYTHON_PATH.
  exit /b 1
)

if "%PRONUNCIADA_CACHE%"=="" (
  set "PRONUNCIADA_CACHE=%TEMP%\pronunciada-cache"
)
if "%PRONUNCIADA_PORT%"=="" (
  set "PRONUNCIADA_PORT=8001"
)

if "%PRONUNCIADA_INTERNAL_TOKEN%"=="" (
  echo [ERROR] PRONUNCIADA_INTERNAL_TOKEN is not set.
  echo Set a shared token matching your .env before running, e.g.:
  echo   set PRONUNCIADA_INTERNAL_TOKEN=your_local_dev_token
  exit /b 1
)

echo Starting Pronunciada local Windows sidecar on http://127.0.0.1:%PRONUNCIADA_PORT% ...
"%VENV_PYTHON%" "%SERVER_PY%"
