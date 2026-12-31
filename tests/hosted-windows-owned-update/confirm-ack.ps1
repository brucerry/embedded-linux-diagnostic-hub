# Pure evidence predicate. Does not read or mutate files and never grants launch permission.
function Test-HubOwnedLiveAck {
    param([object]$Ack,[object]$Expected,[object]$Observed)
    if($null -eq $Ack -or $null -eq $Expected -or $null -eq $Observed){return $false}
    if($Ack.schemaVersion -ne 1 -or $Ack.product -cne 'dev.diagnostichub.desktop' -or
       $Ack.source -cne 'trusted main-frame readUpdateInfo after native window visibility' -or
       $Ack.version -cne '0.6.0' -or $Ack.transactionId -cne $Expected.tx -or $Ack.installationId -cne $Expected.id -or
       $Ack.manifestSHA256 -cne $Expected.digest -or $Ack.root -ine $Expected.root -or
       $Ack.nativeExecutable -ine $Expected.exe -or $Ack.profile -ine $Expected.profile -or
       $Observed.exe -ine $Expected.exe -or $Observed.standard -ne $true -or
       $Observed.visible -ne $true -or $Observed.minimized -ne $false -or $Observed.handle -eq 0 -or
       $Ack.pid -isnot [ValueType] -or $Ack.processCreationMs -isnot [ValueType] -or
       $Observed.pid -isnot [ValueType] -or $Observed.creationMs -isnot [ValueType] -or
       $Expected.activatedMs -isnot [ValueType]){return $false}
    $id='^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    if($Expected.tx -cnotmatch $id -or $Expected.id -cnotmatch $id -or $Expected.digest -cnotmatch '^[a-f0-9]{64}$'){return $false}
    $p=[double]$Ack.pid
    $stamp=[double]$Ack.processCreationMs
    $control=[double]$Observed.creationMs
    $since=[double]$Expected.activatedMs
    if(-not [double]::IsFinite($p) -or $p -le 0 -or [math]::Floor($p) -ne $p -or $p -ne $Observed.pid -or
       -not [double]::IsFinite($stamp) -or -not [double]::IsFinite($control) -or -not [double]::IsFinite($since) -or
       $stamp -lt $since-1 -or [math]::Abs($control-$stamp) -gt 1){return $false}
    return ($Observed.productVersion -cin @('0.6.0','0.6.0.0'))
}
