@echo off
REM ZapaFix - Configuracion de SQL Server y dependencias de Python
REM Crea la base ZapaFix y sus tablas con database.sql y deja un registro en setup_log.txt
cd /d "%~dp0"
set LOG=setup_log.txt
echo ==== ZapaFix configuracion %date% %time% ==== > %LOG%

echo [1] Python >> %LOG%
py --version >> %LOG% 2>&1
if errorlevel 1 echo ERROR: Python no esta instalado o no esta en el PATH >> %LOG%

echo [2] Instalando dependencias (Flask, pyodbc) >> %LOG%
py -m pip install -r requirements.txt >> %LOG% 2>&1

echo [3] Controladores ODBC instalados >> %LOG%
py -c "import pyodbc; print(pyodbc.drivers())" >> %LOG% 2>&1

echo [4] Servicios de SQL Server >> %LOG%
sc query state= all | findstr /i "MSSQL" >> %LOG% 2>&1

echo [5] sqlcmd >> %LOG%
where sqlcmd >> %LOG% 2>&1

REM Lee ZAPAFIX_SQL_INSTANCE desde .env (ver .env.example)
set ZAPAFIX_SQL_INSTANCE=.\SQLEXPRESS
if exist .env for /f "usebackq eol=# tokens=1,* delims==" %%a in (".env") do if /i "%%a"=="ZAPAFIX_SQL_INSTANCE" set "ZAPAFIX_SQL_INSTANCE=%%b"
echo [6] Ejecutando database.sql en %ZAPAFIX_SQL_INSTANCE% >> %LOG%
sqlcmd -S %ZAPAFIX_SQL_INSTANCE% -E -C -b -f 65001 -i database.sql >> %LOG% 2>&1
echo codigo de salida sqlcmd: %errorlevel% >> %LOG%

echo [7] Prueba de conexion desde Python >> %LOG%
py -c "import server, pyodbc; c=pyodbc.connect(server.SQLSERVER_CONNECTION); cur=c.cursor(); cur.execute(\"SELECT name FROM sys.tables ORDER BY name\"); print('Conexion OK. Tablas:', [r[0] for r in cur.fetchall()])" >> %LOG% 2>&1

echo ==== FIN ==== >> %LOG%
type %LOG%
pause

