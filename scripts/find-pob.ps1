# Finds the player's own Path of Building (PoE2). Only reads.

# The PoE1 version has the same files: only the name inside tells them apart
function Test-Pob($Dir) {
	if (-not $Dir) { return $false }
	$launch = Join-Path $Dir 'Launch.lua'
	(Test-Path -LiteralPath $launch) -and (Test-Path -LiteralPath (Join-Path $Dir 'lua51.dll')) -and ([IO.File]::ReadAllText($launch) -match 'APP_NAME\s*=\s*"[^"]*PoE2')
}

# The folder said by POB_SOURCE or by an earlier setup
function Get-SavedPob {
	if ($env:POB_SOURCE) { return $env:POB_SOURCE }
	$file = Join-Path (Split-Path $PSScriptRoot) '.data\pob-source.txt'
	if (Test-Path -LiteralPath $file) { [IO.File]::ReadAllText($file).Trim() }
}

function Find-Pob {
	$dirs = @()
	# Installed: Windows knows the folder
	foreach ($key in 'HKCU:\Software', 'HKLM:\Software', 'HKLM:\Software\WOW6432Node') {
		Get-ItemProperty "$key\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue | Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Path of Building*' -and $_.PSObject.Properties['InstallLocation'] } | ForEach-Object { $dirs += "$($_.InstallLocation)".Trim('"') }
	}
	$dirs += "$env:APPDATA\Path of Building Community (PoE2)", "$env:ProgramData\Path of Building Community (PoE2)"
	# Portable: the usual places
	$parents = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('MyDocuments'), "$env:USERPROFILE\Downloads", $env:LOCALAPPDATA)
	foreach ($d in [IO.DriveInfo]::GetDrives()) { if ($d.DriveType -eq 'Fixed' -and $d.IsReady) { foreach ($p in '', 'Tools', 'Games', 'Program Files', 'Program Files (x86)') { $parents += Join-Path $d.Name $p } } }
	foreach ($p in $parents) { if ($p -and (Test-Path -LiteralPath $p)) { $dirs += Get-ChildItem -LiteralPath $p -Directory -Filter '*Building*' -ErrorAction SilentlyContinue | ForEach-Object FullName } }
	$seen = @{}
	foreach ($d in $dirs) { if ($d) { $d = $d.TrimEnd('\'); if (-not $seen[$d]) { $seen[$d] = $true; if (Test-Pob $d) { $d } } } }
}
