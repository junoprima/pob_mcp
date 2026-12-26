# Copies the engine files of the portable PoB (PoE2) into .\pob2. Reads the original, never writes to it.
# Left out on purpose: programs and updaters, Settings.xml (may hold login tokens), saved builds, loose images.
# The tree artwork (*.zst) is for the studio page.
param([string]$Source = 'D:\Tools\Path of Building Community (PoE2)')
$dest = Join-Path (Split-Path $PSScriptRoot) 'pob2'
if (-not (Test-Path "$Source\Launch.lua")) { throw "No Path of Building in $Source" }
robocopy $Source $dest *.lua *.json *.dll *.zip *.zst *.bin *.txt manifest.xml LICENSE.md /MIR /XD Builds Update SimpleGraphic Assets /XF Settings.xml poe_api_response.json SimpleGraphic.dll d3dcompiler_47.dll libGLESv2.dll libEGL.dll glfw3.dll /NFL /NDL /NJH /NP
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
$global:LASTEXITCODE = 0
"PoB copy: $([regex]::Match((Get-Content "$dest\manifest.xml" -Raw), '<Version[^>]*number="([^"]+)"').Groups[1].Value)"
