$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $root '.tools\node'
if (Test-Path (Join-Path $nodeDir 'node.exe')) {
  $env:Path = "$nodeDir;" + $env:Path
}
Set-Location (Join-Path $root 'backend')
if (-not (Test-Path (Join-Path $root '.env'))) {
  Copy-Item (Join-Path $root '.env.example') (Join-Path $root '.env')
}
node src/scripts/seed.js
node src/index.js
