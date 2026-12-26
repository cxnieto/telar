#Requires -Version 7
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Falta Node.js 22 o superior: winget install --id OpenJS.NodeJS.LTS -e' }
if ([int](node -p 'process.versions.node.split(".")[0]') -lt 22) { throw 'Node.js debe ser 22 o superior.' }
npm.cmd ci
if ($LASTEXITCODE) { throw 'npm ci falló' }
npm.cmd test
if ($LASTEXITCODE) { throw 'Fallaron las pruebas' }
npm.cmd run dist
if ($LASTEXITCODE) { throw 'No se pudo crear el instalador' }
Start-Process (Get-ChildItem release/*Setup*.exe | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
