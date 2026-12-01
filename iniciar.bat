@echo off
cd /d "%~dp0"
setlocal

powershell -NoProfile -Command "try { $respuesta = Invoke-RestMethod -Uri 'http://127.0.0.1:5001/api/health' -TimeoutSec 2; if ($respuesta.ok) { exit 0 } } catch { exit 1 }; exit 1" >nul 2>&1
if not errorlevel 1 goto listo

echo Iniciando el servidor ZapaFix...
start "ZapaFix - servidor" py server.py

for /L %%i in (1,1,30) do (
    powershell -NoProfile -Command "try { $respuesta = Invoke-RestMethod -Uri 'http://127.0.0.1:5001/api/health' -TimeoutSec 2; if ($respuesta.ok) { exit 0 } } catch { exit 1 }; exit 1" >nul 2>&1
    if not errorlevel 1 goto listo
    timeout /t 1 /nobreak >nul
)

echo No se pudo confirmar la conexion con SQL Server.
echo Revisa la ventana "ZapaFix - servidor" para ver el error.
pause
exit /b 1

:listo
echo ZapaFix esta listo en http://127.0.0.1:5001
start "" http://127.0.0.1:5001
exit /b 0
pause
