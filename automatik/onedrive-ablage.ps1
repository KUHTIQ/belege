# KUHTIQ - Eingangsbelege automatisch im OneDrive-Ordner ablegen.
# Läuft alle 15 Minuten über die Windows-Aufgabenplanung (Aufgabe "KUHTIQ OneDrive-Ablage"), auch wenn die App zu ist.
# Holt die Liste vom eigenen Server, legt fehlende Belege in dieselben Ordner wie Google Drive / die App
# und räumt verschobene Belege so auf wie die App (alte Kopie in den Papierkorb).
# Verbindung (Server-Adresse + Schlüssel) liegt verschlüsselt nur auf diesem Rechner (%LOCALAPPDATA%\KUHTIQ), nie in OneDrive.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName Microsoft.VisualBasic

$Projekt = Split-Path -Parent $PSScriptRoot          # ...\KUHTIQ Belege Projekt
$Daten   = Join-Path $env:LOCALAPPDATA 'KUHTIQ'
$Log     = Join-Path $PSScriptRoot ('Protokoll ' + $env:COMPUTERNAME + '.txt')
$MapDat  = Join-Path $Daten 'od-spiegel.json'
$Dtv     = '2 Bereit f' + [char]0x00FC + 'r DATEV'      # "2 Bereit für DATEV" (so unabhängig von der Datei-Kodierung)

function Log([string]$t) {
  $z = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' [' + $env:COMPUTERNAME + '] ' + $t
  try {
    Add-Content -LiteralPath $Log -Value $z -Encoding UTF8
    $alle = @(Get-Content -LiteralPath $Log -Encoding UTF8)
    if ($alle.Count -gt 600) { Set-Content -LiteralPath $Log -Value $alle[-500..-1] -Encoding UTF8 }
  } catch { }
}

function Verbindung {
  $f = Join-Path $Daten 'verbindung.dat'
  if (-not (Test-Path -LiteralPath $f)) { throw 'Noch nicht eingerichtet (bitte "Einrichten.cmd" ausfuehren).' }
  $t = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($f), $null, 'CurrentUser'))
  $i = $t.IndexOf('.')
  return @{ url = 'https://script.google.com/macros/s/' + $t.Substring(0, $i) + '/exec'; key = $t.Substring($i + 1) }
}

function Srv([string]$cmd, [hashtable]$mehr) {
  $b = @{ key = $script:V.key; cmd = $cmd }
  if ($mehr) { foreach ($k in $mehr.Keys) { $b[$k] = $mehr[$k] } }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($b | ConvertTo-Json -Compress))
  $r = Invoke-RestMethod -Uri $script:V.url -Method Post -ContentType 'text/plain; charset=utf-8' -Body $bytes -TimeoutSec 180 -UseBasicParsing
  if (-not $r.ok) { throw ('Server: ' + $r.err) }
  return $r
}

# gleiche Regeln wie die App (js/eingang.js › einPfad)
function Sauber([string]$s) { return ((($s -replace '[\\/:*?"<>|\r\n\t]+', ' ') -replace '\s+', ' ').Trim()) }
function Art($e) {
  if ($e.art) { return [string]$e.art }
  $n = [string]$e.dateiname
  if ((($n -replace '^\S+ \S+ - ', '') -match '^E-Mail ') -or ($n -match '- E-Mail ')) { return 'info' }
  return 'rechnung'
}
function Pfad($e) {
  if (-not $e.dateiname) { return $null }
  $d = [string]$e.datum
  switch ([string]$e.status) {
    'hochgeladen' {
      $q = 'Q' + ([math]::Floor(([int]$d.Substring(5, 2) - 1) / 3) + 1)
      $typ = if ($e.typ) { [string]$e.typ } else { 'Ohne Typ' }
      return @('Eingangsbelege', '3 Hochgeladen', $d.Substring(0, 4), $q, $typ, [string]$e.dateiname)
    }
    'eigen' { return @('Eingangsbelege', '5 Selbst ablegen', [string]$e.dateiname) }
    'geprueft' {
      if (@('rechnung', 'gutschrift') -contains (Art $e)) { return @('Eingangsbelege', $Dtv, [string]$e.typ, [string]$e.dateiname) }
      $l = Sauber ([string]$e.lieferant); if (-not $l) { $l = 'Unbekannt' }
      return @('Eingangsbelege', '4 Info & Korrespondenz', $l, [string]$e.dateiname)
    }
  }
  return $null
}
function Voll([string]$rel) { return (Join-Path $Projekt ($rel -replace '/', '\')) }
function Papierkorb([string]$rel) {
  $f = Voll $rel
  if (Test-Path -LiteralPath $f -PathType Leaf) {
    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin')
    Log ('verschoben/ersetzt, alte Kopie in den Papierkorb: ' + $rel)
  }
}

$mutex = New-Object Threading.Mutex($false, 'Local\KUHTIQ-OneDrive-Ablage')
if (-not $mutex.WaitOne(0)) { exit 0 }   # läuft schon
try {
  New-Item -ItemType Directory -Force -Path $Daten | Out-Null
  $script:V = Verbindung
  $map = @{}
  if (Test-Path -LiteralPath $MapDat) {
    $o = Get-Content -LiteralPath $MapDat -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($o) { foreach ($p in $o.PSObject.Properties) { $map[$p.Name] = [string]$p.Value } }
  }
  $liste = @((Srv 'eingang' $null).liste)
  $n = 0; $fehler = 0; $soll = @{}
  foreach ($e in $liste) {
    $p = Pfad $e
    $key = if ($p) { $p -join '/' } else { '' }
    if ($key) { $soll[$key.ToLower()] = 1 }
    $alt = if ($map.ContainsKey([string]$e.id)) { $map[[string]$e.id] } else { '' }
    if ($alt -eq $key -and ($key -eq '' -or (Test-Path -LiteralPath (Voll $key)))) { continue }
    try {
      if ($alt -and $alt -ne $key) { Papierkorb $alt }
      if ($e.status -eq 'hochgeladen' -and $e.typ) { Papierkorb ('Eingangsbelege/' + $Dtv + '/' + $e.typ + '/' + $e.dateiname) }
      if (-not $key) { $map.Remove([string]$e.id); continue }
      $ziel = Voll $key
      if (-not (Test-Path -LiteralPath $ziel)) {
        $j = Srv 'eingangDatei' @{ id = [string]$e.id }
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ziel) | Out-Null
        $tmp = $ziel + '.laden'
        [IO.File]::WriteAllBytes($tmp, [Convert]::FromBase64String([string]$j.b64))
        Move-Item -LiteralPath $tmp -Destination $ziel -Force
        $n++; Log ('abgelegt: ' + $key)
      }
      $map[[string]$e.id] = $key
    } catch { $fehler++; Log ('FEHLER bei ' + $e.dateiname + ': ' + $_.Exception.Message) }
  }
  ($map | ConvertTo-Json -Depth 3) | Set-Content -LiteralPath $MapDat -Encoding UTF8

  # Dateien im Ordner, die zu keinem Beleg mehr passen (z. B. alter Name nach Korrektur) - nur auflisten, nichts löschen
  $basis = Join-Path $Projekt 'Eingangsbelege'
  $fremd = @()
  foreach ($u in @('3 Hochgeladen', $Dtv, '4 Info & Korrespondenz', '5 Selbst ablegen')) {
    $d = Join-Path $basis $u
    if (Test-Path -LiteralPath $d) {
      foreach ($f in (Get-ChildItem -LiteralPath $d -File -Recurse)) {
        $rel = 'Eingangsbelege/' + ($f.FullName.Substring($basis.Length + 1) -replace '\\', '/')
        if (-not $soll.ContainsKey($rel.ToLower()) -and $f.Extension -ne '.laden') { $fremd += $rel }
      }
    }
  }
  $txt = Join-Path $PSScriptRoot 'Nicht zugeordnet.txt'
  if ($fremd.Count) {
    $kopf = 'Diese Dateien liegen im OneDrive-Ordner, passen aber zu keinem Beleg mehr (meist alter Name nach einer Korrektur). Bitte pruefen und ggf. selbst loeschen.'
    $neu = (@($kopf, '') + ($fremd | Sort-Object)) -join "`r`n"
    $bisher = if (Test-Path -LiteralPath $txt) { (Get-Content -LiteralPath $txt -Raw -Encoding UTF8).Trim() } else { '' }
    if ($bisher -ne $neu.Trim()) { Set-Content -LiteralPath $txt -Value $neu -Encoding UTF8 }
  } elseif (Test-Path -LiteralPath $txt) { Remove-Item -LiteralPath $txt }

  if ($n -or $fehler) { Log ('Lauf fertig: ' + $n + ' abgelegt, ' + $fehler + ' Fehler, ' + $liste.Count + ' Belege auf dem Server') }
  $stand = (Get-Date -Format 'dd.MM.yyyy HH:mm') + ' - ' + $liste.Count + ' Belege geprueft, ' + $n + ' neu abgelegt, ' + $fehler + ' Fehler, ' + $fremd.Count + ' nicht zugeordnet'
  Set-Content -LiteralPath (Join-Path $PSScriptRoot ('Letzter Lauf ' + $env:COMPUTERNAME + '.txt')) -Value $stand -Encoding UTF8
}
catch { Log ('FEHLER: ' + $_.Exception.Message) }
finally { $mutex.ReleaseMutex() }
