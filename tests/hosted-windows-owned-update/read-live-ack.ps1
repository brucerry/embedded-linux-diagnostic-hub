function Read-HubHeldBootAck([string]$AckPath){
    if(-not (Test-Path -LiteralPath $AckPath -PathType Leaf)){return $null}
    $info=Get-Item -LiteralPath $AckPath -Force
    if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
       $info.Length -le 0 -or $info.Length -gt 16384){throw 'Unsafe app acknowledgement file.'}
    try{$lease=[IO.File]::Open($info.FullName,'Open','Read','Read')}catch [IO.IOException]{return $null}
    try{
        if($lease.Length -ne $info.Length){throw 'App acknowledgement changed at open.'}
        $bytes=[byte[]]::new([int]$lease.Length)
        $lease.ReadExactly($bytes)
        if($lease.ReadByte() -ne -1){throw 'App acknowledgement grew.'}
        $second=Get-Item -LiteralPath $info.FullName -Force
        if(($second.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
           $second.Length -ne $info.Length -or $second.CreationTimeUtc -ne $info.CreationTimeUtc -or
           $second.LastWriteTimeUtc -ne $info.LastWriteTimeUtc){throw 'App acknowledgement changed during read.'}
        [Text.UTF8Encoding]::new($false,$true).GetString($bytes) | ConvertFrom-Json
    }finally{$lease.Dispose()}
}
function Get-HubOwnedSuccessorObservation(
    [Diagnostics.Process]$App,[long]$Birth,[string]$ExpectedImage,
    [scriptblock]$RequireStandardProcess
){
    if(-not $IsWindows -or -not [Environment]::UserInteractive){throw 'Interactive Windows required.'}
    if($App.HasExited -or $App.StartTime.ToFileTimeUtc() -ne $Birth){throw 'Successor process retired.'}
    $App.Refresh()
    $hwnd=$App.MainWindowHandle
    if(-not [HubOwnedSuccessorWindow]::IsVisible($App,$Birth,$hwnd)){return $null}
    & $RequireStandardProcess $App $ExpectedImage
    $product=([Diagnostics.FileVersionInfo]::GetVersionInfo($ExpectedImage).ProductVersion -split '[ +\-]',2)[0]
    if(-not [HubOwnedSuccessorWindow]::IsVisible($App,$Birth,$hwnd)){return $null}
    return @{
        pid=$App.Id; creationMs=[DateTimeOffset]::new([DateTime]::FromFileTimeUtc($Birth)).ToUnixTimeMilliseconds();
        exe=$ExpectedImage; standard=$true;visible=$true;minimized=$false;handle=$hwnd.ToInt64();productVersion=$product
    }
}
