param(
    [Parameter(Mandatory = $true)][ValidateRange(1, 2147483647)][int]$TargetPid,
    [Parameter(Mandatory = $true)][ValidateLength(1, 4096)][string]$ExpectedExecutable,
    [Parameter(Mandatory = $true)][long]$NotBeforeMs,
    [Parameter(Mandatory = $true)][long]$NotAfterMs
)

$ErrorActionPreference = 'Stop'
$process = $null
try {
    if (-not [System.IO.Path]::IsPathRooted($ExpectedExecutable) -or $NotBeforeMs -le 0 -or
        $NotAfterMs -lt $NotBeforeMs) {
        throw 'Invalid expected identity.'
    }
    $process = [System.Diagnostics.Process]::GetProcessById($TargetPid)
    $null = $process.Handle # Open and retain native HANDLE before the quit request.
    if ($process.HasExited) { throw 'Process already exited.' }
    $started = ([DateTimeOffset]$process.StartTime).ToUnixTimeMilliseconds()
    $nativePath = [System.IO.Path]::GetFullPath($process.MainModule.FileName)
    if ($started -lt $NotBeforeMs -or $started -gt $NotAfterMs -or
        -not [String]::Equals($nativePath, [System.IO.Path]::GetFullPath($ExpectedExecutable),
            [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Selected process identity differs.'
    }
    if ($process.HasExited) { throw 'Process retired before admission.' }
    [Console]::WriteLine('WINDOWS_PORTABLE_MAIN_HANDLE_BOUND')
    [Console]::Out.Flush()
    if (-not $process.WaitForExit(15000)) {
        [Console]::WriteLine('WINDOWS_PORTABLE_MAIN_HANDLE_STILL_ACTIVE')
        exit 78
    }
    if ($process.ExitCode -ne 0) {
        [Console]::WriteLine('WINDOWS_PORTABLE_MAIN_EXIT_NONZERO')
        exit 79
    }
    [Console]::WriteLine('WINDOWS_PORTABLE_MAIN_EXIT_ZERO')
    exit 0
} catch {
    [Console]::WriteLine('WINDOWS_PORTABLE_MAIN_OBSERVATION_FAILED')
    exit 80
} finally {
    if ($null -ne $process) { $process.Dispose() }
}
