function Assert-HostedConfirmScope([string]$Path,[string]$Digest,[string]$Source,[string]$Sid){
    $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if($item -isnot [IO.FileInfo] -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 240){throw 'Hosted scope handoff is not a bounded file.'}
    $bytes=[IO.File]::ReadAllBytes($Path)
    $actual=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
    if($bytes.Length -ne $item.Length -or $actual -cne $Digest -or
       [Text.Encoding]::UTF8.GetString($bytes) -cne ('hub-hosted-confirm-v1|github-hosted|Windows|X64|1|'+$Source+'|'+$Sid)){
        throw 'Hosted scope handoff does not bind this exact source and account.'
    }
}
function Get-ConfirmTree([string]$Root, [int]$Limit, [long]$BytesLimit, [object]$ExpectedFiles) {
    $seenFiles=0
    $rootItem = Get-Item -LiteralPath $Root -Force -ErrorAction Stop
    for ($dir = $rootItem; $null -ne $dir; $dir = $dir.Parent) {
        if ($dir -isnot [IO.DirectoryInfo] -or -not $dir.Exists -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe snapshot root or ancestor.' }
    }
    $rows = [Collections.Generic.SortedDictionary[string,string]]::new([StringComparer]::Ordinal)
    $queue = [Collections.Generic.Queue[IO.DirectoryInfo]]::new()
    $queue.Enqueue($rootItem)
    [long]$size = 0
    while ($queue.Count) {
        $current = $queue.Dequeue()
        foreach ($entry in (Get-ChildItem -LiteralPath $current.FullName -Force -ErrorAction Stop)) {
            if ($rows.Count -ge $Limit -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected snapshot entry or limit.' }
            $rel = [IO.Path]::GetRelativePath($rootItem.FullName,$entry.FullName).Replace('\','/')
            if ($rel -match '(^|/)\.\.(/|$)' -or [IO.Path]::IsPathRooted($rel)) { throw 'Snapshot entry escaped its root.' }
            if ($entry.PSIsContainer) { $rows.Add($rel,'dir'); $queue.Enqueue($entry); continue }
            $expected = $null
            if ($null -ne $ExpectedFiles) {
                if (-not $ExpectedFiles.ContainsKey($rel)) { throw 'Unexpected installed snapshot file.' }
                $expected = $ExpectedFiles[$rel]
                if ($entry.Length -ne $expected.bytes) { throw 'Installed snapshot file length differs.' }
                $seenFiles++
            }
            $size += $entry.Length
            if ($size -gt $BytesLimit) { throw 'Snapshot byte limit exceeded.' }
            $stream = [IO.File]::Open($entry.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
            try {
                if ($stream.Length -ne $entry.Length) { throw 'Snapshot length changed.' }
                $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream))
                if ($stream.Length -ne $entry.Length) { throw 'Snapshot length changed.' }
            } finally { $stream.Dispose() }
            $live = Get-Item -LiteralPath $entry.FullName -Force -ErrorAction Stop
            if ($live.PSIsContainer -or ($live.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $live.Length -ne $entry.Length -or $live.LastWriteTimeUtc -ne $entry.LastWriteTimeUtc) { throw 'Snapshot entry changed.' }
            if ($null -ne $expected -and $digest -ine $expected.sha256) { throw 'Installed snapshot file digest differs.' }
            $rows.Add($rel,('file:{0}:{1}' -f $entry.Length,$digest))
        }
    }
    if ($null -ne $ExpectedFiles -and ($seenFiles -ne $ExpectedFiles.Count -or $size -ne $BytesLimit)) { throw 'Installed snapshot files are incomplete.' }
    $json = ConvertTo-Json -InputObject $rows -Compress -Depth 2
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($json)))
}
function Get-ConfirmOwnerEvidence([string]$Path,[string]$Root,[string]$Id,[string]$RegPath,[object]$ExpectedRegistry) {
    $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if ($item -isnot [IO.FileInfo] -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $item.Length -le 0 -or $item.Length -gt 16384) { throw 'Invalid owned setup metadata.' }
    $reader=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        if($reader.Length -ne $item.Length){throw 'Owned setup metadata length changed.'}
        $bytes=[byte[]]::new([int]$item.Length)
        $reader.ReadExactly($bytes,0,$bytes.Length)
        if($reader.Length -ne $item.Length){throw 'Owned setup metadata length changed.'}
    } finally { $reader.Dispose() }
    $owner=[Text.UTF8Encoding]::new($false,$true).GetString($bytes) | ConvertFrom-Json -AsHashtable
    if ($owner -isnot [Collections.IDictionary] -or $owner.Count -ne 7 -or $owner.schemaVersion -ne 1 -or
        $owner.product -cne 'dev.diagnostichub.desktop' -or $owner.installationId -cne $Id -or $owner.root -ine $Root -or
        $owner.transactionId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' -or
        $owner.options -isnot [Collections.IDictionary] -or $owner.options.Count -ne 3 -or
        $owner.integrations -isnot [array] -or $owner.integrations.Count -ne 1) { throw 'Owned setup metadata does not match fixture.' }
    foreach ($flag in @('startMenu','desktop','launch')) {
        if ($owner.options[$flag] -isnot [bool] -or $owner.options[$flag]) { throw 'Owned setup options do not match fixture.' }
    }
    $reg=$owner.integrations[0]
    if($reg -isnot [Collections.IDictionary] -or $reg.Count -ne 3 -or $reg.kind -cne 'registry' -or $reg.path -ine $RegPath -or
        $reg.values -isnot [Collections.IDictionary] -or $reg.values.Count -ne $ExpectedRegistry.Count) { throw 'Owned setup registry link does not match fixture.' }
    foreach($row in $ExpectedRegistry.GetEnumerator()){
        if($reg.values[$row.Key] -isnot [string] -or $reg.values[$row.Key] -cne $row.Value){throw 'Owned setup registry values do not match fixture.'}
    }
    return [pscustomobject]@{bytes=[long]$bytes.LongLength;sha256=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()}
}
function Get-ConfirmInstallBudget([object]$Files) {
    if ($null -eq $Files -or $Files.Count -ne 77) { throw 'Invalid reviewed install inventory.' }
    [long]$sum=0
    foreach($row in $Files.Values) {
        if (($row.bytes -isnot [int] -and $row.bytes -isnot [long]) -or $row.bytes -lt 0 -or
            $row.bytes -gt 1073741824 -or $row.sha256 -cnotmatch '^[0-9a-f]{64}$') { throw 'Invalid reviewed install inventory.' }
        $sum += [long]$row.bytes
        if ($sum -gt 1073741824) { throw 'Reviewed install inventory exceeds hard bound.' }
    }
    if($sum -le 0) { throw 'Invalid reviewed install inventory.' }
    return $sum
}
function Get-ConfirmState {
    param([string]$Install,[string]$Profile,[string]$RegPath,[string]$Menu,[string]$Desktop,[string]$Control,[object]$ExpectedRegistry,[object]$ExpectedInstallFiles)
    try {
        $info = [ordered]@{}
        $snapshotPart='install'
        $info.install = Get-ConfirmTree $Install 500 (Get-ConfirmInstallBudget $ExpectedInstallFiles) $ExpectedInstallFiles
        $snapshotPart='profile'
        $info.profile = Get-ConfirmTree $Profile 1000 134217728
        $snapshotPart='control'
        $info.control = Get-ConfirmTree $Control 20 65536
        $snapshotPart='shortcuts'
        if ((Test-Path -LiteralPath $Menu -ErrorAction Stop) -or
            @(Get-ChildItem -LiteralPath $Desktop -Force -Filter 'Diagnostic Hub*.lnk' -ErrorAction Stop).Count -ne 0) {
            throw 'Unexpected shortcut; this fixture expects none.'
        }
        $snapshotPart='registry'
        $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($RegPath,$false)
        if ($null -eq $key) { throw 'Owned uninstall registration missing.' }
        try {
            if ($key.SubKeyCount -ne 0 -or $key.ValueCount -ne $ExpectedRegistry.Count) { throw 'Owned uninstall registry shape changed.' }
            foreach ($item in $ExpectedRegistry.GetEnumerator()) {
                if ($key.GetValueKind($item.Key) -ne [Microsoft.Win32.RegistryValueKind]::String -or
                    $key.GetValue($item.Key,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) -cne $item.Value) { throw 'Owned uninstall registration changed.' }
            }
        } finally { $key.Dispose() }
    } catch {
        $cause = $_.Exception
        $reason = switch -CaseSensitive ($cause.Message) {
            'Unsafe snapshot root or ancestor.' {'directory-refused'}
            'Unexpected snapshot entry or limit.' {'entry-refused'}
            'Snapshot byte limit exceeded.' {'byte-bound'}
            'Invalid reviewed install inventory.' {'bad-install-contract'}
            'Reviewed install inventory exceeds hard bound.' {'install-contract-hard-bound'}
            'Unexpected installed snapshot file.' {'unexpected-installed-file'}
            'Installed snapshot file length differs.' {'installed-length-mismatch'}
            'Installed snapshot file digest differs.' {'installed-digest-mismatch'}
            'Installed snapshot files are incomplete.' {'installed-files-missing'}
            'Snapshot length changed.' {'length-changed'}
            'Snapshot entry changed.' {'entry-changed'}
            'Snapshot entry escaped its root.' {'escaped-root'}
            'Unexpected shortcut; this fixture expects none.' {'unexpected-shortcut'}
            'Owned uninstall registration missing.' {'registry-missing'}
            'Owned uninstall registry shape changed.' {'registry-shape'}
            'Owned uninstall registration changed.' {'registry-values'}
            default {
                if ($cause -is [System.Management.Automation.ItemNotFoundException]) {'missing-item'}
                elseif ($cause -is [UnauthorizedAccessException]) {'access-denied'}
                elseif ($cause -is [IO.IOException]) {'io-error'}
                else {'other'}
            }
        }
        throw ('HUB_SNAPSHOT_REFUSAL:' + $snapshotPart + ':' + $reason)
    }
    return $info
}
