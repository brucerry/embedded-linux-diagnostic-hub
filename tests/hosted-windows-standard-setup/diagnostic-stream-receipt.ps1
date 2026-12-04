param([Parameter(Mandatory)][System.Collections.IDictionary]$Record)
$ErrorActionPreference = 'Stop'
if ($Record.diagnosticOnly -isnot [bool] -or $Record.diagnosticOnly -ne $true -or
    $Record.releaseAcceptance -isnot [bool] -or $Record.releaseAcceptance -ne $false) { throw 'Explicit diagnostic-only mode required.' }
$m = $Record.streamModes
if ($m -isnot [System.Collections.IDictionary] -or $m.Count -ne 2 -or -not $m.Contains('baseline') -or -not $m.Contains('native-file')) { throw 'Expected exactly two diagnostic launches.' }
foreach ($name in @('baseline','native-file')) {
    $row = $m[$name]
    if ($row -isnot [System.Collections.IDictionary] -or $row.Count -ne 2 -or
        $row.stderr -cnotin @('present','empty') -or $row.native -cnotin @('present','empty','absent')) { throw 'Invalid diagnostic stream result.' }
}
if ($m['baseline'].native -cne 'absent') { throw 'Baseline used experimental log path.' }
