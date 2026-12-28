$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Ensure uv is on PATH
$uvBin = Join-Path $env:USERPROFILE ".local\bin"
if (Test-Path $uvBin) {
    $env:PATH = "$uvBin;$env:PATH"
}

function Test-UnoPizzaHealth {
    try {
        $resp = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:8000/api/v1/utils/health-check/" -TimeoutSec 2
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

if (Test-UnoPizzaHealth) {
    Write-Host "[UnoPizza] Server dang chay san tai http://127.0.0.1:8000!" -ForegroundColor Green
    exit 0
}

Write-Host "[1/3] Kiem tra Docker & PostgreSQL..." -ForegroundColor Cyan
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    $dockerExe = Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"
    if (-not (Test-Path $dockerExe)) {
        $dockerExe = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    }
    if (Test-Path $dockerExe) {
        Write-Host "      Dang mo Docker Desktop..." -ForegroundColor Yellow
        Start-Process explorer.exe -ArgumentList $dockerExe
        for ($i = 0; $i -lt 45; $i++) {
            Start-Sleep -Seconds 2
            docker info *> $null
            if ($LASTEXITCODE -eq 0) { break }
        }
    }
}
docker compose up -d db --wait

Write-Host "[2/3] Kiem tra database migration..." -ForegroundColor Cyan
Push-Location (Join-Path $root "backend")
uv run --no-sync alembic upgrade head
Pop-Location

Write-Host "[3/3] Dang khoi chay server UnoPizza (http://127.0.0.1:8000)..." -ForegroundColor Cyan
$backendDir = Join-Path $root "backend"
Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/k", "title UnoPizza Server (Port 8000) && set PATH=$uvBin;%PATH% && cd /d `"$backendDir`" && uv run --no-sync fastapi dev app/main.py --host 0.0.0.0 --port 8000" `
    -WindowStyle Minimized

for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    if (Test-UnoPizzaHealth) {
        Write-Host "[UnoPizza] San sang tai http://127.0.0.1:8000!" -ForegroundColor Green
        exit 0
    }
}

Write-Host "[UnoPizza] Server dang khoi dong, vui long tai lai trinh duyet sau vai giay." -ForegroundColor Yellow
exit 0
