$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $root '.tools\node'
if (Test-Path (Join-Path $nodeDir 'node.exe')) {
  $env:Path = "$nodeDir;" + $env:Path
}
Set-Location (Join-Path $root 'frontend')
npm run dev
