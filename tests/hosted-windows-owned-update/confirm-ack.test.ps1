$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'confirm-ack.ps1')
$expected=@{tx='12345678-1234-1234-1234-123456789012';id='23456789-2345-2345-2345-234567890123';root='C:\own\App';
 exe='C:\own\App\Diagnostic Hub.exe';profile='C:\owned\profile';digest=('d'*64);activatedMs=1601}
$seen=@{pid=1234;creationMs=1601;standard=$true;visible=$true;minimized=$false;handle=11;exe=$expected.exe;productVersion='0.6.0.0'}
$ack=@{schemaVersion=1;product='dev.diagnostichub.desktop';source='trusted main-frame readUpdateInfo after native window visibility';
 version='0.6.0';transactionId=$expected.tx;installationId=$expected.id;manifestSHA256=$expected.digest;
 root=$expected.root;nativeExecutable=$expected.exe;profile=$expected.profile;pid=1234;processCreationMs=1601}
if(-not (Test-HubOwnedLiveAck $ack $expected $seen)){throw 'Expected positive rejected'}
$n=1
foreach($f in @(
    @{k='pid';v=1235},@{k='pid';v='1234'},@{k='processCreationMs';v=1599},@{k='processCreationMs';v=[double]::NaN},
    @{k='manifestSHA256';v=('e'*64)},@{k='transactionId';v=$expected.id},@{k='profile';v='C:\different'},
    @{k='version';v='0.6.0-ci.0'},@{k='source';v='manufactured file'})){
    $x=$ack.Clone();$x[$f.k]=$f.v
    if(Test-HubOwnedLiveAck $x $expected $seen){throw ('Accepted incorrect ack key '+$f.k)}
    $n++
}
foreach($f in @(
    @{k='standard';v=$false},@{k='visible';v=$false},@{k='minimized';v=$true},@{k='handle';v=0},
    @{k='exe';v='C:\other\Diagnostic Hub.exe'},@{k='creationMs';v=1700},@{k='productVersion';v='0.5.2'})){
    $x=$seen.Clone();$x[$f.k]=$f.v
    if(Test-HubOwnedLiveAck $ack $expected $x){throw ('Accepted incorrect process key '+$f.k)}
    $n++
}
Write-Output "$n confirmation predicate cases passed"
