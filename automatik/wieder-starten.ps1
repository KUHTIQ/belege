# KUHTIQ - gestoppte Windows-Automatik wieder starten, wenn der gespeicherte Schlüssel doch richtig ist (z. B. nach einer Störung bei Google).
# Hebt den Stopp NUR nach erfolgreichem Verbindungstest auf. Ist der Schlüssel wirklich falsch: "Einrichten.cmd" ausführen.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Security
$Daten = Join-Path $env:LOCALAPPDATA 'KUHTIQ'
$Rechner = (($env:COMPUTERNAME -replace '[^\w-]', '') + '')
$StoppDat = Join-Path $Daten 'gestoppt.json'
$StoppDatei = Join-Path $PSScriptRoot ('GESTOPPT ' + $Rechner + '.txt')

Write-Host ''
Write-Host 'KUHTIQ - Windows-Automatik wieder starten' -ForegroundColor Yellow
Write-Host ''
$f = Join-Path $Daten 'verbindung.dat'
if (-not (Test-Path -LiteralPath $f)) { Write-Host 'Auf diesem Rechner ist noch nichts eingerichtet. Bitte "Einrichten.cmd" ausfuehren.' -ForegroundColor Red; exit 1 }
$t = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($f), $null, 'CurrentUser'))
$i = $t.IndexOf('.')
$url = 'https://script.google.com/macros/s/' + $t.Substring(0, $i) + '/exec'
$body = [Text.Encoding]::UTF8.GetBytes((@{ key = $t.Substring($i + 1); cmd = 'ping'; rechner = $Rechner } | ConvertTo-Json -Compress))
$t = $null
Write-Host 'Pruefe die Verbindung zum Server ...'
try { $r = Invoke-RestMethod -Uri $url -Method Post -ContentType 'text/plain; charset=utf-8' -Body $body -TimeoutSec 120 -UseBasicParsing }
catch { Write-Host 'Server nicht erreichbar (Internet oder Google gestoert). Der Stopp bleibt bestehen - spaeter nochmal versuchen.' -ForegroundColor Red; exit 1 }
if (-not $r.ok) { Write-Host ('Server lehnt ab: ' + $r.err + '. Der Stopp bleibt bestehen - bitte "Einrichten.cmd" ausfuehren und den Link neu aus der App einfuegen.') -ForegroundColor Red; exit 1 }
Write-Host ('Verbindung in Ordnung (Server-Version ' + $r.version + ').') -ForegroundColor Green
foreach ($x in @($StoppDat, (Join-Path $Daten 'schluesselfehler.txt'), $StoppDatei)) { if (Test-Path -LiteralPath $x) { Remove-Item -LiteralPath $x -Force } }
Write-Host 'Stopp aufgehoben. Lauf ...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'onedrive-ablage.ps1')
$stand = Join-Path $PSScriptRoot ('Letzter Lauf ' + $Rechner + '.txt')
if (Test-Path -LiteralPath $stand) { Write-Host (Get-Content -LiteralPath $stand -Raw -Encoding UTF8) -ForegroundColor Green }
Write-Host ''
Write-Host 'Fertig. Dieses Fenster kannst du schliessen.' -ForegroundColor Yellow
