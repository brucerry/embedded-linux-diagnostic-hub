param([Parameter(Mandatory)][System.Collections.IDictionary]$Receipt,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Source,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Controller,
      [Parameter(Mandatory)][ValidatePattern('^[0-9]{1,18}$')][string]$RunId,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$SetupHash,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ManifestHash)
$ErrorActionPreference = 'Stop'
if ($Receipt.source -cne $Source -or $Receipt.controller -cne $Controller -or $Receipt.runId -isnot [string] -or $Receipt.runId -cne $RunId -or
    $Receipt.setupSHA256 -cne $SetupHash -or $Receipt.payloadManifestSHA256 -cne $ManifestHash -or
    $Receipt.installedAppSHA256 -isnot [string] -or $Receipt.installedAppSHA256 -cnotmatch '^[a-f0-9]{64}$' -or
    $Receipt.setupExit -ne 0 -or ($Receipt.setupExit -isnot [long] -and $Receipt.setupExit -isnot [int]) -or
    $Receipt.payloadFiles -ne 72 -or ($Receipt.payloadFiles -isnot [long] -and $Receipt.payloadFiles -isnot [int])) {
    throw 'Trial receipt failed the same-run candidate proof.'
}
foreach ($field in @('installObserved','finishObserved','appLaunched','setupStandard','appStandard','cleanAppExit','ownedAccountRemoved')) {
    if ($Receipt[$field] -isnot [bool] -or -not $Receipt[$field]) { throw 'Trial receipt is missing a required qualification observation.' }
}
foreach ($field in @('autoLaunch','releaseAcceptance')) {
    if ($Receipt[$field] -isnot [bool] -or $Receipt[$field]) { throw 'Trial receipt claimed out-of-scope authority.' }
}
