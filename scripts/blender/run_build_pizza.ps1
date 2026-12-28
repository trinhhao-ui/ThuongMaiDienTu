# Run UnoPizza Blender 3D Asset Builder headlessly on Windows
$ErrorActionPreference = 'Stop'

$blender = Get-Command blender -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $blender) {
    $candidates = @(
        Get-ChildItem 'C:\Users\Lenovo\.gemini\antigravity\scratch\tools\blender-*\blender.exe' -ErrorAction SilentlyContinue
        Get-ChildItem 'C:\Program Files\Blender Foundation\Blender *\blender.exe' -ErrorAction SilentlyContinue
    ) | Sort-Object FullName -Descending
    if ($candidates) {
        $blender = $candidates[0].FullName
    }
}

if (-not $blender) {
    Write-Error "Khong tim thay blender.exe. Hay cai Blender qua: winget install --id BlenderFoundation.Blender --exact"
    exit 1
}

$scriptPath = Join-Path $PSScriptRoot 'build_pizza_assets.py'
Write-Host "Using Blender: $blender"
& $blender --version | Select-Object -First 2
& $blender --background --python-exit-code 1 --python $scriptPath
exit $LASTEXITCODE
