param([Parameter(Mandatory)][System.Collections.IDictionary]$Record,
      [Parameter(Mandatory)][string]$Source,
      [Parameter(Mandatory)][string]$SetupDigest,
      [Parameter(Mandatory)][string]$PayloadDigest,
      [Parameter(Mandatory)][string]$AppDigest,[switch]$ExpectRemoval)
$ErrorActionPreference = 'Stop'
$booleans = @('setupStandard','appStandard','cleanAppExit','installObserved','finishObserved','appLaunched','autoLaunch','removeAdmissionObserved','removeExecuted','releaseAcceptance')
foreach ($key in $booleans) {
    if (-not $Record.Contains($key) -or $Record[$key] -isnot [bool]) { throw 'Missing or untyped observation flag.' }
}
foreach ($key in @('setupExit','payloadFiles')) {
    if ($Record[$key] -isnot [int] -and $Record[$key] -isnot [long]) { throw 'Missing or untyped observation count.' }
}
if ($Record.removeAdmissionObserved -ne $true -or $Record.removeExecuted -ne [bool]$ExpectRemoval -or
    $Record.uninstallerSHA256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Missing same-run registered-remover admission or overclaimed execution.' }
if ($ExpectRemoval -and ($Record.removalRetentionVerified -isnot [bool] -or $Record.removalRetentionVerified -ne $true)) { throw 'Missing measured retention proof.' }
if ($record.source -cne $Source -or $record.setupSHA256 -cne $setupDigest -or $record.payloadManifestSHA256 -cne $payloadDigest -or
        $record.installedAppSHA256 -cne $AppDigest -or $record.setupExit -ne 0 -or $record.payloadFiles -ne 72 -or
        $record.setupStandard -ne $true -or $record.appStandard -ne $true -or $record.cleanAppExit -ne $true -or
        $record.installObserved -ne $true -or $record.finishObserved -ne $true -or $record.appLaunched -ne $true -or
        $record.autoLaunch -ne $false -or $record.releaseAcceptance -ne $false) { throw 'Installation receipt does not match trusted inputs and scope.' }
