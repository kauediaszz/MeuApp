@echo off
rem Meuapp - inicia o backend (se ainda nao estiver rodando) e abre o dashboard em janela limpa.
rem Normalmente chamado pelo start.vbs (sem janela de console).
setlocal EnableExtensions
cd /d "%~dp0"

set "PORT=3000"
if exist ".env" for /f "usebackq tokens=1,* delims==" %%a in (`findstr /b /c:"PORT=" ".env"`) do set "PORT=%%b"
set "URL=http://127.0.0.1:%PORT%"

rem Tela cheia como um jogo (padrao). Para voltar ao modo janela: APP_FULLSCREEN=0 no .env.
set "FSVAL="
if exist ".env" for /f "usebackq tokens=1,* delims==" %%a in (`findstr /b /c:"APP_FULLSCREEN=" ".env"`) do set "FSVAL=%%b"
set "WINFLAG=--start-fullscreen"
if /i "%FSVAL%"=="0" set "WINFLAG=--start-maximized"
if /i "%FSVAL%"=="false" set "WINFLAG=--start-maximized"
if /i "%FSVAL%"=="no" set "WINFLAG=--start-maximized"

rem R1.3: se o backend ja responde, nao sobe outra instancia.
curl.exe -s -f -m 1 "%URL%/api/health" >nul 2>&1
if not errorlevel 1 goto :open

if not exist "server\logs" mkdir "server\logs"
start "" /b node server\index.js >> "server\logs\stdout.log" 2>&1

rem R1.2: espera o /api/health (ate ~30 s).
set /a TRIES=0
:wait
curl.exe -s -f -m 1 "%URL%/api/health" >nul 2>&1
if not errorlevel 1 goto :open
set /a TRIES+=1
if %TRIES% GEQ 60 goto :fail
ping -n 1 -w 500 127.0.0.1 >nul
goto :wait

:open
set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"

rem Perfil PROPRIO do app (nao mistura com seus perfis do Chrome): sem a foto da conta no icone,
rem e o Windows reconhece a janela como "Meuapp" na barra de tarefas.
set "APPDATA_DIR=%LocalAppData%\Meuapp\app"

if defined BROWSER (
  start "" "%BROWSER%" --user-data-dir="%APPDATA_DIR%" --no-first-run --no-default-browser-check --app=%URL% %WINFLAG%
) else (
  start "" "%URL%"
)
exit /b 0

:fail
echo [%date% %time%] Backend nao respondeu em 30 s. Veja server\logs\app.log >> "server\logs\stdout.log"
mshta "javascript:alert('O Meuapp nao conseguiu iniciar. Veja server\\logs\\app.log');close()"
exit /b 1
