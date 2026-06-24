$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$manifestPath = Join-Path $root "module.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$dist = Join-Path $root "dist"
$archive = Join-Path $dist "inventory-managment-system-base.zip"

if (-not $manifest.version) {
  throw "module.json does not contain a version."
}

if (-not (Test-Path -LiteralPath $dist)) {
  New-Item -ItemType Directory -Path $dist | Out-Null
}

if (Test-Path -LiteralPath $archive) {
  Remove-Item -LiteralPath $archive
}

$releaseFiles = @(
  (Join-Path $root "module.json"),
  (Join-Path $root "README.md"),
  (Join-Path $root "CHANGELOG.md"),
  (Join-Path $root "LICENSE"),
  (Join-Path $root "scripts"),
  (Join-Path $root "styles")
)

Compress-Archive -LiteralPath $releaseFiles -DestinationPath $archive -CompressionLevel Optimal

Write-Host "Built Foundry module v$($manifest.version):"
Write-Host $archive
