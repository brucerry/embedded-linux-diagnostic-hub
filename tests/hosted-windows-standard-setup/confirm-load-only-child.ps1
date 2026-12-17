param([string]$OwnedTemp)
$ErrorActionPreference='Stop'
$phase='entry'
$dll=Join-Path $OwnedTemp 'confirm-helper.dll'
try {
    . (Join-Path $PSScriptRoot 'confirm-load-only-core.ps1')
    Write-Output 'HUB_CONFIRM_LOAD_ONLY pass'
} catch {
    $code=if ($_.Exception.Message -cmatch '\bCS[0-9]{4}\b') {$Matches[0]} else {$_.Exception.GetType().Name}
    if($code -cnotmatch '^(?:CS[0-9]{4}|[A-Za-z]{1,40})$'){$code='unknown'}
    Write-Output ('HUB_CONFIRM_LOAD_ONLY phase='+$phase+'; code='+$code)
    exit 1
}
