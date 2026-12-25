# Dormant source-only actual packaged ordinary worker timing controller.
# No worker may start unless a separately reviewed same-job build materializes
# one exact private selection. Stock source and production installer untouched.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
function SelectedTimingHost {
  return $null # DORMANT exact literal; no caller or environment override
}
$selected=SelectedTimingHost
if($null -eq $selected){[Console]::WriteLine('HUB_REGISTRY_TIMING_HOST_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'timing-host-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
function Hash([byte[]]$b){[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)).ToLowerInvariant()}
function PlainPath([string]$p,[bool]$directory){
  Need ([IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p -and $p -cmatch '\A[A-Z]:\\[\x20-\x7e]+\z')
  $i=Get-Item -LiteralPath $p -Force
  Need ($i.PSIsContainer -eq $directory -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.FullName -ceq $p)
  $q=[IO.Path]::GetDirectoryName($p)
  while($q){$a=Get-Item -LiteralPath $q -Force;Need ($a.PSIsContainer -and -not ($a.Attributes -band [IO.FileAttributes]::ReparsePoint));$q=[IO.Path]::GetDirectoryName($q)}
  return $i
}
function HoldExact([string]$p,[long]$size,[string]$sha,[long]$cap){
  $i=PlainPath $p $false;Need ($size -ge 0 -and $size -le $cap -and $i.Length -eq $size -and $sha -cmatch '\A[a-f0-9]{64}\z')
  $f=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  # Caller retains exact immutable handles until all children have retired.
  $script:sourceHolds.Add([pscustomobject]@{stream=$f;path=$p;size=$size;sha=$sha})
  Need ($f.Length -eq $size)
  $actual=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($f)).ToLowerInvariant()
  Need ($actual -ceq $sha -and $f.Position -eq $size -and $f.Length -eq $size)
  $f.Position=0;return $f
}
function ExactBytes($f,[int]$size){
  Need ($f.Length -eq $size);$f.Position=0;$b=[byte[]]::new($size);$at=0
  while($at -lt $size){$n=$f.Read($b,$at,$size-$at);Need ($n -gt 0);$at+=$n}
  Need ($f.ReadByte() -eq -1);$f.Position=0;return ,$b
}
function Live{Need ([KtmFixtureClock]::Now() -lt $deadline)}
function CommandUnits([string[]]$all){
  Need ($all.Count -ge 2)
  foreach($arg in $all){Need ($arg -cmatch '\A[\x20-\x7e]+\z' -and $arg -notmatch '["\\]$' -and -not $arg.Contains('"'))}
  $n=$all[0].Length+3
  foreach($arg in $all[1..($all.Count-1)]){$n+=1+$arg.Length;if($arg.Contains(' ')){$n+=2}}
  return $n
}
function Reader($s,[int]$cap){[pscustomobject]@{stream=$s;buf=[byte[]]::new($cap+1);at=0;task=$null;done=$false}}
function Pump($r){
  if($r.done){return}
  if($null -ne $r.task -and $r.task.IsCompleted){
    $n=$r.task.GetAwaiter().GetResult();$r.task=$null
    if($n -eq 0){$r.done=$true;return}
    $r.at+=$n;Need ($r.at -lt $r.buf.Length)
  }
  if($null -eq $r.task){$r.task=$r.stream.ReadAsync($r.buf,$r.at,$r.buf.Length-$r.at)}
}
function OutputBytes($r){$b=[byte[]]::new($r.at);[Array]::Copy($r.buf,$b,$r.at);return ,$b}
function CheckHandle($p,$h,[int]$id,$ptr){
  Need (-not $h.IsClosed -and -not $h.IsInvalid -and $p.Id -eq $id -and $p.Handle -eq $ptr -and $h.DangerousGetHandle() -eq $ptr)
}
function SetFixtureAcl([string]$p,[string]$ordinary){
  $acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetOwner($owner);$acl.SetAccessRuleProtection($true,$false)
  foreach($principal in @($owner,$system,$account.SID)){
    $rights=if($principal -eq $account.SID){$ordinary}else{'FullControl'}
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow'))
  }
  Live;Set-Acl -LiteralPath $p -AclObject $acl;Live
}
function VerifyAcl([string]$p,[string]$ordinary,[bool]$root,[bool]$dir){
  Live;$actual=Get-Acl -LiteralPath $p;Live
  $rules=@($actual.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  Need ($actual.AreAccessRulesProtected -eq $root -and $actual.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value -and $rules.Count -eq 3)
  foreach($principal in @($owner,$system,$account.SID)){
    $a=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal.Value})
    $rights=if($principal -eq $account.SID){([Security.AccessControl.FileSystemRights]([Enum]::Parse([Security.AccessControl.FileSystemRights],$ordinary,$false))) -bor [Security.AccessControl.FileSystemRights]::Synchronize}else{[Security.AccessControl.FileSystemRights]::FullControl}
    $inherit=if($dir){[Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit}else{[Security.AccessControl.InheritanceFlags]::None}
    Need ($a.Count -eq 1 -and $a[0].IsInherited -eq (-not $root) -and $a[0].AccessControlType -eq 'Allow' -and $a[0].FileSystemRights -eq $rights -and $a[0].InheritanceFlags -eq $inherit -and $a[0].PropagationFlags -eq 'None')
  }
}
function VerifyPackageAcl{
  VerifyAcl $package 'ReadAndExecute' $false $true
  $dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach($n in $names){
    $p=Join-Path $package ($n.Replace('/','\'));VerifyAcl $p 'ReadAndExecute' $false $false
    $parent=[IO.Path]::GetDirectoryName($p)
    while($parent -cne $package){Need ($parent.StartsWith($package+'\',[StringComparison]::Ordinal));if($dirs.Add($parent)){VerifyAcl $parent 'ReadAndExecute' $false $true};$parent=[IO.Path]::GetDirectoryName($parent)}
  }
}
function NewFixtureDirectory([string]$p,[string]$ordinary){
  Need (-not (Test-Path -LiteralPath $p));Live
  $i=New-Item -ItemType Directory -Path $p;Live
  Need ($i.PSIsContainer -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.FullName -ceq $p)
  SetFixtureAcl $p $ordinary;VerifyAcl $p $ordinary $true $true
}
function WriteFresh([string]$p,[byte[]]$bytes){
  Live;$f=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()};Live
}
function CleanEnvironment($psi){
  $psi.Environment.Clear();$psi.Environment['SystemRoot']=$win;$psi.Environment['WINDIR']=$win
  $psi.Environment['PATH']=$sys+';'+$win;$psi.Environment['ComSpec']=$sys+'\cmd.exe'
}
function RenderRecord([byte[]]$descriptor,$selection,[int]$childPid){
  $row=[ordered]@{descriptor=[Convert]::ToBase64String($descriptor);selected=[ordered]@{
    nonce=$selected.nonce;pid=$childPid;sourceCommit=$selected.commit;version=$selected.version;selection=$selection}}
  $rendererInput=[Text.UTF8Encoding]::new($false,$true).GetBytes(($row|ConvertTo-Json -Compress -Depth 5))
  Need ($rendererInput.Length -gt 0 -and $rendererInput.Length -le 6291456)
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$selected.nodePath;$psi.WorkingDirectory=$selected.toolRoot;$psi.UseShellExecute=$false
  $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  $psi.ArgumentList.Add($selected.rendererPath);CleanEnvironment $psi
  $script:rendererPending=$true;Live
  $proc=[Diagnostics.Process]::Start($psi);Need ($null -ne $proc);$h=$proc.SafeHandle;Need (-not $h.IsClosed -and -not $h.IsInvalid)
  $id=$proc.Id;$ptr=$h.DangerousGetHandle()
  $out=Reader $proc.StandardOutput.BaseStream 12000;$err=Reader $proc.StandardError.BaseStream 256
  $write=$proc.StandardInput.BaseStream.WriteAsync($rendererInput,0,$rendererInput.Length);$closedIn=$false
  while([KtmFixtureClock]::Now() -lt $deadline){
    Pump $out;Pump $err
    if(-not $closedIn -and $write.IsCompleted){$write.GetAwaiter().GetResult();$proc.StandardInput.BaseStream.Flush();$proc.StandardInput.Close();$closedIn=$true}
    if($closedIn -and $out.done -and $err.done -and $proc.HasExited){break}
    Start-Sleep -Milliseconds 10
  }
  Live;Need ($closedIn -and $out.done -and $err.done -and $proc.HasExited -and $err.at -eq 0)
  $proc.WaitForExit();CheckHandle $proc $h $id $ptr;Need ($proc.ExitCode -eq 0)
  $proc.StandardOutput.Close();$proc.StandardError.Close();$proc.Dispose();Need ($h.IsClosed)
  $script:rendererPending=$false
  $text=[Text.UTF8Encoding]::new($false,$true).GetString((OutputBytes $out));$r=$text|ConvertFrom-Json -AsHashtable
  Need ($r.Count -eq 3 -and $r.Contains('record') -and $r.Contains('recordSHA256') -and $r.Contains('grant') -and $r.recordSHA256 -cmatch '\A[a-f0-9]{64}\z')
  Need ($text -ceq ('{"record":"'+$r.record+'","recordSHA256":"'+$r.recordSHA256+'","grant":"'+$r.grant+'"}'))
  $raw=[Convert]::FromBase64String($r.record);$grant=[Convert]::FromBase64String($r.grant)
  Need ([Convert]::ToBase64String($raw) -ceq $r.record -and $raw.Length -gt 0 -and $raw.Length -le 8192 -and (Hash $raw) -ceq $r.recordSHA256 -and
        [Convert]::ToBase64String($grant) -ceq $r.grant -and $grant.Length -eq 144 -and
        [Text.Encoding]::ASCII.GetString($grant) -ceq ('HUB_REG_GRANT '+$selected.nonce+' '+$r.recordSHA256+"`n"))
  return [pscustomobject]@{raw=$raw;grant=$grant;sha=$r.recordSHA256}
}
$phase='admission';$effects=$false;$workerPending=$false;$rendererPending=$false
$sourceHolds=[Collections.Generic.List[object]]::new()
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-original-packaged-registry-timing-20261226' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and
    $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and
    $env:GITHUB_SHA -ceq $selected.commit -and $env:GITHUB_WORKFLOW_SHA -ceq $selected.commit -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-original-packaged-registry-timing.yml@'+$env:GITHUB_REF) -and
    $selected.commit -cmatch '\A[a-f0-9]{40}\z' -and $selected.sourceTree -cmatch '\A[a-f0-9]{40}\z' -and
    $selected.nonce -cmatch '\A[a-f0-9]{64}\z' -and $selected.version -ceq '0.6.0' -and [Environment]::Is64BitProcess)
  $event=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  Need ($event.created -is [bool] -and $event.created -and $event.deleted -is [bool] -and -not $event.deleted -and $event.before -ceq ('0'*40) -and $event.after -ceq $selected.commit -and $event.repository.id -eq 1405501450 -and $event.repository.full_name -ceq $env:GITHUB_REPOSITORY -and $event.repository.private -is [bool] -and -not $event.repository.private -and $event.ref -ceq $env:GITHUB_REF)
  $sourceToken=HoldExact (Join-Path $env:GITHUB_WORKSPACE 'tests\hosted-windows-standard-downloader\TargetToken.cs') 7546 'f4ce6423cb09e8b78882e6d5b00860e59b05a7e1ab8bff00b19ae25379c2cde9' 65536
  $sourceProfile=HoldExact (Join-Path $PSScriptRoot 'KtmCustody.cs') 14744 '8b7d1e938114ddf6aee4420501a700b6c530ad00416cd5c5afba93db8d3c4425' 65536
  $sourcePhysical=HoldExact (Join-Path $PSScriptRoot 'KtmRegistryTimingCustody.cs') 15827 '6ee74b34a781549262d0c0c3349c1f9d1fd4cba004cb2777f3300f463f7997b0' 65536
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString((ExactBytes $sourceToken 7546)))
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString((ExactBytes $sourceProfile 14744)))
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString((ExactBytes $sourcePhysical 15827)))
  $deadline=[KtmFixtureClock]::Now()+[uint64]720000
  $sys=[Environment]::SystemDirectory;$win=[IO.Path]::GetDirectoryName($sys);Need ($sys -cmatch '\A[A-Z]:\\Windows\\System32\z')
  $stage=Join-Path $env:ProgramData ('HubRegistryTiming-'+$selected.nonce.Substring(0,32))
  $package=Join-Path $stage 'payload';$metaPath=Join-Path $stage 'registry-timing-plan.json'
  $bootstrap=Join-Path $env:ProgramData ('HubRegistryTimingBootstrap-'+$selected.nonce.Substring(0,32))
  Need ($selected.stage -ceq $stage -and $selected.recordPath -ceq $metaPath -and $selected.package -ceq $package)
  $null=PlainPath $stage $true;$null=PlainPath $package $true;$null=PlainPath $selected.toolRoot $true
  Need ([IO.Path]::GetDirectoryName($selected.rendererPath) -ceq $selected.toolRoot -and [IO.Path]::GetFileName($selected.rendererPath) -ceq 'registry-timing-host-record.cjs' -and [IO.Path]::GetFileName($selected.nodePath) -ceq 'node.exe')
  $nodeHold=HoldExact $selected.nodePath $selected.nodeBytes $selected.nodeSHA256 536870912
  $rendererHold=HoldExact $selected.rendererPath $selected.rendererBytes $selected.rendererSHA256 2097152
  $descriptorPath=Join-Path $package 'diagnostic-hub-setup-payload.json'
  $descriptorHold=HoldExact $descriptorPath $selected.descriptorBytes $selected.descriptorSHA256 4194304
  $descriptor=ExactBytes $descriptorHold $selected.descriptorBytes
  $manifest=[Text.UTF8Encoding]::new($false,$true).GetString($descriptor)|ConvertFrom-Json -AsHashtable
  Need ($manifest.schemaVersion -eq 1 -and $manifest.product -ceq 'dev.diagnostichub.desktop' -and $manifest.layout -ceq 'windows-nsis' -and
    $manifest.platform -ceq 'win32' -and $manifest.arch -ceq 'x64' -and $manifest.version -ceq $selected.version -and $manifest.sourceCommit -ceq $selected.commit -and
    $manifest.entryPoint -ceq 'Diagnostic Hub.exe' -and $manifest.files.Count -gt 0 -and $manifest.files.Count -le 20000)
  $names=[Collections.Generic.List[string]]::new();$sizes=[Collections.Generic.List[long]]::new();$hashes=[Collections.Generic.List[string]]::new()
  foreach($f in $manifest.files){Need ($f.Count -eq 4 -and $f.kind -ceq 'file' -and $f.path -is [string] -and $f.sha256 -cmatch '\A[a-f0-9]{64}\z' -and ($f.bytes -is [long] -or $f.bytes -is [int]) -and $f.bytes -ge 0 -and $f.bytes -le 2147483648);$names.Add($f.path);$sizes.Add($f.bytes);$hashes.Add($f.sha256)}
  $names.Add('diagnostic-hub-setup-payload.json');$sizes.Add($descriptor.Length);$hashes.Add((Hash $descriptor))
  $phase='account';$name='hubr'+[Guid]::NewGuid().ToString('N').Substring(0,12)
  $password=[Security.SecureString]::new();$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
  foreach($ch in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()){$password.AppendChar($ch)}
  [Array]::Clear($random,0,$random.Length);$password.MakeReadOnly()
  Live;$effects=$true;$account=New-LocalUser -Name $name -Password $password -Description 'Hub packaged registry timing CI' -AccountExpires ((Get-Date).AddMinutes(15));Live
  Need ($null -ne $account -and $account.Name -ceq $name -and $account.SID)
  $sid=$account.SID.Value;Need ($sid -cmatch '\AS-1-5-21-[0-9]+-[0-9]+-[0-9]+-[0-9]+\z')
  $profile=[KtmFixtureProfile]::Expected($name);Need (-not (Test-Path -LiteralPath $profile));Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18');Need ($owner -ne $account.SID -and $owner -ne $system)
  $phase='package-custody';SetFixtureAcl $stage 'ReadAndExecute';VerifyAcl $stage 'ReadAndExecute' $true $true
  $custody=[KtmRegistryTimingCustody]::AdmitPackage($stage,$package,$names.ToArray(),$sizes.ToArray(),$hashes.ToArray());Live
  VerifyPackageAcl
  NewFixtureDirectory $bootstrap 'Modify';$custody.AdmitBootstrap($bootstrap);Live
  $candidate=[Guid]::NewGuid().ToString('D')
  $dest=Join-Path $profile ('HubRegistryTimingDestination-'+$selected.nonce.Substring(0,32))
  $root=Join-Path $dest 'Diagnostic Hub'
  $channel=Join-Path $profile ('HubRegistryTimingChannel-'+$selected.nonce.Substring(0,32))
  $request=Join-Path $channel 'setup-request.ini';$response=Join-Path $channel 'setup-response.ini'
  $exe=Join-Path $package 'Diagnostic Hub.exe'
  $argv=@(('--user-data-dir='+$bootstrap),'--diagnostic-hub-setup-worker',('--request='+$request),('--response='+$response))
  Need ((CommandUnits (@($exe)+$argv)) -le 1024)
  $phase='worker-start';$psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$exe;$psi.WorkingDirectory=$package;$psi.UseShellExecute=$false
  $psi.UserName=$name;$psi.Domain=$env:COMPUTERNAME;$psi.Password=$password;$psi.LoadUserProfile=$true
  $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  foreach($arg in $argv){$psi.ArgumentList.Add($arg)}
  CleanEnvironment $psi
  $psi.Environment['USERPROFILE']=$profile;$psi.Environment['APPDATA']=$profile+'\AppData\Roaming';$psi.Environment['LOCALAPPDATA']=$profile+'\AppData\Local'
  $psi.Environment['TEMP']=$profile+'\AppData\Local\Temp';$psi.Environment['TMP']=$psi.Environment['TEMP'];$psi.Environment['USERNAME']=$name;$psi.Environment['USERDOMAIN']=$env:COMPUTERNAME
  Live;$workerPending=$true;$worker=[Diagnostics.Process]::Start($psi);Need ($null -ne $worker)
  $hold=$worker.SafeHandle;Need (-not $hold.IsClosed -and -not $hold.IsInvalid);$pidHeld=$worker.Id;$ptr=$hold.DangerousGetHandle()
  $out=Reader $worker.StandardOutput.BaseStream 256;$err=Reader $worker.StandardError.BaseStream 256;Pump $out;Pump $err
  $phase='worker-profile';$token=[HubHostedTargetToken]::Observe($worker);Live
  Need ($token.pid -eq $pidHeld -and $token.createdFileTime -cmatch '\A[1-9][0-9]{0,19}\z' -and $token.image -ieq $exe -and
    $token.token.userSid -ceq $sid -and -not $token.token.isElevated -and -not $token.token.hasAdministratorsSid -and $token.token.elevationType -eq 1 -and $token.token.integrityRid -eq 8192 -and
    $worker.SessionId -eq [Diagnostics.Process]::GetCurrentProcess().SessionId -and -not $worker.HasExited)
  $loaded=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live
  Need ($loaded.Count -eq 1 -and $loaded[0].SID -ceq $sid -and $loaded[0].Special -is [bool] -and -not $loaded[0].Special -and $loaded[0].Loaded -is [bool] -and $loaded[0].Loaded -and $loaded[0].LocalPath -ceq $profile)
  $null=PlainPath $profile $true;$null=PlainPath ($profile+'\AppData\Roaming') $true
  $phase='fixture-channel';NewFixtureDirectory $dest 'ReadAndExecute';NewFixtureDirectory $channel 'Modify'
  $ini=[byte[]]([byte[]]@(255,254)+[Text.UnicodeEncoding]::new($false,$false,$true).GetBytes("[setup]`r`noperation=probe`r`nroot="+$root+"`r`n"))
  WriteFresh $request $ini;VerifyAcl $request 'Modify' $false $false
  $custody.AdmitProfileChannel($profile,$dest,$channel,$ini.Length,(Hash $ini));Live
  $sel=[ordered]@{requestPath=$request;responsePath=$response;root=$root;parent=$dest;
    parentDev=$custody.ParentDev;parentIno=$custody.ParentIno;home=$profile;appData=$profile+'\AppData\Roaming';
    executable=$exe;sourceRoot=$package;id=$candidate}
  $phase='metadata-render';$record=RenderRecord $descriptor $sel $pidHeld;Live
  WriteFresh $metaPath $record.raw;VerifyAcl $metaPath 'ReadAndExecute' $false $false
  $custody.AdmitMetadata($metaPath,$record.raw.Length,$record.sha);Live
  VerifyAcl $stage 'ReadAndExecute' $true $true;VerifyAcl $dest 'ReadAndExecute' $true $true;VerifyAcl $channel 'Modify' $true $true
  $custody.BeforeGrant();CheckHandle $worker $hold $pidHeld $ptr;Need (-not $worker.HasExited)
  Pump $out;Pump $err;Need ($out.at -eq 0 -and $err.at -eq 0)
  $phase='grant';$stdin=$worker.StandardInput.BaseStream;$stdin.Write($record.grant,0,$record.grant.Length);Live;$stdin.Flush();Live;$worker.StandardInput.Close();Live
  $password.Dispose()
  $phase='worker-close'
  while([KtmFixtureClock]::Now() -lt $deadline){Pump $out;Pump $err;if($out.done -and $err.done -and $worker.HasExited){break};Start-Sleep -Milliseconds 20}
  Live;Need ($out.done -and $err.done -and $worker.HasExited -and $out.at -eq 0 -and $err.at -eq 0)
  $worker.WaitForExit();CheckHandle $worker $hold $pidHeld $ptr;$code=$worker.ExitCode;Need ($code -in @(0,1))
  $worker.StandardOutput.Close();$worker.StandardError.Close();$worker.Dispose();Need ($hold.IsClosed);$workerPending=$false
  $phase='postimage';$raw=$custody.AfterNormalWorkerClose();Live
  Need ($raw.Length -gt 2 -and $raw[0] -eq 255 -and $raw[1] -eq 254)
  $reply=[Text.UnicodeEncoding]::new($false,$false,$true).GetString($raw,2,$raw.Length-2)
  $pattern='\A\[setup\]\r\nproduct=DiagnosticHub\r\nregistryTimingVersion=1\r\nregistryTimingOutcome=(absent|refused|timeout|nonzero)\r\nregistryTimingPhase=(pre-marker|entry|open-pending|absent|present|present-closed|result-pending|result-written|unknown)\r\n\z'
  Need ($reply -cmatch $pattern);$outcome=$Matches[1];$last=$Matches[2]
  Need (($code -eq 0 -and $outcome -ceq 'absent' -and $last -ceq 'unknown') -or
        ($code -eq 1 -and (($outcome -ceq 'refused' -and $last -ceq 'unknown') -or ($outcome -cin @('timeout','nonzero') -and $last -cne 'unknown'))))
  VerifyAcl $stage 'ReadAndExecute' $true $true;VerifyPackageAcl;VerifyAcl $dest 'ReadAndExecute' $true $true;VerifyAcl $channel 'Modify' $true $true
  foreach($p in $sourceHolds){
    Live;$f=$p.stream;Need ($f.Length -eq $p.size);$f.Position=0
    $null=PlainPath $p.path $false
    Need ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($f)).ToLowerInvariant() -ceq $p.sha -and
          $f.Position -eq $p.size -and (Get-FileHash -LiteralPath $p.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $p.sha);Live
    $f.Dispose()
  }
  $custody.ReleaseAfterReviewedPostimage();Live
  # Only exact new account/profile cleanup; immutable build/bootstrap stage remains
  # in the disposable hosted runner and no unrelated directory is removed.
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
  if($outcome -ceq 'absent'){[Console]::WriteLine('HUB_PACKAGED_REGISTRY_TIMING_OK absent=true worker=retired-zero phases=unobserved installation=false');exit 0}
  [Console]::WriteLine('HUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome='+$outcome+' phase='+$last+' worker=retired-nonzero installation=false');exit 1
}catch{
  [Console]::WriteLine('HUB_PACKAGED_REGISTRY_TIMING_HOST_REFUSED phase='+$phase)
  if($effects -or $workerPending -or $rendererPending -or $sourceHolds.Count -gt 0){Park}
  exit 1
}
