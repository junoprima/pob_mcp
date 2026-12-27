# Sets up the downloaded PoE2 Studio in the folder it was extracted to. Can be run again: it keeps builds, reports and settings.
param([string]$Pob, [string]$ShortcutDir, [switch]$NoShortcut, [switch]$NoStart, [switch]$NoAsk)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
. "$PSScriptRoot\find-pob.ps1"
$root = Split-Path $PSScriptRoot
$download = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest'

function Select-Pob {
	if ($Pob) { if (Test-Pob $Pob) { return $Pob.TrimEnd('\') }; throw "ไม่พบ Path of Building ของ PoE2 ใน $Pob" }
	$saved = Get-SavedPob
	if (Test-Pob $saved) { return $saved }
	$found = @(Find-Pob)
	if ($found.Count -eq 1 -or ($found.Count -and $NoAsk)) { return $found[0] }
	if ($found.Count) {
		Write-Host 'พบ Path of Building (PoE2) หลายที่:'
		for ($i = 0; $i -lt $found.Count; $i++) { Write-Host "  $($i + 1). $($found[$i])" }
		do { $n = (Read-Host 'พิมพ์หมายเลขที่ต้องการใช้') -as [int] } until ($n -ge 1 -and $n -le $found.Count)
		return $found[$n - 1]
	}
	if (-not $NoAsk) {
		Write-Host 'หา Path of Building (PoE2) ไม่เจอ เลือกโฟลเดอร์ที่มีไฟล์ Launch.lua ในหน้าต่างที่เปิดขึ้น'
		Add-Type -AssemblyName System.Windows.Forms
		$box = New-Object Windows.Forms.FolderBrowserDialog
		$box.Description = 'เลือกโฟลเดอร์ Path of Building (PoE2) ที่มีไฟล์ Launch.lua'
		$top = New-Object Windows.Forms.Form -Property @{ TopMost = $true }
		while ($box.ShowDialog($top) -eq 'OK') { if (Test-Pob $box.SelectedPath) { return $box.SelectedPath }; Write-Host "โฟลเดอร์นี้ไม่ใช่ Path of Building ของ PoE2: $($box.SelectedPath)" }
	}
	throw "ต้องมี Path of Building (PoE2) ก่อน ดาวน์โหลดที่ $download แล้วเปิด Install.cmd อีกครั้ง"
}

# Keeps what was there before as .bak
function Write-Config($Path, $Text) {
	$file = Join-Path $root $Path
	if (Test-Path -LiteralPath $file) { if ([IO.File]::ReadAllText($file) -eq $Text) { return }; Copy-Item -LiteralPath $file "$file.bak" -Force }
	[void][IO.Directory]::CreateDirectory((Split-Path $file))
	[IO.File]::WriteAllText($file, $Text)
}
function Read-Template($Name) { [IO.File]::ReadAllText("$PSScriptRoot\config\$Name").Replace('{{ROOT}}', $root.Replace('\', '/')) }

# WScript.Shell, the usual way, cannot write a Thai folder name on most computers. The shell's own link object can, but only
# changes a file that is there: this starts from an empty shortcut (its 76 byte header)
function New-Shortcut($Folder) {
	$name = 'PoE2 Studio.lnk'; $exe = "$root\studio.exe"
	$empty = [byte[]]::new(76); $empty[0] = 0x4C
	([guid]'00021401-0000-0000-C000-000000000046').ToByteArray().CopyTo($empty, 4)
	[IO.File]::WriteAllBytes((Join-Path $Folder $name), $empty)
	try {
		$item = (New-Object -ComObject Shell.Application).NameSpace($Folder).ParseName($name)
		$link = $item.GetLink
		$link.Path = $exe; $link.WorkingDirectory = $root; $link.Save()
		if ($item.GetLink.Path -ne $exe) { throw 'Windows ไม่รับที่อยู่ของโฟลเดอร์นี้' }
	} catch { Remove-Item -LiteralPath (Join-Path $Folder $name); throw }
}

try {
	Write-Host "`nติดตั้ง PoE2 Studio`n"
	$source = Select-Pob
	Write-Host "[1/3] Path of Building: $source"
	[void][IO.Directory]::CreateDirectory("$root\.data")
	[IO.File]::WriteAllText("$root\.data\pob-source.txt", $source)

	Write-Host '[2/3] คัดลอกข้อมูลเกมจาก Path of Building (ประมาณ 460 MB ครั้งแรกอาจใช้เวลาสักครู่)'
	& "$PSScriptRoot\sync-pob.ps1" -Source $source -IfChanged | Out-Null
	$version = { param($f) if (Test-Path -LiteralPath $f) { [regex]::Match([IO.File]::ReadAllText($f), '<Version[^>]*number="([^"]+)"').Groups[1].Value } }
	if ((& $version "$root\pob2\manifest.xml") -ne (& $version "$source\manifest.xml")) { throw 'คัดลอกไม่สำเร็จ ปิด PoE2 Studio และแชท AI ทุกตัว แล้วเปิด Install.cmd อีกครั้ง (ถ้า Path of Building กำลังอัปเดต ให้เปิดมันหนึ่งครั้งก่อน)' }

	Write-Host '[3/3] ตั้งค่าให้ Claude Code และ Codex'
	$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
	$major = if ($node) { ("$(& $node.Source --version)" -replace '^v(\d+).*', '$1') -as [int] }
	$mcp = Read-Template 'mcp.json'; $toml = Read-Template 'codex.toml'
	if ($major -lt 20) {
		$studio = ($mcp | ConvertFrom-Json).mcpServers.studio
		$mcp = @{ mcpServers = @{ studio = $studio } } | ConvertTo-Json -Depth 5
		$toml = $toml.Substring($toml.IndexOf('[mcp_servers.studio]'))
		Write-Host '      ไม่พบ Node.js 20 ขึ้นไป: หน้าเว็บและ AI ผ่าน studio ใช้ได้ครบ'
		Write-Host '      ถ้าอยากได้ตัววิเคราะห์ละเอียดและหน้ารายงาน ให้ลง https://nodejs.org แล้วเปิด Install.cmd อีกครั้ง'
	}
	$rule = '//' + $source.Substring(0, 1).ToLower() + $source.Substring(2).Replace('\', '/')
	Write-Config '.mcp.json' $mcp
	Write-Config '.codex\config.toml' $toml
	Write-Config '.claude\settings.json' ((Read-Template 'claude-settings.json').Replace('{{POB}}', $rule))

	if (-not $NoShortcut) {
		$folders = if ($ShortcutDir) { $ShortcutDir } else { 'Desktop', 'Programs' | ForEach-Object { [Environment]::GetFolderPath($_) } }
		foreach ($f in $folders) { try { New-Shortcut $f } catch { Write-Host "      สร้างทางลัดไม่ได้ ($($_.Exception.Message)) เปิด studio.exe ในโฟลเดอร์นี้แทนได้" } }
	}
	Write-Host "`nเสร็จแล้ว ครั้งต่อไปเปิดจากไอคอน PoE2 Studio หรือ studio.exe`n"
	if (-not $NoStart) { Start-Process -FilePath "$root\studio.exe" -WorkingDirectory $root }
	exit 0
} catch {
	Write-Host "`nติดตั้งไม่สำเร็จ: $($_.Exception.Message)`n" -ForegroundColor Red
	exit 1
}
