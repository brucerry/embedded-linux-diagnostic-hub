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
$stats = Join-Path $dir 'loss.json'
$truth = Join-Path $dir 'ground.json'
$started = $false
try {
    Add-Type -LiteralPath (Join-Path $PSScriptRoot 'StopOwnedTrace.cs')
    [HubKnownWritersTraceStats]::VerifyLayout()
    $providerName = 'Microsoft-Windows-Kernel-File'
    $expectedProvider = [Guid]'edd08927-9cc4-4e65-b970-c2560fb5c289'
    $providers = @(Get-WinEvent -ListProvider $providerName -ErrorAction Stop)
    if ($providers.Count -ne 1 -or $providers[0].Name -cne $providerName -or $providers[0].Id -ne $expectedProvider) {
        throw 'ETW_PROVIDER_IDENTITY_REFUSED'
    }
    Write-Output 'HUB_ETW_PROVIDER identityMatched 1'
    # Enable filename+write operation metadata only. No stack, content, or other providers.
    $null = & $logman start $session -p ($expectedProvider.ToString('B')) 0x210 0x5 -o $etl -f bincirc -max 8 -bs 64 -nb 16 64 -ets
    if ($LASTEXITCODE -ne 0) { throw 'ETW_START_REFUSED' }
    $started = $true
    Add-Type -LiteralPath (Join-Path $PSScriptRoot 'NamedPipeControl.cs')
    $named = [HubNamedPipeControl]::Run()
    if ($named.verified -ne $true -or $named.bytes -ne 113 -or $named.thread -le 0) { throw 'NAMED_PIPE_CONTROL_REFUSED' }
    Write-Output 'HUB_ETW_PIPE namedWriteVerified 1'
    $out = & $py -IB (Join-Path $PSScriptRoot 'known-writers.py') ground-truth $truth
    if ($LASTEXITCODE -ne 0 -or @($out).Count -ne 1) { throw 'PIPE_FIXTURE_REFUSED' }
    $r = $out | ConvertFrom-Json
    if ($r.sharedBytes -ne 98 -or $r.decoyBytes -ne 79 -or $r.nativeBirthTimes -ne $true) { throw 'PIPE_FIXTURE_INVALID' }
    $facts = Get-Content -LiteralPath $truth -Raw | ConvertFrom-Json -AsHashtable
    $facts['named'] = $named
    $facts | ConvertTo-Json -Depth 6 -Compress | Set-Content -LiteralPath $truth -Encoding utf8NoBOM
    Write-Output 'HUB_ETW_PIPE inheritedWritesVerified 1'
    $native = [HubKnownWritersTraceStats]::Stop($session)
    $started = $false
    $counters = [ordered]@{ source='ControlTraceW-stop'; eventsLost=$native[0];
        logBuffersLost=$native[1]; realTimeBuffersLost=$native[2]; buffersWritten=$native[3] }
    $counters | ConvertTo-Json -Compress | Set-Content -LiteralPath $stats -Encoding utf8NoBOM
    $counters | ConvertTo-Json -Compress | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
    if ($native[0] -ne 0 -or $native[1] -ne 0 -or $native[2] -ne 0 -or $native[3] -le 0) {
        throw 'ETW_NATIVE_LOSS_GATE_REFUSED'
    }
    $files = @(Get-ChildItem -LiteralPath $dir -File -Filter '*.etl')
    if ($files.Count -ne 1 -or $files[0].Length -le 0 -or $files[0].Length -ge 8MB) { throw 'ETW_SIZE_REFUSED' }
    $null = & $tracerpt $files[0].FullName -o $xml -of XML -y
    if ($LASTEXITCODE -ne 0) { throw 'ETW_DECODE_REFUSED' }
    # An independent reader distinguishes a tracerpt decoding gap from no decoded provider records.
    $identified = $false
    $providerEvents = 0
    try {
        Get-WinEvent -Path $files[0].FullName -Oldest -MaxEvents 100000 -ErrorAction Stop | ForEach-Object {
            if ($_.ProviderName -eq 'Microsoft-Windows-Kernel-File') { $providerEvents++ }
        }
        $identified = $true
    } catch { $identified = $false }
    Write-Output ('HUB_ETW_FILE_POSITIVE secondReaderCompleted {0}' -f [int]$identified)
    Write-Output ('HUB_ETW_FILE_POSITIVE secondReaderProviderRecords {0}' -f $providerEvents)
    $proof = Get-Content -LiteralPath $truth -Raw | ConvertFrom-Json
    if ($proof.ordinary.verified -ne $true -or $proof.ordinary.bytes -ne 4096) { throw 'FILE_POSITIVE_REFUSED' }
    Write-Output 'HUB_ETW_FILE_POSITIVE ordinaryWriteVerified 1'
    $verdict = & $py -IB (Join-Path $PSScriptRoot 'attribute-writes.py') $xml $stats $truth
    $status = $LASTEXITCODE
    if (@($verdict).Count -ne 1) { throw 'ETW_RECEIPT_INVALID' }
    $verdict | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
    if ($status -ne 0) {
        $v = $verdict | ConvertFrom-Json
        $keys = @('xmlEvent','supportedEventNamespace','providerMatch','hasExecution','hasUtcTime',
            'hasEventData','hasUserData','providerByName','looksLikeWrite','issuingThreadField',
            'ioSizeField','fileObjectField','matchesPidHeader','matchesIssuingThread',
            'matchingThreadInWindow','joinedWrite','ordinaryFileWriteMatch','namedPipeWriteMatch','knownThreadBeforeWindow','knownThreadAfterWindow')
        if ($null -eq $v.stageCounts -or @($v.stageCounts.PSObject.Properties).Count -ne $keys.Count) { throw 'ETW_RECEIPT_INVALID' }
        foreach ($key in $keys) {
            $entry = $v.stageCounts.PSObject.Properties[$key]
            if ($null -eq $entry -or ($entry.Value -isnot [int] -and $entry.Value -isnot [long]) -or
                $entry.Value -lt 0 -or $entry.Value -gt 100000) { throw 'ETW_RECEIPT_INVALID' }
            Write-Output ('HUB_ETW_STAGE {0} {1}' -f $key,$entry.Value)
        }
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
