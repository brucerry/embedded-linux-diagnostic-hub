$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64') {
    throw 'Unexpected runner.'
}
$py = (Get-Command python.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$logman = Join-Path $env:SystemRoot 'System32/logman.exe'
$tracerpt = Join-Path $env:SystemRoot 'System32/tracerpt.exe'
$session = 'HubKnownWriters-' + [Guid]::NewGuid().ToString('N')
$dir = Join-Path $env:RUNNER_TEMP $session
$null = New-Item -ItemType Directory -Path $dir
$etl = Join-Path $dir 'control.etl'
$xml = Join-Path $dir 'control.xml'
$summary = Join-Path $dir 'summary.txt'
$truth = Join-Path $dir 'ground.json'
$started = $false
try {
    # Enable filename+write operation metadata only. No stack, content, or other providers.
    $null = & $logman start $session -p '{edd08927-9cc4-4e65-b970-c256e0bfc289}' 0x210 0x5 -o $etl -f bincirc -max 8 -bs 64 -nb 16 64 -ets
    if ($LASTEXITCODE -ne 0) { throw 'ETW_START_REFUSED' }
    $started = $true
    $out = & $py -IB (Join-Path $PSScriptRoot 'known-writers.py') ground-truth $truth
    if ($LASTEXITCODE -ne 0 -or @($out).Count -ne 1) { throw 'PIPE_FIXTURE_REFUSED' }
    $r = $out | ConvertFrom-Json
    if ($r.sharedBytes -ne 98 -or $r.decoyBytes -ne 79 -or $r.nativeBirthTimes -ne $true) { throw 'PIPE_FIXTURE_INVALID' }
    $null = & $logman stop $session -ets
    if ($LASTEXITCODE -ne 0) { throw 'ETW_STOP_REFUSED' }
    $started = $false
    $files = @(Get-ChildItem -LiteralPath $dir -File -Filter '*.etl')
    if ($files.Count -ne 1 -or $files[0].Length -le 0 -or $files[0].Length -ge 8MB) { throw 'ETW_SIZE_REFUSED' }
    $null = & $tracerpt $files[0].FullName -o $xml -of XML -summary $summary -y
    if ($LASTEXITCODE -ne 0) { throw 'ETW_DECODE_REFUSED' }
    $verdict = & $py -IB (Join-Path $PSScriptRoot 'attribute-writes.py') $xml $summary $truth
    $status = $LASTEXITCODE
    if (@($verdict).Count -ne 1) { throw 'ETW_RECEIPT_INVALID' }
    $verdict | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
    if ($status -ne 0) {
        $v = $verdict | ConvertFrom-Json
        if ($v.reason -notmatch '^[a-z_]{1,60}$') { throw 'ETW_RECEIPT_INVALID' }
        throw ('ETW_CONTROL_UNVERIFIED: ' + $v.reason)
    }
} finally {
    try {
        if ($started) {
            $null = & $logman stop $session -ets
            if ($LASTEXITCODE -ne 0) { throw 'ETW_OWNED_SESSION_NOT_RETIRED' }
        }
    } finally {
        Remove-Item -LiteralPath $dir -Recurse -Force
    }
}
