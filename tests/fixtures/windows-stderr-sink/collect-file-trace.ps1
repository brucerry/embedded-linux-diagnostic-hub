param([Parameter(Mandatory)][ValidateSet("cached","write-through")][string]$Mode)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64') {
    throw 'Unexpected runner.'
}
$py = (Get-Command python.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$logman = Join-Path $env:SystemRoot 'System32/logman.exe'
$tracerpt = Join-Path $env:SystemRoot 'System32/tracerpt.exe'
$nonce = [Guid]::NewGuid().ToString('N')
$session = 'HubKnownWriters-' + $nonce
$dir = Join-Path $env:RUNNER_TEMP ('HubKnownFileWriters-' + $nonce)
$null = New-Item -ItemType Directory -Path $dir -ErrorAction Stop
$etl = Join-Path $dir 'control.etl'
$xml = Join-Path $dir 'control.xml'
$stats = Join-Path $dir 'loss.json'
$truth = Join-Path $dir 'truth.json'
$started = $false
try {
    Add-Type -LiteralPath (Join-Path $PSScriptRoot '../windows-stderr-control/StopOwnedTrace.cs')
    [HubKnownWritersTraceStats]::VerifyLayout()
    $providerName = 'Microsoft-Windows-Kernel-File'
    $expectedProvider = [Guid]'edd08927-9cc4-4e65-b970-c2560fb5c289'
    $providers = @(Get-WinEvent -ListProvider $providerName -ErrorAction Stop)
    if ($providers.Count -ne 1 -or $providers[0].Name -cne $providerName -or $providers[0].Id -ne $expectedProvider) {
        throw 'FILE_TRACE_PROVIDER_UNVERIFIED'
    }
    function Has-TemplateFields([int]$eventId, [string[]]$needed, [string[]]$oneOf = @()) {
        foreach ($event in $providers[0].Events) {
            if ($event.Id -ne $eventId -or [string]::IsNullOrWhiteSpace($event.Template)) { continue }
            [xml]$template = $event.Template
            $names = @($template.SelectNodes("//*[local-name()='data']") | ForEach-Object { $_.GetAttribute('name') })
            $missing = @($needed | Where-Object { $_ -notin $names })
            $any = @($oneOf | Where-Object { $_ -in $names })
            if ($missing.Count -eq 0 -and ($oneOf.Count -eq 0 -or $any.Count -eq 1)) { return $true }
        }
        return $false
    }
    $nameShape = Has-TemplateFields 10 @('FileKey','FileName')
    $writeShape = Has-TemplateFields 16 @('ByteOffset','FileKey','FileObject','IoSize') @('IssuingThreadId','ThreadId')
    Write-Output ('HUB_FILE_TRACE installedNameShape={0} installedWriteShape={1}' -f [int]$nameShape,[int]$writeShape)
    $endShape = Has-TemplateFields 24 @('Irp') @('Status','NtStatus')
    $closeShape = Has-TemplateFields 14 @('FileObject')
    Write-Output ('HUB_FILE_TRACE installedEndShape={0} installedCloseShape={1}' -f [int]$endShape,[int]$closeShape)
    if (-not ($nameShape -and $writeShape -and $endShape -and $closeShape)) { throw 'FILE_TRACE_MANIFEST_REFUSED' }
    # Existing bounded provider configuration; no stacks or event payload contents.
    $null = & $logman start $session -p ($expectedProvider.ToString('B')) 0x270 0x5 -o $etl -f bincirc -max 8 -bs 64 -nb 16 64 -ets
    if ($LASTEXITCODE -ne 0) { throw 'FILE_TRACE_START_REFUSED' }
    $started = $true
    & $py -IB (Join-Path $PSScriptRoot 'compare-sinks.py') file-ground $dir $Mode
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $truth -PathType Leaf)) { throw 'FILE_TRUTH_REFUSED' }
    $ground = Get-Content -LiteralPath $truth -Raw | ConvertFrom-Json
    if ($ground.caching -cne $Mode) { throw 'FILE_TRUTH_MODE_REFUSED' }
    Write-Output ('HUB_FILE_TRACE fixtureMode={0} exact_fixture_bytes_verified 1' -f $Mode)
    $native = [HubKnownWritersTraceStats]::Stop($session)
    $started = $false
    [ordered]@{ source='ControlTraceW-stop'; eventsLost=$native[0]; logBuffersLost=$native[1];
                realTimeBuffersLost=$native[2]; buffersWritten=$native[3] } |
        ConvertTo-Json -Compress | Set-Content -LiteralPath $stats -Encoding utf8NoBOM
    if ($native[0] -ne 0 -or $native[1] -ne 0 -or $native[2] -ne 0 -or $native[3] -le 0) {
        throw 'FILE_TRACE_LOSS_UNVERIFIED'
    }
    $files = @(Get-ChildItem -LiteralPath $dir -File -Filter '*.etl')
    if ($files.Count -ne 1 -or $files[0].Length -le 0 -or $files[0].Length -ge 8MB) { throw 'FILE_TRACE_SIZE_REFUSED' }
    $null = & $tracerpt $files[0].FullName -o $xml -of XML -y
    if ($LASTEXITCODE -ne 0) { throw 'FILE_TRACE_DECODE_REFUSED' }
    $rows = @(& $py -IB (Join-Path $PSScriptRoot 'file-trace.py') $xml $stats $truth)
    $status = $LASTEXITCODE
    if ($rows.Count -ne 1 -or $rows[0].Length -gt 1024) { throw 'FILE_TRACE_RECEIPT_REFUSED' }
    $v = $rows[0] | ConvertFrom-Json
    if ($v.kind -cne 'hub-ordinary-file-trace-control') { throw 'FILE_TRACE_RECEIPT_REFUSED' }
    if ($status -ne 0) {
        if ($v.reason -notmatch '^[a-z_]{1,60}$') { throw 'FILE_TRACE_RECEIPT_REFUSED' }
        $counts = foreach ($key in @('provider','ownedNames','writeRecords','writeWithKnownKey','joined','corroboratedRepeat')) {
            $n = $v.counts.PSObject.Properties[$key].Value
            if ($null -eq $n -or $n -lt 0 -or $n -gt 200000) { throw 'FILE_TRACE_RECEIPT_REFUSED' }
            '{0}={1}' -f $key,$n
        }
        throw ('FILE_TRACE_UNVERIFIED: {0}; mode={1}; {2}' -f $v.reason,$Mode,($counts -join ','))
    }
    if ($null -eq $v.corroboratedRepeat -or $v.corroboratedRepeat -lt 0 -or $v.corroboratedRepeat -gt 3 -or $v.knownWrites -ne 3 -or $v.lossObservedZero -ne $true -or $v.ordinaryFileAttribution -ne $true -or
        $v.pipeAttribution -ne $false -or $v.productTraced -ne $false -or $v.releaseAcceptance -ne $false) {
        throw 'FILE_TRACE_WRONG_SCOPE'
    }
    Write-Output ('::notice title=Hub Windows ordinary file trace {0}::{1}' -f $Mode,$rows[0])
} finally {
    try {
        if ($started) {
            $null = & $logman stop $session -ets
            if ($LASTEXITCODE -ne 0) { throw 'FILE_TRACE_SESSION_NOT_RETIRED' }
        }
    } finally {
        Remove-Item -LiteralPath $dir -Recurse -Force
    }
}
