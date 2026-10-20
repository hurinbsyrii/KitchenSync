param([switch]$SkipWeb)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$toolsDir = Join-Path $repoRoot '.tools'
$uvPath = Join-Path $toolsDir 'uv.exe'
$uvVersion = '0.13.4'
$uvChecksum = 'ccec7508a07d9933d7cb1261880633efcf1f30d6e6eddab21823f1dae6f23225'

if (-not $SkipWeb) {
    Push-Location $repoRoot
    try {
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    } finally { Pop-Location }
}

New-Item -ItemType Directory -Path $toolsDir -Force | Out-Null
if (-not (Test-Path -LiteralPath $uvPath)) {
    $archivePath = Join-Path $toolsDir 'uv.zip'
    Invoke-WebRequest -Uri "https://github.com/astral-sh/uv/releases/download/$uvVersion/uv-x86_64-pc-windows-msvc.zip" -OutFile $archivePath
    $actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $uvChecksum) { throw 'uv download checksum mismatch.' }
    Expand-Archive -LiteralPath $archivePath -DestinationPath $toolsDir -Force
}

$env:UV_PYTHON_INSTALL_DIR = Join-Path $toolsDir 'python'
$env:UV_CACHE_DIR = Join-Path $toolsDir 'uv-cache'
& $uvPath sync --project (Join-Path $repoRoot 'services/forecasting') --python 3.12 --locked
if ($LASTEXITCODE -ne 0) { throw 'Python environment setup failed.' }

foreach ($relativePath in @('.env', 'services/forecasting/.env')) {
    $target = if ($relativePath -eq '.env') { Join-Path $repoRoot '.env.local' } else { Join-Path $repoRoot $relativePath }
    $example = if ($relativePath -eq '.env') { Join-Path $repoRoot '.env.example' } else { "$target.example" }
    if (-not (Test-Path -LiteralPath $target)) { Copy-Item -LiteralPath $example -Destination $target }
}
Write-Host 'Environment ready. Add your service credentials to .env.local when available.'
Write-Host 'Run npm run dev and npm run dev:forecasting in separate terminals.'
