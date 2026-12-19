# KUHTIQ - Eingangsbelege automatisch im OneDrive-Ordner ablegen (Windows-Automatik 2, ab Paket A Teil 2).
# Läuft alle 15 Minuten über die Windows-Aufgabenplanung (Aufgabe "KUHTIQ OneDrive-Ablage"), auch wenn die App zu ist.
# Holt die Liste vom eigenen Server, legt fehlende Belege in dieselben Ordner wie Google Drive / die App
# und räumt verschobene Belege so auf wie die App (alte Kopie in den Papierkorb).
# Verbindung (Server-Adresse + Schlüssel) liegt verschlüsselt nur auf diesem Rechner (%LOCALAPPDATA%\KUHTIQ), nie in OneDrive.
# Ab Version 2:
#  - M-A10: Nach 3 Antworten "Falscher Schlüssel" hintereinander STOPPT die Automatik (fragt den Server nicht mehr) und meldet das
#    dauerhaft: Datei "GESTOPPT <RECHNER>.txt" hier im Ordner, "Letzter Lauf", Protokoll, einmalige Windows-Meldung, Hinweis in der App.
#    Netz- oder Google-Fehler zählen nie als Schlüsselfehler. Aufheben: "Einrichten.cmd" (neuer Link) oder "Wieder starten.cmd".
#  - M-A05: Wächter - prüft das Lebenszeichen des Servers (Einsammeln, 7-Uhr-Routine) und meldet sich mit eigenem Lebenszeichen.
#  - M-A04: kopiert die neueste Tagessicherung des Servers nach "Sicherungen\Server\Tag JJJJ-MM-TT" (nur der zuständige Rechner laut
#    "Sicherungsrechner.txt"; Manifest-SHA-256 gegen den Referenzwert des Servers, jede Datei gegen das Manifest; vorhandene Kopien bei jedem Lauf geprüft)
#    und vergleicht einmal je Sicherung die Belegdateien im OneDrive-Ordner mit Google Drive (MD5, nur Änderungserkennung).
#  - M-A07: behält dort die letzten 30 Tagessicherungen + die erste jedes Monats (Rest in den Papierkorb).
# In Protokollen und Meldungen stehen nie Schlüssel oder Verbindungslinks.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName Microsoft.VisualBasic

$SkriptVersion = '2-1'
$Projekt = Split-Path -Parent $PSScriptRoot          # ...\KUHTIQ Belege Projekt
$Daten   = Join-Path $env:LOCALAPPDATA 'KUHTIQ'
$Rechner = (($env:COMPUTERNAME -replace '[^\w-]', '') + '')
if ($Rechner.Length -gt 15) { $Rechner = $Rechner.Substring(0, 15) }   # Windows-Rechnernamen haben max. 15 Zeichen (Server nimmt nur solche an)
$Log     = Join-Path $PSScriptRoot ('Protokoll ' + $Rechner + '.txt')
$StandDatei = Join-Path $PSScriptRoot ('Letzter Lauf ' + $Rechner + '.txt')
$StoppDatei = Join-Path $PSScriptRoot ('GESTOPPT ' + $Rechner + '.txt')
$AbwDatei   = Join-Path $PSScriptRoot ('Abweichungen ' + $Rechner + '.txt')
$MapDat  = Join-Path $Daten 'od-spiegel.json'
$StoppDat = Join-Path $Daten 'gestoppt.json'          # maßgeblicher Stoppzustand (lokal, nicht in OneDrive)
$FehlDat  = Join-Path $Daten 'schluesselfehler.txt'   # Anzahl aufeinanderfolgender Schlüsselfehler
$ZustDat  = Join-Path $Daten 'zustand.json'           # letzte Sicherungskopie, Abweichungen, gemeldete Warnungen
$ZustDatei = Join-Path $PSScriptRoot 'Sicherungsrechner.txt'   # EIN zuständiger Rechner kopiert/räumt Tagessicherungen (rechnerübergreifend über OneDrive)
$Dtv     = '2 Bereit f' + [char]0x00FC + 'r DATEV'      # "2 Bereit für DATEV" (so unabhängig von der Datei-Kodierung)
$SchluesselFehlerMax = 3

# Schlüssel und Verbindungslinks nie in Protokolle/Meldungen. Korrektur Gegenprüfung 19.12.: der tatsächliche Schlüssel wird
# ausdrücklich entfernt (der 24-stellige Schlüssel fiel nicht unter die frühere 30-Zeichen-Regel); zusätzlich jede Zeichenkette ab 20 Zeichen.
function Sicher([string]$t) {
  if ($script:V -and $script:V.key -and ([string]$script:V.key).Length -ge 8) { $t = $t.Replace([string]$script:V.key, '<Schluessel>') }
  return (($t -replace 'https?://\S+', '<Adresse>') -replace '[A-Za-z0-9_-]{20,}', '<...>')
}
function Log([string]$t) {
  $z = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' [' + $Rechner + '] ' + (Sicher $t)
  try {
    Add-Content -LiteralPath $Log -Value $z -Encoding UTF8
    $alle = @(Get-Content -LiteralPath $Log -Encoding UTF8)
    if ($alle.Count -gt 600) { Set-Content -LiteralPath $Log -Value $alle[-500..-1] -Encoding UTF8 }
  } catch { }
}
function Stand([string]$t) { try { Set-Content -LiteralPath $StandDatei -Value (Sicher $t) -Encoding UTF8 } catch { } }
# Einmalige Windows-Meldung (Sprechblase unten rechts). Gelingt sie nicht, steht es trotzdem in Datei, Protokoll und App.
function Meldung([string]$titel, [string]$text) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $n = New-Object System.Windows.Forms.NotifyIcon
    $n.Icon = [System.Drawing.SystemIcons]::Warning
    $n.Visible = $true
    $n.ShowBalloonTip(30000, $titel, (Sicher $text), [System.Windows.Forms.ToolTipIcon]::Warning)
    Start-Sleep -Seconds 10
    $n.Dispose()
  } catch { Log ('Windows-Meldung nicht moeglich: ' + $_.Exception.Message) }
}
function JsonLesen([string]$f) { if (Test-Path -LiteralPath $f) { try { return (Get-Content -LiteralPath $f -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { } } return $null }
function JsonSchreiben([string]$f, $o) { ($o | ConvertTo-Json -Depth 5) | Set-Content -LiteralPath $f -Encoding UTF8 }

function Verbindung {
  $f = Join-Path $Daten 'verbindung.dat'
  if (-not (Test-Path -LiteralPath $f)) { throw 'Noch nicht eingerichtet (bitte "Einrichten.cmd" ausfuehren).' }
  $t = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($f), $null, 'CurrentUser'))
  $i = $t.IndexOf('.')
  return @{ url = 'https://script.google.com/macros/s/' + $t.Substring(0, $i) + '/exec'; key = $t.Substring($i + 1) }
}

# Nur die Antwort "Falscher Schlüssel" zählt für den Stopp (erkennbar an der Kennung SCHLUESSELFEHLER)
function Srv([string]$cmd, [hashtable]$mehr) {
  $b = @{ key = $script:V.key; cmd = $cmd; rechner = $Rechner }
  if ($mehr) { foreach ($k in $mehr.Keys) { $b[$k] = $mehr[$k] } }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($b | ConvertTo-Json -Compress -Depth 5))
  $r = Invoke-RestMethod -Uri $script:V.url -Method Post -ContentType 'text/plain; charset=utf-8' -Body $bytes -TimeoutSec 180 -UseBasicParsing
  if (-not $r.ok) {
    if ([string]$r.err -match '^Falscher Schl') { throw 'SCHLUESSELFEHLER Server: Falscher Schluessel' }
    throw ('Server: ' + $r.err)
  }
  return $r
}
function Stoppen {
  $seit = Get-Date -Format 'dd.MM.yyyy HH:mm'
  JsonSchreiben $StoppDat @{ seit = (Get-Date).ToString('o'); grund = 'Falscher Schluessel (' + $SchluesselFehlerMax + 'x nacheinander)' }
  StoppAnzeigen $seit
  Log ('GESTOPPT: Server lehnt den Schluessel dieses Rechners ' + $SchluesselFehlerMax + 'x nacheinander ab. Keine weiteren Anfragen bis "Einrichten.cmd" oder "Wieder starten.cmd".')
  Meldung 'KUHTIQ Automatik gestoppt' ('Der Server lehnt den Schluessel dieses Rechners ab. Im Projektordner "Automatik > Einrichten.cmd" ausfuehren.')
}
function StoppAnzeigen([string]$seit) {
  $txt = @(
    ('GESTOPPT seit ' + $seit + ' - der Server lehnt den Schluessel dieses Rechners ab (' + $SchluesselFehlerMax + ' Versuche nacheinander).'),
    'Abhilfe: in diesem Ordner "Einrichten.cmd" ausfuehren und den Geraete-Link aus der App einfuegen (Einstellungen > Abgleich > Link kopieren).',
    'War der Schluessel doch richtig (z. B. Stoerung bei Google): "Wieder starten.cmd" ausfuehren.',
    ('Rechner: ' + $Rechner)
  ) -join "`r`n"
  try { if (-not (Test-Path -LiteralPath $StoppDatei) -or ((Get-Content -LiteralPath $StoppDatei -Raw -Encoding UTF8).Trim() -ne $txt.Trim())) { Set-Content -LiteralPath $StoppDatei -Value $txt -Encoding UTF8 } } catch { }
  Stand ((Get-Date -Format 'dd.MM.yyyy HH:mm') + ' - GESTOPPT seit ' + $seit + ' (falscher Schluessel) - "Einrichten.cmd" ausfuehren')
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
function Sha256Datei([string]$f) { return (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLower() }
function Md5Datei([string]$f) { return (Get-FileHash -LiteralPath $f -Algorithm MD5).Hash.ToLower() }

# M-A04 (Korrektur Gegenprüfung 19.12.): Tagessicherung nach OneDrive.
#  - Nur EIN Rechner ist zuständig (Datei "Automatik\Sicherungsrechner.txt", wird beim ersten Lauf mit dem eigenen Namen angelegt;
#    zum Wechseln den Namen dort ändern). Nur er holt, legt ab und räumt auf. Andere Rechner prüfen eine vorhandene Kopie nur (lesen).
#  - Jeder Rechner hat seinen EIGENEN temporären Ordner (".laden <Tag> <RECHNER>"); fremde temporäre Ordner werden nie angefasst.
#  - Veröffentlichung per [IO.Directory]::Move: schlägt fehl, wenn der Zielordner schon existiert → vorhandene Kopie wird geprüft, nie ersetzt.
#  - Vorhandene Sicherungen werden bei jedem Lauf vollständig geprüft: SHA-256 des Manifests gegen den Referenzwert des Servers,
#    jede Datei gegen ihr SHA-256 im Manifest, notwendige Dateien vorhanden. Fehlerhafte Kopien werden beiseitegelegt (umbenannt), nie gelöscht.
function Zustaendig {
  $ich = $Rechner.ToUpper()
  if (-not (Test-Path -LiteralPath $ZustDatei)) { try { Set-Content -LiteralPath $ZustDatei -Value $ich -Encoding UTF8 } catch { } }
  $wer = ''
  try { $wer = ((Get-Content -LiteralPath $ZustDatei -Raw -Encoding UTF8) -replace '[^\w-]', '').ToUpper() } catch { }
  return ($wer -eq $ich)
}
function SicherungPruefenLokal([string]$ordner, [string]$refSha) {
  $f = @()
  $mf = Join-Path $ordner 'manifest.json'
  if (-not (Test-Path -LiteralPath $mf -PathType Leaf)) { return @('manifest.json fehlt') }
  if ((Sha256Datei $mf) -ne $refSha) { $f += 'manifest.json passt nicht zum Referenzwert des Servers' }
  $m = $null
  try { $m = Get-Content -LiteralPath $mf -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return @($f + 'manifest.json nicht lesbar') }
  if ($m.vollstaendig -ne $true) { $f += 'Sicherung nicht als vollstaendig markiert' }
  foreach ($nn in @($m.notwendig | Where-Object { $_ })) {
    $d = @($m.dateien | Where-Object { [string]$_.name -eq [string]$nn })
    if (-not $d.Count -or $d[0].fehlt) { $f += ([string]$nn + ' fehlt (notwendig)') }
  }
  foreach ($d in $m.dateien) {
    if ($d.fehlt) { continue }
    $n = [string]$d.name
    if ($n -notmatch '^[\w.-]+$') { $f += 'ungueltiger Dateiname im Manifest'; continue }
    $p = Join-Path $ordner $n
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { $f += ($n + ' fehlt') }
    elseif ((Sha256Datei $p) -ne ([string]$d.sha256).ToLower()) { $f += ($n + ' Pruefsumme abweichend') }
  }
  return $f
}
function SicherungKopieren($zustand, $map, $lokal) {
  $name = [string]$zustand.manifest
  if (-not $name -or $name -notmatch '^Tag \d{4}-\d{2}-\d{2}$') { return }
  $ref = ([string]$zustand.manifestSha).ToLower()
  if ($ref -notmatch '^[0-9a-f]{64}$') { throw 'Server liefert keinen Referenzwert fuer das Manifest' }
  $basis = Join-Path $Projekt 'Sicherungen\Server'
  $ziel = Join-Path $basis $name
  $zust = Zustaendig
  if (Test-Path -LiteralPath $ziel) {
    $f = @(SicherungPruefenLokal $ziel $ref)
    if (-not $f.Count) { $lokal.sicherung = $name.Substring(4); return }   # vorhanden und vollständig geprüft
    if (-not $zust) { throw ('Tagessicherung ' + $name + ' in OneDrive fehlerhaft: ' + ($f -join '; ') + ' (zustaendig ist der Sicherungsrechner)') }
    $bei = $name + ' (fehlerhaft ' + $Rechner + ' ' + (Get-Date -Format 'yyyyMMdd-HHmmss') + ')'
    Log ('FEHLER vorhandene Tagessicherung ' + $name + ': ' + ($f -join '; ') + ' - beiseite gelegt als "' + $bei + '", wird neu geholt')
    Rename-Item -LiteralPath $ziel -NewName $bei
    $lokal.sicherung = ''
  }
  if (-not $zust) { return }   # nicht zuständig: nichts ablegen
  $s = Srv 'sicherungHolen' $null
  if ($s.keine -or [string]$s.ordner -ne $name) { return }
  if (([string]$s.manifestSha).ToLower() -ne $ref) { throw ('Tagessicherung ' + $name + ': Referenzwert des Servers uneinheitlich') }
  New-Item -ItemType Directory -Force -Path $basis | Out-Null
  $tmp = Join-Path $basis ('.laden ' + $name + ' ' + $Rechner)   # nur der eigene temporäre Ordner
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  foreach ($d in $s.dateien) {
    $n = [string]$d.name; if ($n -notmatch '^[\w.-]+$') { continue }
    [IO.File]::WriteAllBytes((Join-Path $tmp $n), [Convert]::FromBase64String([string]$d.b64))
  }
  $falsch = @(SicherungPruefenLokal $tmp $ref)
  if ($falsch.Count) {
    Log ('FEHLER Tagessicherung ' + $name + ': ' + ($falsch -join '; ') + ' - Kopie verworfen')
    Remove-Item -LiteralPath $tmp -Recurse -Force
    throw ('Tagessicherung ' + $name + ' passt nicht zum Manifest')
  }
  try { [IO.Directory]::Move($tmp, $ziel) }
  catch {
    # Zielordner inzwischen vorhanden (z. B. per OneDrive von einem anderen Rechner): eigene Kopie verwerfen, vorhandene prüfen, nie ersetzen
    Remove-Item -LiteralPath $tmp -Recurse -Force
    $f2 = @(SicherungPruefenLokal $ziel $ref)
    if ($f2.Count) { throw ('Tagessicherung ' + $name + ' bereits vorhanden, aber fehlerhaft: ' + ($f2 -join '; ')) }
    Log ('Tagessicherung ' + $name + ' war bereits vorhanden und ist geprueft')
    $lokal.sicherung = $name.Substring(4); return
  }
  $nach = @(SicherungPruefenLokal $ziel $ref)
  if ($nach.Count) { throw ('Tagessicherung ' + $name + ' nach dem Ablegen fehlerhaft: ' + ($nach -join '; ')) }
  Log ('Tagessicherung kopiert und geprueft: Sicherungen\Server\' + $name)
  $lokal.sicherung = $name.Substring(4)

  # Drive <-> OneDrive: Belegdateien gegen MD5 aus dem Register (nur Änderungserkennung)
  $m = Get-Content -LiteralPath (Join-Path $ziel 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $abw = @()
  foreach ($b in $m.belegdateien) {
    if (-not $b.md5_aenderungserkennung) { continue }
    $id = [string]$b.id
    if (-not $map.ContainsKey($id) -or -not $map[$id]) { continue }
    $f = Voll $map[$id]
    if ((Test-Path -LiteralPath $f -PathType Leaf) -and ((Md5Datei $f) -ne [string]$b.md5_aenderungserkennung)) { $abw += $map[$id] }
  }
  $lokal.abweichungen = $abw.Count
  if ($abw.Count) {
    $kopf = 'Diese Belegdateien im OneDrive-Ordner unterscheiden sich von Google Drive (MD5, Stand ' + $name + '). Bitte pruefen - nichts wurde geaendert oder geloescht.'
    Set-Content -LiteralPath $AbwDatei -Value ((@($kopf, '') + ($abw | Sort-Object)) -join "`r`n") -Encoding UTF8
    Log ('Abweichungen Drive <-> OneDrive: ' + $abw.Count + ' (siehe "Abweichungen ' + $Rechner + '.txt")')
  } elseif (Test-Path -LiteralPath $AbwDatei) { Remove-Item -LiteralPath $AbwDatei }

  # M-A07 Aufbewahrung: NUR nach der soeben vollständig geprüften neuen Sicherung und nur durch den zuständigen Rechner.
  # Die letzten 30 + die erste jedes Monats; nur Ordner "Tag JJJJ-MM-TT" (beiseitegelegte/temporäre nie); in den Papierkorb.
  $tage = @(Get-ChildItem -LiteralPath $basis -Directory | Where-Object { $_.Name -match '^Tag \d{4}-\d{2}-\d{2}$' } | Sort-Object Name -Descending)
  if ($tage.Count -gt 30 -and $tage[0].Name -eq $name) {
    $erster = @{}
    foreach ($t in $tage) { $mo = $t.Name.Substring(4, 7); if (-not $erster.ContainsKey($mo) -or $t.Name -lt $erster[$mo]) { $erster[$mo] = $t.Name } }
    foreach ($t in $tage[30..($tage.Count - 1)]) {
      if ($erster[$t.Name.Substring(4, 7)] -eq $t.Name) { continue }
      try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($t.FullName, 'OnlyErrorDialogs', 'SendToRecycleBin'); Log ('alte Tagessicherung in den Papierkorb: Sicherungen\Server\' + $t.Name) }
      catch { Log ('Hinweis: alte Tagessicherung ' + $t.Name + ' nicht entfernt: ' + $_.Exception.Message) }
    }
  }
}

# M-A05: Wächter über die Server-Routinen (unabhängig vom Server, anderer Rechner)
function Alter([string]$iso) { try { return ((Get-Date) - [datetime]::Parse($iso, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToLocalTime()).TotalMinutes } catch { return $null } }
function Waechter($z) {
  $w = @()
  $s = $z.lauf.sammeln; $a = if ($s) { Alter ([string]$s.zeit) } else { $null }
  if (-not $s -or $null -eq $a) { $w += 'Server: kein Lebenszeichen vom Einsammeln' }
  elseif (-not $s.ok) { $w += 'Server: Einsammeln mit Fehler' }
  elseif ($a -gt 120) { $w += ('Server: Einsammeln seit ' + [math]::Round($a) + ' Min. ohne Lauf') }
  $t = $z.lauf.taeglich; $a = if ($t) { Alter ([string]$t.zeit) } else { $null }
  if ($t -and $null -ne $a -and $a -gt 3000) { $w += ('Server: 7-Uhr-Routine seit ' + [math]::Round($a / 60) + ' Std. ohne Lauf') }
  elseif ($t -and -not $t.ok) { $w += 'Server: 7-Uhr-Routine mit Fehler' }
  return ($w -join '; ')
}

$mutex = New-Object Threading.Mutex($false, 'Local\KUHTIQ-OneDrive-Ablage')
if (-not $mutex.WaitOne(0)) { exit 0 }   # läuft schon
try {
  New-Item -ItemType Directory -Force -Path $Daten | Out-Null
  # Gestoppt? Dann den Server nicht mehr fragen, nur den Stopp sichtbar halten.
  $st = JsonLesen $StoppDat
  if ($st) {
    $seit = '?'
    try { $seit = ([datetime]::Parse([string]$st.seit, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)).ToLocalTime().ToString('dd.MM.yyyy HH:mm') } catch { }
    StoppAnzeigen $seit
    exit 0
  }
  $lokal = @{ sicherung = ''; abweichungen = 0; warnungTag = '' }
  $z0 = JsonLesen $ZustDat
  if ($z0) { foreach ($p in $z0.PSObject.Properties) { $lokal[$p.Name] = $p.Value } }

  $script:V = Verbindung
  $map = @{}
  if (Test-Path -LiteralPath $MapDat) {
    $o = Get-Content -LiteralPath $MapDat -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($o) { foreach ($p in $o.PSObject.Properties) { $map[$p.Name] = [string]$p.Value } }
  }
  $liste = $null
  try { $liste = @((Srv 'eingang' $null).liste) }
  catch { if ($_.Exception.Message -notlike 'SCHLUESSELFEHLER*') { throw } }   # Netz-/Google-Fehler: normal weiter oben protokollieren, zählen nicht
  if ($null -eq $liste) {
    $n = 1; if (Test-Path -LiteralPath $FehlDat) { $n = 1 + [int]((Get-Content -LiteralPath $FehlDat -Raw).Trim()) }
    Set-Content -LiteralPath $FehlDat -Value $n
    Log ('FEHLER: Server lehnt den Schluessel ab (' + $n + ' von ' + $SchluesselFehlerMax + ' bis zum Stopp)')
    if ($n -ge $SchluesselFehlerMax) { Stoppen } else { Stand ((Get-Date -Format 'dd.MM.yyyy HH:mm') + ' - FEHLER: falscher Schluessel (' + $n + ' von ' + $SchluesselFehlerMax + ' bis zum Stopp)') }
    exit 0
  }
  if (Test-Path -LiteralPath $FehlDat) { Remove-Item -LiteralPath $FehlDat }   # Schlüssel gilt → Zähler zurück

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
        $tmp = $ziel + '.laden-' + $Rechner   # je Rechner eigene temporäre Datei (Korrektur 19.12.)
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
        if (-not $soll.ContainsKey($rel.ToLower()) -and $f.Extension -ne '.laden' -and $f.Name -notlike '*.laden-*') { $fremd += $rel }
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

  # Ab Version 2: Wächter, Tagessicherung, Lebenszeichen (Server ab v24; ältere Server antworten "Unbekannter Befehl" → übersprungen)
  $warnung = ''
  $z = $null
  try { $z = (Srv 'systemzustand' $null).zustand } catch { if ($_.Exception.Message -notmatch 'Unbekannter Befehl') { $fehler++; Log ('FEHLER Systemzustand: ' + $_.Exception.Message) } }
  if ($z) {
    $warnung = Waechter $z
    $heute = Get-Date -Format 'yyyy-MM-dd'
    if ($warnung) {
      Log ('WARNUNG ' + $warnung)
      if ([string]$lokal.warnungTag -ne $heute) { $lokal.warnungTag = $heute; Meldung 'KUHTIQ Server-Warnung' $warnung }
    }
    try { SicherungKopieren $z $map $lokal } catch { $fehler++; Log ('FEHLER Tagessicherung: ' + $_.Exception.Message) }
  }
  JsonSchreiben $ZustDat $lokal

  if ($n -or $fehler) { Log ('Lauf fertig: ' + $n + ' abgelegt, ' + $fehler + ' Fehler, ' + $liste.Count + ' Belege auf dem Server') }
  $stand = (Get-Date -Format 'dd.MM.yyyy HH:mm') + ' - ' + $liste.Count + ' Belege geprueft, ' + $n + ' neu abgelegt, ' + $fehler + ' Fehler, ' + $fremd.Count + ' nicht zugeordnet'
  if ($lokal.sicherung) { $stand += ', Sicherung ' + $lokal.sicherung }
  if ([int]$lokal.abweichungen) { $stand += ', ' + $lokal.abweichungen + ' Abweichungen Drive/OneDrive' }
  if ($warnung) { $stand += ' - WARNUNG: ' + $warnung }
  Stand $stand
  if ($z) {
    try { Srv 'lebenszeichen' @{ ergebnis = @{ ok = ($fehler -eq 0); belege = $liste.Count; abgelegt = $n; fehler = $fehler; abweichungen = [int]$lokal.abweichungen; sicherung = [string]$lokal.sicherung; skript = $SkriptVersion; warnung = $warnung } } | Out-Null }
    catch { Log ('FEHLER Lebenszeichen: ' + $_.Exception.Message) }
  }
}
catch { Log ('FEHLER: ' + $_.Exception.Message) ; Stand ((Get-Date -Format 'dd.MM.yyyy HH:mm') + ' - FEHLER: ' + $_.Exception.Message) }
finally { $mutex.ReleaseMutex() }
