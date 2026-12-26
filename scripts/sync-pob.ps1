# Copies the engine files of the portable PoB (PoE2) into .\pob2. Reads the original, never writes to it.
# Left out on purpose: programs and updaters, Settings.xml (may hold login tokens), saved builds, loose images.
# The tree artwork (*.zst) is for the studio page.
# Another place than the default: set POB_SOURCE, or give -Source.
# -IfChanged (each `npm run studio`): copies only when the original has another version, and never stops the studio.
param([string]$Source = $(if ($env:POB_SOURCE) { $env:POB_SOURCE } else { 'D:\Tools\Path of Building Community (PoE2)' }), [switch]$IfChanged)
$dest = Join-Path (Split-Path $PSScriptRoot) 'pob2'
function Get-Version($file) { if (Test-Path $file) { [regex]::Match((Get-Content $file -Raw), '<Version[^>]*number="([^"]+)"').Groups[1].Value } }
try {
	if (-not (Test-Path "$Source\Launch.lua")) { throw "No Path of Building in $Source" }
	$old = Get-Version "$dest\manifest.xml"; $new = Get-Version "$Source\manifest.xml"
	if ($IfChanged) {
		if ($old -and $old -eq $new) { exit 0 }
		if (Test-Path "$Source\Update\opFile.txt") { "Path of Building is in the middle of an update: open it once, then start the studio again"; exit 0 }
		"Path of Building changed ($old -> $new): copying it"
	}
	# manifest.xml goes last, so a copy that was cut short is done again next time
	robocopy $Source $dest *.lua *.json *.dll *.zip *.zst *.bin *.txt LICENSE.md /MIR /R:2 /W:1 /XD Builds Update SimpleGraphic Assets /XF manifest.xml Settings.xml poe_api_response.json SimpleGraphic.dll d3dcompiler_47.dll libGLESv2.dll libEGL.dll glfw3.dll /NFL /NDL /NJH /NP
	if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE): close the studio and the agents, then try again" }
	Copy-Item "$Source\manifest.xml" $dest -ErrorAction Stop
	"PoB copy: $(Get-Version "$dest\manifest.xml")"
} catch {
	if (-not $IfChanged) { throw }
	Write-Warning "The PoB copy was not refreshed: $_"
}
exit 0
