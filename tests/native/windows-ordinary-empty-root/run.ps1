# Dormant isolated hosted standard account, one ordinary controller / empty-root diagnostic.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerOrdinaryControllerHostApproved=$false
if(-not $ownerOrdinaryControllerHostApproved){[Console]::WriteLine('HUB_ORDINARY_HOST_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'host-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
function Hash([byte[]]$b){[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)).ToLowerInvariant()}
function ReadSource([string]$p,[int]$size,[string]$sha){
  $item=Get-Item -LiteralPath $p -Force
  Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.Length -eq $size)
  $f=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    Need ($f.Length -eq $size);$b=[byte[]]::new($size);$at=0
    while($at -lt $b.Length){$n=$f.Read($b,$at,$b.Length-$at);Need ($n -gt 0);$at+=$n}
    Need ($f.ReadByte() -eq -1 -and (Hash $b) -ceq $sha);return ,$b
  }finally{$f.Dispose()}
}
function Pump($r){
  if($r.done){return}
  if($null -ne $r.task -and $r.task.IsCompleted){
    $n=$r.task.GetAwaiter().GetResult();$r.task=$null
    if($n -eq 0){$r.done=$true;return}
    $r.at+=$n;Need ($r.at -lt $r.buf.Length)
  }
  if($null -eq $r.task){$r.task=$r.stream.ReadAsync($r.buf,$r.at,$r.buf.Length-$r.at)}
}
function Reader($s){[pscustomobject]@{stream=$s;buf=[byte[]]::new(257);at=0;task=$null;done=$false}}
function Live{Need ([KtmFixtureClock]::Now() -lt $deadline)}
# Only already-retained bounded stream data is classified, never printed.
$nativeRefusalPattern='\AHUB_ORDINARY_CONTROLLER_NATIVE_REFUSED phase=(context|sdk-export|profile-path|token-open|token-no-impersonation|token-user|token-group|token-statistics|token-policy|profile-map|profile-ancestors|profile-identity|root-absent|root-pre-token|root-create|root-initial-empty|root-post-token|root-final-empty|root-disposition|root-close|root-absence|root-post-identity|ancestor-close|token-final|token-close|complete) detail=(none|deadline|handle-retain|handle-close|primary-open|thread-token|token-type|token-elevation|token-elevation-type|token-statistics|token-fixed-other|sid-size|sid-read|sid-layout|volume-map|file-info|final-path|open-name|named-absence|security-query|security-parse|security-free|root-create-native|roster|root-create-(?:null|minus-one)-(?:no-error|unsupported|path|access|handle|sharing|exists|parameter|owner|group|privilege|acl|sid|descriptor|reparse|other)|root-create-exception-(?:entry|dll|marshal|bad-image|seh|argument|type|platform|security|access-violation|other))\r\n\z'
$driverRefusalPattern='\AHUB_ORDINARY_CONTROLLER_REFUSED phase=(admission|grant|compiler|self-token|empty-root|post-token|normal-close)\r\n\z'
$successLine="HUB_ORDINARY_CONTROLLER_OK category=primary-non-elevated ownerBound=true emptyRoot=true rootRetired=true tokenRetired=true archive=false managedMain=false launch=false product=false release=false`r`n"
function OutKind($r){
  if($r.at -eq 0){return 'none'}
  if($r.at -ge $r.buf.Length){return 'overflow'}
  $s=[Text.Encoding]::ASCII.GetString($r.buf,0,$r.at)
  if($s -ceq $successLine){return 'exact-success'}
  if($s -cmatch $driverRefusalPattern){return 'exact-driver-refusal'}
  if($s -cmatch $nativeRefusalPattern){return 'exact-native-refusal'}
  return 'other'
}
function ErrKind($r){
  if($r.at -eq 0){return 'none'}
  if($r.at -ge $r.buf.Length){return 'overflow'}
  return 'nonempty'
}
function Yn([bool]$v){if($v){return 'yes'}else{return 'no'}}

function CommandUnits([string[]]$all){
  Need ($all.Count -ge 2)
  foreach($arg in $all){Need ($arg -cmatch '\A[\x20-\x7e]+\z' -and $arg -notmatch '["\\]$' -and -not $arg.Contains('"'))}
  # .NET BuildCommandLine always quotes executable; ArgumentList quotes only
  # whitespace-containing arguments here: quotes/control/trailing slash excluded.
  $n=$all[0].Length+3
  foreach($arg in $all[1..($all.Count-1)]){$n+=1+$arg.Length;if($arg.Contains(' ')){$n+=2}}
  return $n
}
$phase='admission';$admitted=$false;$accountAttempt=$false
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
        $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-ordinary-empty-root-create-error-active-20261226' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and
        $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and
        $env:RUNNER_ARCH -ceq 'X64' -and [Environment]::UserInteractive -and $PSVersionTable.PSVersion.Major -ge 7 -and
        $env:GITHUB_SHA -cmatch '^[a-f0-9]{40}$' -and (Get-Location).Path -ceq $env:GITHUB_WORKSPACE -and $PSScriptRoot -ceq (Join-Path $env:GITHUB_WORKSPACE 'tests\native\windows-ordinary-empty-root'))
  $e=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  Need ($e.created -is [bool] -and $e.created -and $e.deleted -is [bool] -and -not $e.deleted -and
        $e.before -ceq ('0'*40) -and $e.after -ceq $env:GITHUB_SHA -and $e.ref -ceq $env:GITHUB_REF -and
        $e.repository.id -eq 1405501450 -and $e.repository.full_name -ceq $env:GITHUB_REPOSITORY -and $e.repository.private -is [bool] -and -not $e.repository.private -and
        $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
        $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-ordinary-empty-root-active.yml@'+$env:GITHUB_REF))
  $driver=ReadSource (Join-Path $PSScriptRoot 'driver.ps1') 13639 'cf78573301a9f8e59551eecd0d46116e61be93e4e560dd52b7148d1c3e9cce57'
  $token=ReadSource (Join-Path $env:GITHUB_WORKSPACE 'tests\hosted-windows-standard-downloader\TargetToken.cs') 7546 'f4ce6423cb09e8b78882e6d5b00860e59b05a7e1ab8bff00b19ae25379c2cde9'
  $ownerSource=ReadSource (Join-Path $PSScriptRoot 'HubOrdinaryEmptyRoot.cs') 22074 '7b2c5418d757d9d8852d0c24e2a6361e436e358905fead62096a9c45243b6fcb'
  $ktm=ReadSource (Join-Path $PSScriptRoot 'KtmCustody.cs') 22677 'cb17deecf78016383870da626742e46c3c05d91ff9966ee1487d954844b5723b'
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($token))
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($ktm))
  $deadline=[KtmFixtureClock]::Now()+[uint64]720000
  $pwsh=(Get-Process -Id $PID).Path;$item=Get-Item -LiteralPath $pwsh -Force
  Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
        $item.Name -ieq 'pwsh.exe' -and $pwsh.StartsWith(($env:ProgramFiles+'\PowerShell\'),[StringComparison]::OrdinalIgnoreCase))
  $phase='account';$name='hubr'+[Guid]::NewGuid().ToString('N').Substring(0,12)
  $password=[Security.SecureString]::new();$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
  foreach($ch in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()){$password.AppendChar($ch)}
  [Array]::Clear($random,0,$random.Length);$password.MakeReadOnly()
  Live;$accountAttempt=$true
  $account=New-LocalUser -Name $name -Password $password -Description 'Hub ordinary empty root CI' -AccountExpires ((Get-Date).AddMinutes(15))
  Live;Need ($null -ne $account -and $account.Name -ceq $name -and $account.SID)
  $sid=$account.SID.Value;Need ($sid -cmatch '^S-1-5-21-[0-9]+-[0-9]+-[0-9]+-[0-9]+$')
  $profile=[KtmFixtureProfile]::Expected($name)
  Need ([IO.Path]::IsPathFullyQualified($profile) -and [IO.Path]::GetFullPath($profile) -ceq $profile -and $profile -notmatch '[\x00-\x1f''"]')
  Need (-not (Test-Path -LiteralPath $profile));Live
  Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  $candidate=[Guid]::NewGuid().ToString('D')
  Need ($candidate -cmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
  $phase='stage-create';$stage=Join-Path $env:ProgramData ('HubOrdinaryRootCI-'+[Guid]::NewGuid().ToString('N'))
  Need ([IO.Path]::IsPathFullyQualified($stage) -and [IO.Path]::GetFullPath($stage) -ceq $stage -and $stage -notmatch '[\x00-\x1f''"]' -and -not (Test-Path -LiteralPath $stage))
  Live;$stageItem=New-Item -ItemType Directory -Path $stage;Live
  Need ($stageItem.PSIsContainer -and -not ($stageItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $stageItem.FullName -ceq $stage)
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  Need ($owner -ne $account.SID -and $owner -ne $system)
  $phase='stage-acl'
  $acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetOwner($owner);$acl.SetAccessRuleProtection($true,$false)
  foreach($principal in @($owner,$system,$account.SID)){
    $rights=if($principal -eq $account.SID){'ReadAndExecute'}else{'FullControl'}
    $rule=[Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow')
    $acl.AddAccessRule($rule)
  }
  Live;Set-Acl -LiteralPath $stage -AclObject $acl;Live
  function VerifyStageAcl{
    Live;$actualAcl=Get-Acl -LiteralPath $stage;Live
    $rules=@($actualAcl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
    Need ($actualAcl.AreAccessRulesProtected -and $actualAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value -and $rules.Count -eq 3)
    foreach($principal in @($owner,$system,$account.SID)){
      $a=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal.Value})
      $rights=if($principal -eq $account.SID){[Security.AccessControl.FileSystemRights]::ReadAndExecute -bor [Security.AccessControl.FileSystemRights]::Synchronize}else{[Security.AccessControl.FileSystemRights]::FullControl}
      Need ($a.Count -eq 1 -and -not $a[0].IsInherited -and $a[0].AccessControlType -eq 'Allow' -and $a[0].FileSystemRights -eq $rights -and
          $a[0].InheritanceFlags -eq ([Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit) -and $a[0].PropagationFlags -eq 'None')
    }
  }
  VerifyStageAcl
  $phase='stage-copy';$stagedDriver=Join-Path $stage 'driver.ps1'
  Live;$f=[IO.File]::Open($stagedDriver,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$f.Write($driver,0,$driver.Length);$f.Flush($true)}finally{$f.Dispose()};Live
  $phase='stage-pin'
  Live;$pin=[KtmFixturePins]::Admit($stage,[string[]]@('driver.ps1'),[long[]]@(13639),[string[]]@('cf78573301a9f8e59551eecd0d46116e61be93e4e560dd52b7148d1c3e9cce57'));Live
  Live;$pin.CaptureExactStageSecurity($owner.Value,$sid,$deadline);Live
  $pin.Recheck();VerifyStageAcl
  $phase='controller-config'
  # No source bytes in the credentialed command line. All literal arguments
  # are ASCII, contain no quotes/control chars, and are quoted conservatively.
  $arguments=@('-NoLogo','-NoProfile','-NonInteractive','-File',$stagedDriver,'-ExpectedSid',$sid,'-ExpectedProfile',$profile,'-Candidate',$candidate,'-HostDeadline',$deadline.ToString([Globalization.CultureInfo]::InvariantCulture))
  $all=@($pwsh)+$arguments
  $length=CommandUnits $all
  Need ($length -le 1024)
  [Console]::WriteLine('HUB_ORDINARY_HOST_COMMAND_BOUND units='+$length)
  $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=$pwsh;$start.UseShellExecute=$false
  $start.WorkingDirectory=$stage;$start.UserName=$name;$start.Domain=$env:COMPUTERNAME
  $start.Password=$password;$start.LoadUserProfile=$true
  $start.RedirectStandardInput=$true;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
  foreach($arg in $arguments){$start.ArgumentList.Add($arg)}
  $start.Environment.Clear();$sys=[Environment]::SystemDirectory;$win=[IO.Path]::GetDirectoryName($sys)
  Need ($sys -match '^[A-Z]:\\Windows\\System32$')
  $start.Environment['SystemRoot']=$win;$start.Environment['WINDIR']=$win;$start.Environment['PATH']=([IO.Path]::GetDirectoryName($pwsh)+';'+$sys+';'+$win)
  $start.Environment['ComSpec']=$sys+'\cmd.exe';$start.Environment['USERPROFILE']=$profile
  $start.Environment['APPDATA']=$profile+'\AppData\Roaming';$start.Environment['LOCALAPPDATA']=$profile+'\AppData\Local'
  $start.Environment['TEMP']=$profile+'\AppData\Local\Temp';$start.Environment['TMP']=$start.Environment['TEMP']
  $start.Environment['USERNAME']=$name;$start.Environment['USERDOMAIN']=$env:COMPUTERNAME
  $phase='direct-start';Live;$pin.Recheck();Live;$child=[Diagnostics.Process]::Start($start);Need ($null -ne $child)
  $phase='handle-pipe';$handle=$child.SafeHandle;Need (-not $handle.IsClosed -and -not $handle.IsInvalid)
  $pidHeld=$child.Id;$ptr=$handle.DangerousGetHandle()
  $out=Reader $child.StandardOutput.BaseStream;$err=Reader $child.StandardError.BaseStream
  $phase='token-query';$actual=[HubHostedTargetToken]::Observe($child);Live;$phase='token-identity'
  Need ($actual.pid -eq $pidHeld -and $actual.createdFileTime -cmatch '^[1-9][0-9]{0,19}$' -and $actual.image -ieq $pwsh -and
        $actual.token.userSid -ceq $sid -and -not $actual.token.isElevated -and -not $actual.token.hasAdministratorsSid -and
        $actual.token.elevationType -eq 1 -and $actual.token.integrityRid -eq 8192 -and
        $child.SessionId -eq [Diagnostics.Process]::GetCurrentProcess().SessionId -and -not $child.HasExited)
  Live
  $phase='loaded-query';$loaded=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live;$phase='loaded-profile'
  Need ($loaded.Count -eq 1 -and $loaded[0].SID -ceq $sid -and $loaded[0].Special -is [bool] -and -not $loaded[0].Special -and
        $loaded[0].Loaded -is [bool] -and $loaded[0].Loaded -and $loaded[0].LocalPath -ceq $profile)
  $phase='profile-physical';$profileItem=Get-Item -LiteralPath $profile -Force;Live
  Need ($profileItem.PSIsContainer -and -not ($profileItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $profileItem.FullName -ceq $profile)
  $phase='child-live';$pin.Recheck();VerifyStageAcl;Live
  Need (-not $child.HasExited -and $child.Id -eq $pidHeld -and $child.Handle -eq $ptr -and $handle.DangerousGetHandle() -eq $ptr)
  Live;$admitted=$true
  $phase='grant-write';$stdin=$child.StandardInput.BaseStream;$stdin.Write($token,0,$token.Length);Live;$stdin.Write($ownerSource,0,$ownerSource.Length);Live
  $phase='grant-flush';$stdin.Flush();Live
  $phase='grant-close';$child.StandardInput.Close();Live
  [Console]::WriteLine('HUB_ORDINARY_HOST_GRANT_COMPLETE')
  $phase='credential-dispose';$password.Dispose();Live
  $phase='ordinary-root-wait';$exitObserved='unknown';$zeroObserved='unknown'
  while([KtmFixtureClock]::Now() -lt $deadline){
    $phase='ordinary-root-pump-out';Pump $out
    $phase='ordinary-root-pump-err';Pump $err
    $phase='ordinary-root-parse'
    $line=[Text.Encoding]::ASCII.GetString($out.buf,0,$out.at)
    if($line -cmatch $driverRefusalPattern){
      [Console]::WriteLine('HUB_ORDINARY_HOST_CONTROLLER_REFUSED phase='+$Matches[1]);Park
    }
    if($line -cmatch $nativeRefusalPattern){
      [Console]::WriteLine('HUB_ORDINARY_HOST_NATIVE_REFUSED phase='+$Matches[1]+' detail='+$Matches[2]);Park
    }
    $phase='ordinary-root-wait'
    if($out.done -and $err.done){
      $exited=$child.HasExited;$exitObserved=Yn $exited
      if($exited){break}
    }
    Start-Sleep -Milliseconds 20
  }
  $phase='ordinary-root-deadline';Live
  $phase='ordinary-root-eof';Need ($out.done -and $err.done)
  $phase='ordinary-root-exit-observe';$exited=$child.HasExited;$exitObserved=Yn $exited;Need $exited
  $phase='ordinary-root-stderr';Need ($err.at -eq 0)
  $phase='ordinary-root-stdout';Need ([Text.Encoding]::ASCII.GetString($out.buf,0,$out.at) -ceq $successLine)
  $phase='ordinary-root-wait-exit';$child.WaitForExit()
  $phase='ordinary-root-exit-check';$zero=($child.ExitCode -eq 0);$zeroObserved=Yn $zero
  Need ($zero -and $child.Id -eq $pidHeld -and $child.Handle -eq $ptr -and $handle.DangerousGetHandle() -eq $ptr)
  $phase='ordinary-root-close';Live;$child.StandardOutput.Close();$child.StandardError.Close();$child.Dispose();Need ($handle.IsClosed);Live
  $phase='stage-close';Live;$pin.Recheck();VerifyStageAcl;Live
  $pin.RetireExactStage($deadline);$pin=$null;Live
  $phase='cleanup';$current=Get-LocalUser -SID $account.SID;Live
  Need ($current.Name -ceq $name -and $current.SID.Value -ceq $sid -and $current.Enabled -is [bool] -and $current.Enabled)
  Live;Disable-LocalUser -SID $account.SID;Live
  $disabled=Get-LocalUser -SID $account.SID;Live
  Need ($disabled.Name -ceq $name -and $disabled.SID.Value -ceq $sid -and $disabled.Enabled -is [bool] -and -not $disabled.Enabled)
  $rows=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live
  Need ($rows.Count -eq 1 -and $rows[0].SID -ceq $sid -and $rows[0].Special -is [bool] -and -not $rows[0].Special -and
        $rows[0].Loaded -is [bool] -and -not $rows[0].Loaded -and $rows[0].LocalPath -ceq $profile)
  Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  $pi=Get-Item -LiteralPath $profile -Force;Live
  Need ($pi.PSIsContainer -and -not ($pi.Attributes -band [IO.FileAttributes]::ReparsePoint))
  Live;Need ([KtmFixtureProfile]::RemoveExactBefore($sid,$profile,$name,$deadline));Live
  $absent=-not(Test-Path -LiteralPath $profile);Live;Need $absent
  $rows=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live;Need ($rows.Count -eq 0)
  Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  Remove-LocalUser -SID $account.SID;Live
  $rows=@(Get-CimInstance -ClassName Win32_UserAccount -Filter "SID='$sid' AND LocalAccount=True");Live;Need ($rows.Count -eq 0)
  [Console]::WriteLine('HUB_ORDINARY_HOST_COMPLETE category=primary-non-elevated ownerBound=true emptyRoot=true rootRetired=true childRetired=true fixtureRemoved=true archive=false managedMain=false launch=false product=false release=false')
  exit 0
}catch{
  if($phase.StartsWith('ordinary-root-',[StringComparison]::Ordinal)){
    $outKind='unknown';$errKind='unknown';$outEof='unknown';$errEof='unknown'
    try{$outKind=OutKind $out;$errKind=ErrKind $err;$outEof=Yn $out.done;$errEof=Yn $err.done}catch{}
    [Console]::WriteLine('HUB_ORDINARY_HOST_REFUSED phase='+$phase+' out='+$outKind+' err='+$errKind+' stdoutEof='+$outEof+' stderrEof='+$errEof+' exit='+$exitObserved+' zero='+$zeroObserved)
  }else{[Console]::WriteLine('HUB_ORDINARY_HOST_REFUSED phase='+$phase)}
  if($accountAttempt){Park}
  exit 1
}
