param([Parameter(Mandatory)][System.Collections.IDictionary]$Record,
      [Parameter(Mandatory)][string]$Source,
      [Parameter(Mandatory)][string]$SetupDigest,
      [Parameter(Mandatory)][string]$PayloadDigest,
      [Parameter(Mandatory)][string]$AppDigest)
$ErrorActionPreference = 'Stop'
$booleans = @('setupStandard','appStandard','cleanAppExit','installObserved','finishObserved','appLaunched','autoLaunch','coldDefaultProfile','stderrEmpty','releaseAcceptance')
foreach ($key in $booleans) {
    if (-not $Record.Contains($key) -or $Record[$key] -isnot [bool]) { throw 'Missing or untyped observation flag.' }
}
foreach ($key in @('setupExit','payloadFiles','launchArgumentCount','runtimeOverrideCount')) {
    if ($Record[$key] -isnot [int] -and $Record[$key] -isnot [long]) { throw 'Missing or untyped observation count.' }
}
if ($record.source -cne $Source -or $record.setupSHA256 -cne $setupDigest -or $record.payloadManifestSHA256 -cne $payloadDigest -or
        $record.installedAppSHA256 -cne $AppDigest -or $record.setupExit -ne 0 -or $record.payloadFiles -ne 72 -or
        $record.setupStandard -ne $true -or $record.appStandard -ne $true -or $record.cleanAppExit -ne $true -or
        $record.installObserved -ne $true -or $record.finishObserved -ne $true -or $record.appLaunched -ne $true -or
        $record.autoLaunch -ne $false -or $record.coldDefaultProfile -ne $true -or $record.stderrEmpty -ne $true -or
        $record.launchArgumentCount -ne 0 -or $record.runtimeOverrideCount -ne 0 -or $record.releaseAcceptance -ne $false) { throw 'Installation receipt does not match trusted inputs and scope.' }
