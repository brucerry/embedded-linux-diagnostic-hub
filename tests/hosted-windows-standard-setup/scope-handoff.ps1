. (Join-Path $PSScriptRoot 'hosted-scope.ps1')
function Read-OwnedRemovalTicket {
    param([Parameter(Mandatory)][string]$TicketFile,
          [Parameter(Mandatory)][string]$ExpectedDigest)
    if($ExpectedDigest -cnotmatch '^[a-f0-9]{64}$') {throw 'Refused invalid hosted ticket hash.'}
    $f=Get-Item -LiteralPath $TicketFile -Force -ErrorAction Stop
    if($f -isnot [IO.FileInfo] -or $f.Length -le 0 -or $f.Length -gt 1024 -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Refused nonordinary hosted ticket.'}
    for($d=$f.Directory; $null -ne $d; $d=$d.Parent){
       if(-not $d.Exists -or ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Refused aliased hosted ticket directory.'}
    }
    $s=[IO.File]::Open($f.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try{
        if($s.Length -ne $f.Length){throw 'Refused changing hosted ticket.'}
        [byte[]]$bytes=[byte[]]::new([int]$f.Length)
        $s.ReadExactly($bytes)
        if($s.ReadByte() -ne -1){throw 'Refused growing hosted ticket.'}
        $hash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
        if($hash -cne $ExpectedDigest){throw 'Refused mismatched hosted ticket hash.'}
    } finally {$s.Dispose()}
    $doc=ConvertFrom-Json -InputObject ([Text.UTF8Encoding]::new($false,$true).GetString($bytes)) -AsHashtable -Depth 3
    $keys=@('Schema','Purpose','Runner','OS','Arch','Attempt','RunId','Source','AccountSid','SetupDigest','PayloadDigest')
    if($doc -isnot [System.Collections.IDictionary] -or $doc.Count -ne $keys.Count){throw 'Refused hosted ticket shape.'}
    foreach($key in $keys){if($key -cnotin $doc.Keys -or $doc[$key] -isnot [string]){throw 'Refused hosted ticket fields.'}}
    return $doc
}
