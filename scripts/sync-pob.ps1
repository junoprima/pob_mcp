# Copies the engine files of the player's PoB (PoE2) into .\pob2. Reads the original, never writes to it.
# Left out on purpose: programs and updaters, Settings.xml (may hold login tokens), saved builds, loose images.
# The tree artwork (*.zst) is for the studio page.
# Which PoB: -Source, else POB_SOURCE, else the one setup.ps1 was told, else the first one found on this computer.
# -IfChanged (each start of the studio): copies only when the original has another version, and never stops the studio.
param([string]$Source, [switch]$IfChanged)
. "$PSScriptRoot\find-pob.ps1"
$dest = Join-Path (Split-Path $PSScriptRoot) 'pob2'
function Get-Version($file) { if (Test-Path -LiteralPath $file) { [regex]::Match([IO.File]::ReadAllText($file), '<Version[^>]*number="([^"]+)"').Groups[1].Value } }
try {
	if (-not $Source) { $Source = Get-SavedPob }
	if (-not $Source) { $Source = Find-Pob | Select-Object -First 1 }
	if (-not (Test-Pob $Source)) { throw "No Path of Building (PoE2) in '$Source'" }
	$old = Get-Version "$dest\manifest.xml"; $new = Get-Version "$Source\manifest.xml"
	if ($IfChanged) {
		if ($old -and $old -eq $new) { exit 0 }
		if (Test-Path -LiteralPath "$Source\Update\opFile.txt") { "Path of Building is in the middle of an update: open it once, then start the studio again"; exit 0 }
		"Path of Building changed ($old -> $new): copying it"
	}
	# manifest.xml goes last, so a copy that was cut short is done again next time
	robocopy $Source $dest *.lua *.json *.dll *.zip *.zst *.bin *.txt LICENSE.md /MIR /R:2 /W:1 /XD Builds Update SimpleGraphic Assets /XF manifest.xml Settings.xml poe_api_response.json SimpleGraphic.dll d3dcompiler_47.dll libGLESv2.dll libEGL.dll glfw3.dll /NFL /NDL /NJH /NP
	if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE): close the studio and the agents, then try again" }
	Copy-Item -LiteralPath "$Source\manifest.xml" $dest -ErrorAction Stop
	"PoB copy: $(Get-Version "$dest\manifest.xml")"
} catch {
	if (-not $IfChanged) { throw }
	Write-Warning "The PoB copy was not refreshed: $_"
}
exit 0
