<#
  Sync + instalacao do Meuapp no Windows.

  Copia o projeto (pasta no WSL) para $Target, instala dependencias, gera o build
  do frontend, prepara o Python do Spotify e cria o atalho na Area de Trabalho.
  Pode rodar quantas vezes quiser: so atualiza o que mudou e NUNCA apaga
  server\data (tasks.json, cache.json) nem server\logs do app instalado.

  Uso (PowerShell):
    powershell -ExecutionPolicy Bypass -File "\\wsl.localhost\Ubuntu\home\userkaue\meuapp\dashboard\setup-windows.ps1"

  Opcoes:
    -Target       pasta de instalacao (padrao: C:\Users\<voce>\dashboard)
    -SkipPython   nao cria o venv nem instala pywinauto/pyautogui
    -SkipShortcut nao cria o atalho na Area de Trabalho
    -SkipBuild    nao gera o build do frontend
#>
param(
  [string]$Target = (Join-Path $env:USERPROFILE 'dashboard'),
  [switch]$SkipPython,
  [switch]$SkipShortcut,
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$Source = $PSScriptRoot
# Identificador que o Chrome da ao app: "Chrome.<host>_/.<pasta do perfil>.<perfil>". A pasta do perfil
# (...\Meuapp\app) precisa ser a mesma usada no start.bat.
$AppUserModelId = 'Chrome.127.0.0.1_/.app.Default'

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Need($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "'$cmd' nao encontrado. $hint" }
}

Need node 'Instale o Node.js 20+ (https://nodejs.org).'
Need npm  'Instale o Node.js 20+ (https://nodejs.org).'
$nodeMajor = [int]((node -v).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 20) { throw "Node $nodeMajor encontrado; o app exige Node 20+." }

Step "Copiando arquivos para $Target"
New-Item -ItemType Directory -Force -Path $Target | Out-Null
# /XD: nunca copia nem apaga essas pastas. /XF: .env tratado a parte.
# Caminhos completos (um nome solto como "data" excluiria tambem client\src\data).
$excludeDirs = @()
foreach ($base in @($Source, $Target)) {
  foreach ($rel in @('node_modules', '.venv', 'client\dist', 'server\data', 'server\logs')) {
    $excludeDirs += (Join-Path $base $rel)
  }
}
$excludeDirs += '__pycache__', '.git'
$null = robocopy $Source $Target /MIR /NFL /NDL /NJH /NJS /NP `
  /XD $excludeDirs `
  /XF .env *.tmp
if ($LASTEXITCODE -ge 8) { throw "robocopy falhou (codigo $LASTEXITCODE)." }
$global:LASTEXITCODE = 0

# data/: cria a pasta e copia apenas o .gitkeep; os JSONs do usuario ficam intactos.
New-Item -ItemType Directory -Force -Path (Join-Path $Target 'server\data') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Target 'server\logs') | Out-Null

# .env: a fonte da verdade e o do projeto. Copia se o destino nao existe ou se o do projeto e mais novo.
$srcEnv = Join-Path $Source '.env'
$dstEnv = Join-Path $Target '.env'
if (Test-Path $srcEnv) {
  if (-not (Test-Path $dstEnv) -or (Get-Item $srcEnv).LastWriteTime -gt (Get-Item $dstEnv).LastWriteTime) {
    Copy-Item $srcEnv $dstEnv -Force
    Write-Host '.env atualizado a partir do projeto.'
  }
}

Push-Location $Target
try {
  Step 'Instalando dependencias (npm install)'
  npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'npm install falhou.' }

  if (-not $SkipBuild) {
    Step 'Gerando o build do frontend'
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build falhou.' }
  }

  if (-not $SkipPython) {
    Step 'Preparando o Python do Spotify (.venv)'
    $py = $null
    foreach ($c in @('python', 'py')) { if (Get-Command $c -ErrorAction SilentlyContinue) { $py = $c; break } }
    if (-not $py) { throw 'Python nao encontrado. Instale o Python 3.11+ ou use -SkipPython.' }
    if (-not (Test-Path '.venv\Scripts\python.exe')) {
      if ($py -eq 'py') { py -3 -m venv .venv } else { & $py -m venv .venv }
    }
    & '.venv\Scripts\python.exe' -m pip install --disable-pip-version-check -q -r 'server\scripts\requirements.txt'
    if ($LASTEXITCODE -ne 0) { throw 'pip install falhou.' }
  }
} finally {
  Pop-Location
}

if (-not $SkipShortcut) {
  Step 'Criando o atalho na Area de Trabalho'
  $desktop = [Environment]::GetFolderPath('Desktop')
  $lnk = Join-Path $desktop 'Meuapp.lnk'
  $shell = New-Object -ComObject WScript.Shell
  $sc = $shell.CreateShortcut($lnk)
  $sc.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $sc.Arguments = '"' + (Join-Path $Target 'start.vbs') + '"'
  $sc.WorkingDirectory = $Target
  $sc.Description = 'Meuapp - Dashboard & Automacao Pessoal'
  $icon = Join-Path $Target 'assets\meuapp.ico'
  if (Test-Path $icon) { $sc.IconLocation = $icon }
  $sc.Save()
  # Mesmo identificador da janela do app (Chrome com perfil proprio): o Windows junta a janela com o
  # icone fixado e nao fixa mais o "Google Chrome" com a foto da sua conta.
  . (Join-Path $PSScriptRoot 'tools\set-shortcut-appid.ps1')
  Set-ShortcutAppId -Path $lnk -AppId $AppUserModelId
  Write-Host "Atalho criado: $lnk"
}

Write-Host "`nPronto. Instalado em $Target" -ForegroundColor Green
Write-Host "Chave do Gemini: edite o .env do projeto e rode este script de novo (ou edite direto $Target\.env)."
