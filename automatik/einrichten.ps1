# KUHTIQ - automatische OneDrive-Ablage auf diesem Rechner einrichten (einmalig je Rechner und nach jedem Schlüsselwechsel - Pflicht).
# Ab Windows-Automatik 2: hebt einen Stopp ("GESTOPPT <RECHNER>.txt") auf - aber erst nach erfolgreichem Verbindungstest.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Security
$Daten = Join-Path $env:LOCALAPPDATA 'KUHTIQ'
$Skript = Join-Path $PSScriptRoot 'onedrive-ablage.ps1'
$Name = 'KUHTIQ OneDrive-Ablage'

Write-Host ''
Write-Host 'KUHTIQ - automatische OneDrive-Ablage einrichten' -ForegroundColor Yellow
Write-Host ''
Write-Host 'In der KUHTIQ-App: Einstellungen > Abgleich > "Link kopieren".'
Write-Host 'Dann hier mit Rechtsklick einfuegen und Enter druecken.'
Write-Host ''
$link = Read-Host 'Geraete-Link'
$t = $link.Trim()
if ($t -match '#verbinden=(.+)$') { $t = [uri]::UnescapeDataString($Matches[1]).Trim() }
if ($t -notmatch '^([A-Za-z0-9_-]{30,})\.([A-Za-z0-9]{20,})$') { Write-Host 'Das ist kein gueltiger Geraete-Link. Bitte nochmal "Einrichten.cmd" starten.' -ForegroundColor Red; exit 1 }
$url = 'https://script.google.com/macros/s/' + $Matches[1] + '/exec'
$key = $Matches[2]

Write-Host 'Pruefe die Verbindung zum Server ...'
$Rechner = (($env:COMPUTERNAME -replace '[^\w-]', '') + '')
$body = [Text.Encoding]::UTF8.GetBytes((@{ key = $key; cmd = 'ping'; rechner = $Rechner } | ConvertTo-Json -Compress))
$r = Invoke-RestMethod -Uri $url -Method Post -ContentType 'text/plain; charset=utf-8' -Body $body -TimeoutSec 120 -UseBasicParsing
if (-not $r.ok) { Write-Host ('Server lehnt ab: ' + $r.err + ' - ein bestehender Stopp bleibt bestehen. Bitte den Link neu aus der App kopieren.') -ForegroundColor Red; exit 1 }
Write-Host ('Server erreichbar (Version ' + $r.version + ').') -ForegroundColor Green

New-Item -ItemType Directory -Force -Path $Daten | Out-Null
$geheim = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($Matches[1] + '.' + $key), $null, 'CurrentUser')
[IO.File]::WriteAllBytes((Join-Path $Daten 'verbindung.dat'), $geheim)
$link = $null; $t = $null; $key = $null
Write-Host 'Verbindung verschluesselt auf diesem Rechner gespeichert (nicht in OneDrive).'
# Stopp aufheben (Verbindungstest war erfolgreich)
$warGestoppt = Test-Path -LiteralPath (Join-Path $Daten 'gestoppt.json')
foreach ($f in @((Join-Path $Daten 'gestoppt.json'), (Join-Path $Daten 'schluesselfehler.txt'), (Join-Path $PSScriptRoot ('GESTOPPT ' + $Rechner + '.txt')))) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force } }
if ($warGestoppt) { Write-Host 'Stopp aufgehoben - die Automatik laeuft wieder.' -ForegroundColor Green }

$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$arg = '--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $Skript + '"'
$aktion = New-ScheduledTaskAction -Execute $conhost -Argument $arg
$ausloeser = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$einst = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $Name -Action $aktion -Trigger $ausloeser -Settings $einst -Description 'Legt neue KUHTIQ-Eingangsbelege alle 15 Minuten im OneDrive-Ordner ab (auch wenn die App zu ist).' -Force | Out-Null
Write-Host ('Aufgabe "' + $Name + '" eingerichtet: alle 15 Minuten (holt verpasste Laeufe nach dem Einschalten nach).') -ForegroundColor Green

Write-Host 'Erster Lauf ...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Skript
$stand = Join-Path $PSScriptRoot ('Letzter Lauf ' + $Rechner + '.txt')
if (Test-Path -LiteralPath $stand) { Write-Host (Get-Content -LiteralPath $stand -Raw -Encoding UTF8) -ForegroundColor Green }
$prot = Join-Path $PSScriptRoot ('Protokoll ' + $Rechner + '.txt')
if (Test-Path -LiteralPath $prot) { Get-Content -LiteralPath $prot -Encoding UTF8 -Tail 10 | ForEach-Object { Write-Host $_ } }
Write-Host ''
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot ('GESTOPPT ' + $Rechner + '.txt'))) { Write-Host 'ACHTUNG: Die Automatik ist weiterhin gestoppt - siehe Datei "GESTOPPT".' -ForegroundColor Red }
Write-Host 'Fertig. Dieses Fenster kannst du schliessen.' -ForegroundColor Yellow
