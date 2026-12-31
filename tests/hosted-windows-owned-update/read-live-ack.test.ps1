$ErrorActionPreference='Stop'
Add-Type -LiteralPath (Join-Path $PSScriptRoot 'SuccessorWindow.cs')
. (Join-Path $PSScriptRoot 'read-live-ack.ps1')
if([HubOwnedSuccessorWindow]::IsVisible($null,0,[IntPtr]::Zero)){throw 'Empty process admitted'}
$file=Join-Path $PSScriptRoot ('disposable-ack-'+[guid]::NewGuid().ToString('N')+'.json')
try{
    if($null -ne (Read-HubHeldBootAck $file)){throw 'Missing file admitted'}
    [IO.File]::WriteAllText($file,'{"schemaVersion":1}')
    if((Read-HubHeldBootAck $file).schemaVersion -ne 1){throw 'Valid fixture not read'}
    [IO.File]::WriteAllText($file,('a'*16385))
    try {Read-HubHeldBootAck $file;throw 'Oversize admitted'} catch {
        if($_.Exception.Message -cne 'Unsafe app acknowledgement file.'){throw}
    }
}finally{if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}}
'Compiled observer, 4 empty-process/receipt controls passed'
