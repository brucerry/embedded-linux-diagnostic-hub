function Get-HubStderrShape([AllowEmptyString()][string]$Text) {
    if ($Text.Length -gt 16384) { throw 'Error stream exceeds structural observer limit.' }
    $lines=@($Text -split '\r\n|\r|\n' | Where-Object Length)
    if ($lines.Count -gt 128) { throw 'Error line count exceeds structural observer limit.' }
    $families=[ordered]@{chromium=0;nodeWarning=0;nodeUnhandled=0;nodeStack=0;osAccess=0;osMissing=0;graphics=0;ipc=0;installer=0;other=0}
    $lengths=[ordered]@{tiny=0;short=0;mid=0;long=0}
    foreach($raw in $lines) {
        $line=[regex]::Replace($raw,'\x1B\[[0-9;]{0,24}m','')
        if($line.Length -le 16){$lengths.tiny++}elseif($line.Length -le 80){$lengths.short++}
        elseif($line.Length -le 160){$lengths.mid++}else{$lengths.long++}
        switch -CaseSensitive -Regex ($line) {
            '^\[[0-9]{1,10}:[0-9]{1,12}/[0-9]{6}\.[0-9]{3,6}:(?:INFO|WARNING|ERROR|FATAL):' {$families.chromium++;break}
            '^\(node:[0-9]{1,10}\) (?:(?:\[[A-Z0-9_]{1,35}\] )?)(?:DeprecationWarning|ExperimentalWarning|Warning|UnhandledPromiseRejectionWarning):' {$families.nodeWarning++;break}
            '^(?:Error|TypeError|RangeError|SyntaxError):|^node:internal/|^Unhandled(?:PromiseRejection| exception)' {$families.nodeUnhandled++;break}
            '^\s{1,10}at\s+' {$families.nodeStack++;break}
            '(?:\bEACCES\b|\bEPERM\b|\bERROR_ACCESS_DENIED\b|[Aa]ccess is denied\b)' {$families.osAccess++;break}
            '(?:\bENOENT\b|\bMODULE_NOT_FOUND\b|cannot find the file specified|could not find a part)' {$families.osMissing++;break}
            '(?:\bDXGI_ERROR_[A-Z_]{1,30}\b|\bDirectComposition\b|\bGPU process exited\b|\bANGLE Display\b)' {$families.graphics++;break}
            '(?:\bECONNRESET\b|\bEPIPE\b|\bERR_IPC_CHANNEL_CLOSED\b|\bnamed pipe\b)' {$families.ipc++;break}
            '^(?:Setup acknowledgement unavailable:|Setup worker refused:|Quit cleanup blocked:)' {$families.installer++;break}
            default {$families.other++}
        }
    }
    # Never emit copied input, paths, exception text, captured groups, or line fingerprints.
    (($families.GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key,$_.Value }) -join '; ') + '; ' +
        (($lengths.GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key,$_.Value }) -join '; ')
}
