function Get-HubStderrWarningWitness([AllowEmptyString()][string]$Text) {
    if ($Text.Length -gt 16384) { throw 'Error stream exceeds observer limit.' }
    $lines = @($Text -split '\r\n|\r|\n' | Where-Object Length)
    if ($lines.Count -gt 128) { throw 'Error line count exceeds observer limit.' }
    $map = [ordered]@{sqliteExperimental=0;otherExperimental=0;deprecated=0;otherNodeWarning=0;warningHint=0;sqliteInternalFrame=0;otherInternalFrame=0;catalogFrame=0;unknown=0}
    foreach ($raw in $lines) {
        $line = [regex]::Replace($raw, '\x1B\[[0-9;]{0,24}m', '')
        switch -CaseSensitive -Regex ($line) {
            '^\(node:[0-9]{1,10}\) ExperimentalWarning: SQLite is an experimental feature and might change at any time$' { $map.sqliteExperimental++; break }
            '^\(node:[0-9]{1,10}\) ExperimentalWarning:' { $map.otherExperimental++; break }
            '^\(node:[0-9]{1,10}\) (?:\[DEP[0-9]{4}\] )?DeprecationWarning:' { $map.deprecated++; break }
            '^\(node:[0-9]{1,10}\) (?:\[[A-Z0-9_]{1,35}\] )?(?:Warning|UnhandledPromiseRejectionWarning):' { $map.otherNodeWarning++; break }
            '^\(Use `[^\r\n]{1,35} --trace-(?:warnings|deprecation) [.]{3}` to show where the warning was created\)$' { $map.warningHint++; break }
            '^\s+at\s+\S+\s+\(node:internal/(?:sqlite(?:/[^():]+)?|modules/[^():]+):[0-9]+:[0-9]+\)$' { if ($line -cmatch 'node:internal/sqlite') { $map.sqliteInternalFrame++ } else { $map.otherInternalFrame++ }; break }
            '^\s+at\s+\S+\s+\([^\r\n]{1,260}[/\\]capture-catalog\.[cm]?[jt]s:[0-9]+:[0-9]+\)$' { $map.catalogFrame++; break }
            default { $map.unknown++ }
        }
    }
    ($map.GetEnumerator() | ForEach-Object { '{0}={1}' -f $_.Key,$_.Value }) -join '; '
}
