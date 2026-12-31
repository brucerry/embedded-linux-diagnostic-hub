param([Parameter(Mandatory)][ValidatePattern('^S-1-5-21-(?:[0-9]+-){3}[0-9]+$')][string]$AccountSid,
      [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$PairHash,
      [Parameter(Mandatory)][ValidateSet('confirm','rollback')][string]$OutcomeMode)
$ErrorActionPreference='Stop'
$InformationPreference='Continue'
if ([Console]::ReadLine() -cnotmatch '^BEGIN ([a-f0-9]{40})$') {throw 'No admitted host.'}
$admittedCommit=$Matches[1]
if (-not $IsWindows -or -not [Environment]::UserInteractive) { throw 'Interactive Windows required.' }
$stage=Get-Item -LiteralPath $PSScriptRoot -Force
if (-not $stage.PSIsContainer -or ($stage.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    $stage.Parent.FullName -ine [Environment]::GetFolderPath('CommonApplicationData') -or
    $stage.Name -cnotmatch '^HubCI-[a-f0-9]{32}$' -or
    [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -cne $AccountSid) {throw 'Owned staging not verified.'}
$acl=Get-Acl -LiteralPath $stage.FullName
$entries=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) |
    Where-Object { $_.IdentityReference.Value -ceq $AccountSid })
$writes=[Security.AccessControl.FileSystemRights]'Write,Delete,ChangePermissions,TakeOwnership,DeleteSubdirectoriesAndFiles'
if (-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $AccountSid -or
    $entries.Count -ne 1 -or $entries[0].AccessControlType -ne 'Allow' -or
    ($entries[0].FileSystemRights -band $writes)) {throw 'Stage is not protected from test account writes.'}
$idPattern='^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
$asset='Diagnostic-Hub-Windows-x64-Setup.exe'
function Read-PlainFile([string]$Path,[long]$Max) {
    $f=Get-Item -LiteralPath $Path -Force
    if($f.PSIsContainer -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
       $f.Length -le 0 -or $f.Length -gt $Max){throw 'File integrity bound failed.'}
    return $f
}
function Require-PlainDir([string]$Path) {
    $f=Get-Item -LiteralPath $Path -Force
    if(-not $f.PSIsContainer -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Owned directory integrity bound failed.'}
}
function Get-Digest([string]$Path,[long]$Max){
    $f=Read-PlainFile $Path $Max
    return (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Read-Json([string]$Path){
    $f=Read-PlainFile $Path 131072
    return (Get-Content -LiteralPath $f.FullName -Raw | ConvertFrom-Json)
}
$pairFile=Join-Path $PSScriptRoot 'measured-pair.json'
if((Get-Digest $pairFile 4096) -cne $PairHash){throw 'Protected pair receipt mismatch.'}
$pair=Read-Json $pairFile
if($pair.scope -cne 'same-hosted-job-measurement' -or $pair.nativeUpdateVerified -ne $false -or
   $pair.baseline.commit -cne 'a21a377c4cdb55789073eecb73e37acaf91819ad' -or $pair.baseline.version -cne '0.6.0-ci.0' -or
   $pair.successor.commit -cne $admittedCommit -or $pair.successor.version -cne '0.6.0'){
    throw 'Exact pair source mismatch.'
}
foreach($key in @('setupSHA256','payloadSHA256','asarSHA256')){
    if($pair.baseline.$key -cnotmatch '^[a-f0-9]{64}$' -or $pair.successor.$key -cnotmatch '^[a-f0-9]{64}$' -or
       $pair.baseline.$key -ceq $pair.successor.$key){throw 'Update identities must be distinct.'}
}
foreach($file in @('TargetToken.cs','CallbackCapture.cs','baseline-observer.cs','upgrade-observer.cs','SuccessorWindow.cs')){
    Add-Type -LiteralPath (Join-Path $PSScriptRoot $file)
}
. (Join-Path $PSScriptRoot 'invoke-owned-wizard.ps1')
foreach($file in @('confirm-ack.ps1','read-live-ack.ps1','confirm-owned-update.ps1')){. (Join-Path $PSScriptRoot $file)}
function Require-Standard([Diagnostics.Process]$Process,[string]$Exe){
    $state=[HubHostedTargetToken]::Observe($Process)
    if($state.pid -ne $Process.Id -or $state.image -ine $Exe -or $state.token.userSid -cne $AccountSid -or
       $state.token.isElevated -or $state.token.hasAdministratorsSid -or $state.token.elevationType -ne 1 -or
       $state.token.integrityRid -ne 8192){throw 'Unexpected observed process token or image.'}
}
Require-Standard (Get-Process -Id $PID) ([IO.Path]::GetFullPath((Join-Path $PSHOME 'pwsh.exe')))
$env:USERPROFILE=[Environment]::GetFolderPath('UserProfile')
$env:APPDATA=[Environment]::GetFolderPath('ApplicationData')
$env:LOCALAPPDATA=[Environment]::GetFolderPath('LocalApplicationData')
foreach($dir in @($env:USERPROFILE,$env:APPDATA,$env:LOCALAPPDATA)){Require-PlainDir $dir}
$env:TEMP=Join-Path $env:LOCALAPPDATA 'Temp'
$env:TMP=$env:TEMP
[void][IO.Directory]::CreateDirectory($env:TEMP)
Require-PlainDir $env:TEMP
foreach($path in @((Join-Path $env:APPDATA 'DiagnosticHub'),(Join-Path $env:LOCALAPPDATA 'Programs/DiagnosticHub'))){
    if(Test-Path -LiteralPath $path){throw 'Hub state already exists in selected profile.'}
}
$parent=Join-Path $env:USERPROFILE ('Hub-CI-owned-'+[Guid]::NewGuid().ToString('N'))
[void](New-Item -Type Directory -Path $parent)
$install=Join-Path $parent 'App'
$workKey=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
    [Text.Encoding]::UTF8.GetBytes($install.ToLowerInvariant()))).ToLowerInvariant().Substring(0,20)
$work=Join-Path $parent ('.DiagnosticHub-maintenance-'+$workKey)
$journalPath=Join-Path $work 'journal.json'
$ackPath=Join-Path $work 'boot-ack.json'
function Read-Installed([string]$Tree,[object]$Package,[string]$PayloadFile) {
    Require-PlainDir $Tree
    if ((Get-Digest $PayloadFile 131072) -cne $Package.payloadSHA256){throw 'Staged manifest changed.'}
    $reference=Read-Json $PayloadFile
    $meta=Read-Json (Join-Path $Tree '.diagnostic-hub-installation.json')
    $owner=Read-Json (Join-Path $Tree '.diagnostic-hub-ownership.json')
    $r=Join-Path $Tree '.diagnostic-hub-release.json'
    $installed=Read-Json $r
    $digest=Get-Digest $r 131072
    if($meta.installationId -cnotmatch $idPattern -or $owner.transactionId -cnotmatch $idPattern -or
       $owner.installationId -cne $meta.installationId -or $owner.root -ine $install -or $meta.profile -cne 'dedicated' -or
       $meta.manifestSHA256 -cne $digest -or $installed.sourceCommit -cne $Package.commit -or
       $installed.version -cne $Package.version -or $installed.entryPoint -cne 'Diagnostic Hub.exe' -or
       $reference.files.Count -ne $Package.payloadMembers -or $installed.files.Count -ne ($Package.payloadMembers+2)){
        throw 'Installed metadata failed identity checks.'
    }
    $seen=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach($row in $installed.files){
        if($row.path -cnotmatch '^[A-Za-z0-9_.+ ()/-]+$' -or $row.path.StartsWith('/') -or
           $row.path -match '(?:^|/)\.{1,2}(?:/|$)' -or $row.sha256 -cnotmatch '^[a-f0-9]{64}$'){
            throw 'Unexpected installed manifest path.'
        }
        $seen.Add($row.path,$row)
        $parts=$row.path.Split('/')
        $leaf=$Tree
        for($n=0;$n -lt $parts.Count;$n++){
            $leaf=Join-Path $leaf $parts[$n]
            if($n -lt $parts.Count-1){Require-PlainDir $leaf}
        }
        if((Read-PlainFile $leaf 536870912).Length -ne $row.bytes -or (Get-Digest $leaf 536870912) -cne $row.sha256){
            throw 'Installed bytes differ from recorded manifest.'
        }
    }
    foreach($row in $reference.files){
        if(-not $seen.ContainsKey($row.path) -or $seen[$row.path].bytes -ne $row.bytes -or
           $seen[$row.path].sha256 -cne $row.sha256){throw 'Installed payload does not match selected package.'}
    }
    if($seen['diagnostic-hub-setup-payload.json'].sha256 -cne $Package.payloadSHA256 -or
       -not $seen.ContainsKey('Uninstall Diagnostic Hub.exe') -or
       $seen['resources/app.asar'].sha256 -cne $Package.asarSHA256 -or
       $seen['Diagnostic Hub.exe'].sha256 -cne $Package.exeSHA256){throw 'Installed app identities changed.'}
    return @{
        id=$meta.installationId; tx=$owner.transactionId; digest=$digest
        version=$installed.version; sourceCommit=$installed.sourceCommit
        exeSHA256=$seen['Diagnostic Hub.exe'].sha256; asarSHA256=$seen['resources/app.asar'].sha256
        payloadSHA256=$seen['diagnostic-hub-setup-payload.json'].sha256; installedMembers=$seen.Count
    }
}
function Require-Quiescent {
    if(@(Get-CimInstance Win32_Process -Filter "Name='Diagnostic Hub.exe'" -ErrorAction Stop).Count -ne 0){
        throw 'Unexpected running Hub process in disposable runner.'
    }
}
$tokenCheck={param($p,$image) Require-Standard $p $image}
$oldSetup=Join-Path $PSScriptRoot ('fixture/'+$asset)
$newSetup=Join-Path $PSScriptRoot ('candidate/'+$asset)
$oldPayload=Join-Path $PSScriptRoot 'fixture/manifest.json'
$newPayload=Join-Path $PSScriptRoot 'candidate/manifest.json'
$initialGuard={
    param($action,$point)
    if($action -cne 'baseline'){throw 'Wrong setup operation.'}
    if($point -cin @('before-start','before-review') -and (Test-Path -LiteralPath $install)){throw 'Initial installation path occupied.'}
    Require-Quiescent
}
Invoke-HubOwnedWizard -Action baseline -Installer $oldSetup -InstallRoot $install -SetupHash $pair.baseline.setupSHA256 -RequireStandardProcess $tokenCheck -RequireOperationState $initialGuard
$initial=Read-Installed $install $pair.baseline $oldPayload
$profile=$env:APPDATA
foreach($seg in @('DiagnosticHub','profiles',$initial.id)){
    $profile=Join-Path $profile $seg
    if(-not (Test-Path -LiteralPath $profile)){[void](New-Item -Type Directory -Path $profile)}
    Require-PlainDir $profile
}
$marker=Join-Path $profile 'hub-ci-owned-update-canary.txt'
$stream=[IO.File]::Open($marker,'CreateNew','Write','None')
try {$bytes=[Security.Cryptography.RandomNumberGenerator]::GetBytes(48);$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
$markerSHA=Get-Digest $marker 128
$updateGuard={
    param($action,$point)
    if($action -cne 'update' -or (Get-Digest $marker 128) -cne $markerSHA){throw 'Update ownership canary changed.'}
    Require-Quiescent
    if($point -cin @('before-start','before-review')){
        if((Get-Digest (Join-Path $install '.diagnostic-hub-release.json') 131072) -cne $initial.digest){
            throw 'Active baseline identity changed before update.'
        }
    }
}
Invoke-HubOwnedWizard -Action update -Installer $newSetup -InstallRoot $install -SetupHash $pair.successor.setupSHA256 -RequireStandardProcess $tokenCheck -RequireOperationState $updateGuard
$next=Read-Installed $install $pair.successor $newPayload
Require-PlainDir $work
$j=Read-Json $journalPath
if($next.id -cne $initial.id -or $next.tx -ceq $initial.tx -or $j.phase -cne 'candidate-active' -or
   $j.transactionId -cne $next.tx -or $j.installationId -cne $next.id -or
   $j.oldDigest -cne $initial.digest -or $j.candidateDigest -cne $next.digest -or
   $j.candidateVersion -cne '0.6.0' -or (Test-Path -LiteralPath $ackPath)){throw 'Update pending state was not verified.'}
$pending=@{
    journalSHA256=Get-Digest $journalPath 131072; phase=$j.phase; transactionId=$j.transactionId
    installationId=$j.installationId; oldDigest=$j.oldDigest; candidateDigest=$j.candidateDigest
    candidateVersion=$j.candidateVersion; candidateActivatedAt=$j.candidateActivatedAt
}
$prior=Read-Installed (Join-Path $work ('previous-'+$next.tx)) $pair.baseline $oldPayload
if($prior.id -cne $initial.id -or $prior.tx -cne $initial.tx -or $prior.digest -cne $initial.digest -or
   (Get-Digest $marker 128) -cne $markerSHA){throw 'Old app or shared profile did not remain intact.'}
Require-Quiescent
$retained=Join-Path $work ('previous-'+$next.tx)
$pendingGuard={
    Require-PlainDir $work
    Require-PlainDir $retained
    Require-PlainDir $profile
    $current=Read-Json $journalPath
    if($current.phase -cne 'candidate-active' -or $current.installationId -cne $initial.id -or
       $current.transactionId -cne $next.tx -or $current.oldDigest -cne $initial.digest -or
       $current.candidateDigest -cne $next.digest -or
       (Get-Digest $marker 128) -cne $markerSHA -or
       (Get-Digest (Join-Path $retained '.diagnostic-hub-release.json') 131072) -cne $initial.digest -or
       (Get-Digest (Join-Path $retained 'resources/app.asar') 536870912) -cne $pair.baseline.asarSHA256 -or
       (Get-Digest (Join-Path $install 'resources/app.asar') 536870912) -cne $pair.successor.asarSHA256){
        throw 'Pending install or retained previous identity changed.'
    }
}
$outcomeGuard={
    param($expected,$package,$payload)
    if((Test-Path -LiteralPath $journalPath) -or (Test-Path -LiteralPath $retained) -or
       (Test-Path -LiteralPath $ackPath) -or (Test-Path -LiteralPath (Join-Path $work ('stage-'+$next.tx))) -or
       (Test-Path -LiteralPath (Join-Path $work ('cleanup-'+$next.tx+'.json'))) -or
       (Get-Digest $marker 128) -cne $markerSHA){throw 'Maintenance cleanup or profile canary not verified.'}
    $done=Read-Installed $install $package $payload
    if($done.id -cne $initial.id -or $done.digest -cne $expected.digest -or $done.tx -cne $expected.tx){
        throw 'Final installed identity disagrees with selected outcome.'
    }
}
$live=$null
if($OutcomeMode -ceq 'confirm'){
    $expected=@{root=$install;exe=(Join-Path $install 'Diagnostic Hub.exe');profile=$profile;
        id=$next.id;tx=$next.tx;digest=$next.digest;activatedMs=$j.candidateActivatedAt}
    $confirmGuard={& $outcomeGuard $next $pair.successor $newPayload}
    $live=Invoke-HubConfirmOwnedUpdate -Expected $expected -Package $pair.successor -Installer $newSetup -AckPath $ackPath -RetainedPath $retained -RequireStandardProcess $tokenCheck -RequirePreservedStage $pendingGuard -RequireCommittedOutcome $confirmGuard
}else{
    $rollbackGuard={
        param($action,$point)
        if($action -cne 'rollback'){throw 'Expected rollback only.'}
        Require-Quiescent
        if(Test-Path -LiteralPath $ackPath){throw 'Unexpected successor acknowledgement during rollback case.'}
        if($point -cin @('before-start','before-review')){& $pendingGuard}
        else{& $outcomeGuard $initial $pair.baseline $oldPayload}
    }
    Invoke-HubOwnedWizard -Action rollback -Installer $newSetup -InstallRoot $install -SetupHash $pair.successor.setupSHA256 -RequireStandardProcess $tokenCheck -RequireOperationState $rollbackGuard
}
Require-Quiescent
$final=if($OutcomeMode -ceq 'confirm'){Read-Installed $install $pair.successor $newPayload}
    else{Read-Installed $install $pair.baseline $oldPayload}
$case=@{
    schemaVersion=1; mode=$OutcomeMode; protectedPairSHA256=Get-Digest $pairFile 4096
    baseline=$initial; pending=$pending; candidate=$next; predecessor=$prior; final=$final
    profileCanaryBeforeSHA256=$markerSHA; profileCanaryAfterSHA256=Get-Digest $marker 128
    liveSuccessor=$live
}
Write-Output ('HUB_WINDOWS_UPDATE_RECORD '+(ConvertTo-Json $case -Compress -Depth 7))
Write-Output ('HUB_WINDOWS_UPDATE_OUTCOME mode='+$OutcomeMode+'; exact-app=true; profile-preserved=true')
