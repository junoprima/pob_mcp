# Says where the player's own PoB (PoE2) keeps saved builds. Only reads.
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
. "$PSScriptRoot\find-pob.ps1"
$pob = Get-SavedPob
if (-not (Test-Pob $pob)) { $pob = Find-Pob | Select-Object -First 1 }
# A portable PoB keeps the player's files in its own folder, an installed one (installed.cfg) in Documents
$user = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Path of Building (PoE2)'
if ($pob -and -not (Test-Path -LiteralPath "$pob\installed.cfg") -and (Test-Path -LiteralPath "$pob\Builds")) { $user = $pob }
$builds = Join-Path $user 'Builds'
# "Build save path" of PoB's options: only this attribute is taken, the file may hold login tokens
if (Test-Path -LiteralPath "$user\Settings.xml") {
	$chosen = [Net.WebUtility]::HtmlDecode([regex]::Match([IO.File]::ReadAllText("$user\Settings.xml"), '\bbuildPath="([^"]+)"').Groups[1].Value)
	if ($chosen -and [IO.Path]::IsPathRooted($chosen) -and (Test-Path -LiteralPath $chosen)) { $builds = $chosen }
}
if (Test-Path -LiteralPath $builds) { $builds.TrimEnd('\') }
