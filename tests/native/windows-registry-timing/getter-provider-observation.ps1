# Read-only existing stock hosted provider predicates; no key, RSA.Create, KAT, Node, npm, or upload.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerGetterProviderObserveApproved=$true
if(-not $ownerGetterProviderObserveApproved){[Console]::WriteLine('HUB_GETTER_PROVIDER_OBSERVATION_DISABLED');exit 1}
function NeedObs([bool]$ok){if(-not $ok){throw 'provider-observation-refused'}}
function ParkObs{while($true){Start-Sleep -Seconds 10}}
function FormatGetterProviderObservation($v,[string[]]$roles){
  $keys=@('runtime','ps','systemDrive','programFiles','psHome','processPath','core','windows','aesSupported','drivePath','driveAcl','programFilesPath','programFilesAcl','powershellPath','powershellAcl','psRootPath','psRootAcl','coreLocation','aesLocation','rsaLocation','automationLocation','cryptoAssemblySame','coreMajor','cryptoMajor','rsaMajor','automationMajor')
  NeedObs ($v.Count -eq $keys.Count -and $roles.Count -eq 4)
  $parts=[Collections.Generic.List[string]]::new()
  foreach($k in $keys){
    NeedObs ($v.Contains($k) -and $v[$k] -is [string])
    if($k -ceq 'ps'){NeedObs ($v[$k] -cmatch '\A(?:7\.5|7\.6|other|unknown)\z')}
    elseif($k -ceq 'runtime' -or $k.EndsWith('Major',[StringComparison]::Ordinal)){NeedObs ($v[$k] -cmatch '\A(?:major9|major10|other|unknown)\z')}
    else{NeedObs ($v[$k] -cmatch '\A(?:pass|fail|unknown|not-attempted)\z')}
    $parts.Add(($k+'='+$v[$k]))
  }
  foreach($role in $roles){NeedObs ($role -cmatch '\A(?:held-exact|path|acl|assembly|not-attempted|unknown)\z')}
  return ('HUB_GETTER_PROVIDER_OBSERVATION_COMPLETE metadataComplete=true '+($parts -join ' ')+' roles='+($roles -join ',')+' knownClosed=true rsaCreated=false kat=false node=false npm=false sourceAcquired=false codeAdmission=false release=false')
}
function ObsBool($fn){
  try{$r=& $fn;NeedObs ($r -is [bool]);if($r){return 'pass'};return 'fail'}catch{return 'unknown'}
}
function ObsMajor($fn){
  try{$n=& $fn;NeedObs ($n -is [int]);if($n -eq 9){return 'major9'};if($n -eq 10){return 'major10'};return 'other'}catch{return 'unknown'}
}
function ObsPs{
  try{
    $v=$PSVersionTable.PSVersion
    if($v.Major -eq 7 -and $v.Minor -eq 5){return '7.5'}
    if($v.Major -eq 7 -and $v.Minor -eq 6){return '7.6'}
    return 'other'
  }catch{return 'unknown'}
}
function ObsTrustedSid([string]$sid){
  return ($sid -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))
}
function ObsPath([string]$p,[bool]$dir){
  if(-not [IO.Path]::IsPathFullyQualified($p) -or [IO.Path]::GetFullPath($p) -cne $p){return $false}
  $i=Get-Item -LiteralPath $p -Force
  if($i.FullName -cne $p -or $i.PSIsContainer -ne $dir -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $false}
  $q=[IO.Path]::GetDirectoryName($p)
  while($q){
    $a=Get-Item -LiteralPath $q -Force
    if($a.FullName -cne $q -or -not $a.PSIsContainer -or ($a.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $false}
    $q=[IO.Path]::GetDirectoryName($q)
  }
  return $true
}
function ObsAclFacts($acl,[bool]$drive){
  if(-not (ObsTrustedSid ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value))){return $false}
  $rights=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  if(-not $drive){$rights=$rights -bor [Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete}
  foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $rights) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){
      if(-not (ObsTrustedSid $r.IdentityReference.Value)){return $false}
    }
  }
  return $true
}
function ObsAcl([string]$p,[bool]$drive){
  $acl=Get-Acl -LiteralPath $p
  return (ObsAclFacts $acl $drive)
}
function ObsDirPair($v,[string]$prefix,[string]$path,[bool]$drive,[bool]$allowed){
  $v[$prefix+'Path']='not-attempted';$v[$prefix+'Acl']='not-attempted'
  if(-not $allowed){return}
  $v[$prefix+'Path']=ObsBool {ObsPath $path $true}
  if($v[$prefix+'Path'] -ceq 'pass'){$v[$prefix+'Acl']=ObsBool {ObsAcl $path $drive}}
}
function ObsFileFacts([string]$p){
  NeedObs (ObsPath $p $false)
  $i=Get-Item -LiteralPath $p -Force
  NeedObs ($i.FullName -ceq $p -and -not $i.PSIsContainer -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.Length -gt 0 -and $i.Length -le 134217728)
  # Validate the exact ACL snapshot retained, not a separate earlier ACL read.
  $acl=Get-Acl -LiteralPath $p;NeedObs (ObsAclFacts $acl $false)
  return [pscustomobject]@{size=[long]$i.Length;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;acl=$acl.Sddl;attributes=$i.Attributes}
}
function ObsFactsEqual($a,$b){
  return ($a.size -eq $b.size -and $a.created -eq $b.created -and $a.written -eq $b.written -and $a.acl -ceq $b.acl -and $a.attributes -eq $b.attributes)
}
function ObsProtectedRoots{
  $items=[Collections.Generic.List[object]]::new()
  foreach($p in @('C:\','C:\Program Files','C:\Program Files\PowerShell','C:\Program Files\PowerShell\7')){
    NeedObs (ObsPath $p $true)
    $i=Get-Item -LiteralPath $p -Force
    NeedObs ($i.FullName -ceq $p -and $i.PSIsContainer -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint))
    $acl=Get-Acl -LiteralPath $p;NeedObs (ObsAclFacts $acl ($p -ceq 'C:\'))
    $items.Add([pscustomobject]@{path=$p;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;acl=$acl.Sddl;attributes=$i.Attributes})
  }
  NeedObs ($items.Count -eq 4)
  return ,$items.ToArray()
}
function RequireObsProtectedRoots($prior){
  $current=ObsProtectedRoots
  NeedObs ($prior.Count -eq 4 -and $current.Count -eq 4)
  for($i=0;$i -lt 4;$i++){
    $a=$prior[$i];$b=$current[$i]
    NeedObs ($a.path -ceq $b.path -and $a.created -eq $b.created -and $a.written -eq $b.written -and $a.acl -ceq $b.acl -and $a.attributes -eq $b.attributes)
  }
}
function ObsReadHash($stream,[long]$size,[long]$until){
  NeedObs ($size -gt 0 -and $size -le 134217728 -and $stream.Length -eq $size);$stream.Position=0
  $h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  try{
    $buf=[byte[]]::new(65536);$at=0L
    while($at -lt $size){
      NeedObs ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)
      $n=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$size-$at))
      NeedObs ($n -gt 0 -and $at -le $size-$n);$h.AppendData($buf,0,$n);$at+=$n
    }
    NeedObs ($at -eq $size -and $stream.ReadByte() -eq -1 -and $stream.Length -eq $size)
    return [Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
  }finally{$h.Dispose()}
}
function ObserveHeldRole($o,[string]$p,[bool]$rootsOK,[string]$location,[long]$until){
  if(-not $rootsOK){return 'not-attempted'}
  if($location -ceq 'unknown'){return 'unknown'}
  if($location -cne 'pass'){return 'assembly'}
  $path=ObsBool {ObsPath $p $false}
  if($path -ceq 'fail'){return 'path'};if($path -cne 'pass'){return 'unknown'}
  $acl=ObsBool {ObsAcl $p $false}
  if($acl -ceq 'fail'){return 'acl'};if($acl -cne 'pass'){return 'unknown'}
  try{$facts=ObsFileFacts $p;$rootFacts=ObsProtectedRoots}catch{return 'unknown'}
  NeedObs (-not $o.pending -and $null -eq $o.first -and $null -eq $o.second)
  # All four protected roots and the exact retained named ACL are checked
  # before each open, while held and again after known closure. A change
  # after acquisition enters the same finite park path; no physical-id claim.
  $o.pending=$true
  NeedObs (ObsFactsEqual $facts (ObsFileFacts $p));RequireObsProtectedRoots $rootFacts
  $o.first=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$o.firstHandle=$o.first.SafeFileHandle
  NeedObs (-not $o.firstHandle.IsClosed -and -not $o.firstHandle.IsInvalid)
  RequireObsProtectedRoots $rootFacts;NeedObs (ObsFactsEqual $facts (ObsFileFacts $p))
  $sha=ObsReadHash $o.first $facts.size $until
  NeedObs (ObsFactsEqual $facts (ObsFileFacts $p));RequireObsProtectedRoots $rootFacts
  $o.second=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$o.secondHandle=$o.second.SafeFileHandle
  NeedObs (-not $o.secondHandle.IsClosed -and -not $o.secondHandle.IsInvalid)
  RequireObsProtectedRoots $rootFacts;NeedObs (ObsFactsEqual $facts (ObsFileFacts $p))
  NeedObs ((ObsReadHash $o.second $facts.size $until) -ceq $sha)
  RequireObsProtectedRoots $rootFacts;NeedObs (ObsFactsEqual $facts (ObsFileFacts $p))
  $o.second.Dispose();NeedObs ($o.secondHandle.IsClosed);$o.second=$null;$o.secondHandle=$null
  RequireObsProtectedRoots $rootFacts;NeedObs (ObsFactsEqual $facts (ObsFileFacts $p))
  $o.first.Dispose();NeedObs ($o.firstHandle.IsClosed);$o.first=$null;$o.firstHandle=$null
  RequireObsProtectedRoots $rootFacts;NeedObs (ObsFactsEqual $facts (ObsFileFacts $p));$o.pending=$false
  return 'held-exact'
}
$o=[pscustomobject]@{pending=$false;first=$null;second=$null;firstHandle=$null;secondHandle=$null}
try{
  NeedObs ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-provider-hold-observation-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-registry-timing-provenance.yml@'+$env:GITHUB_REF) -and (Get-Location).Path -ceq $env:GITHUB_WORKSPACE)
  $ei=Get-Item -LiteralPath $env:GITHUB_EVENT_PATH -Force
  NeedObs (-not $ei.PSIsContainer -and -not ($ei.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $ei.Length -gt 0 -and $ei.Length -le 262144)
  $ev=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  NeedObs ($ev.created -is [bool] -and $ev.created -and $ev.deleted -is [bool] -and -not $ev.deleted -and $ev.before -ceq ('0'*40) -and
    $ev.after -ceq $env:GITHUB_SHA -and $ev.ref -ceq $env:GITHUB_REF -and $ev.repository.id -eq 1405501450 -and $ev.repository.full_name -ceq $env:GITHUB_REPOSITORY)
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*90)
  $v=[ordered]@{}
  $v.runtime=ObsMajor {[Environment]::Version.Major};$v.ps=ObsPs
  $v.systemDrive=ObsBool {$env:SystemDrive -ceq 'C:'};$v.programFiles=ObsBool {$env:ProgramFiles -ceq 'C:\Program Files'}
  $v.psHome=ObsBool {$PSHOME -ceq 'C:\Program Files\PowerShell\7'}
  $v.processPath=ObsBool {[Environment]::ProcessPath -ceq 'C:\Program Files\PowerShell\7\pwsh.exe'}
  $v.core=ObsBool {$PSVersionTable.PSEdition -ceq 'Core'};$v.windows=ObsBool {[Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows)}
  # Static capability metadata only, no key or AES operation.
  $v.aesSupported=ObsBool {[Security.Cryptography.AesGcm]::IsSupported}
  $fixed=($v.systemDrive -ceq 'pass' -and $v.programFiles -ceq 'pass' -and $v.windows -ceq 'pass')
  ObsDirPair $v 'drive' 'C:\' $true $fixed
  ObsDirPair $v 'programFiles' 'C:\Program Files' $false ($fixed -and $v.drivePath -ceq 'pass')
  ObsDirPair $v 'powershell' 'C:\Program Files\PowerShell' $false ($v.programFilesPath -ceq 'pass')
  ObsDirPair $v 'psRoot' 'C:\Program Files\PowerShell\7' $false ($v.powershellPath -ceq 'pass')
  $base='C:\Program Files\PowerShell\7'
  $core=Join-Path $base 'System.Private.CoreLib.dll';$crypto=Join-Path $base 'System.Security.Cryptography.dll';$auto=Join-Path $base 'System.Management.Automation.dll'
  $v.coreLocation=ObsBool {[Object].Assembly.Location -ceq $core}
  $v.aesLocation=ObsBool {[Security.Cryptography.AesGcm].Assembly.Location -ceq $crypto}
  $v.rsaLocation=ObsBool {[Security.Cryptography.RSA].Assembly.Location -ceq $crypto}
  $v.automationLocation=ObsBool {[System.Management.Automation.PSObject].Assembly.Location -ceq $auto}
  $v.cryptoAssemblySame=ObsBool {[object]::ReferenceEquals([Security.Cryptography.AesGcm].Assembly,[Security.Cryptography.RSA].Assembly)}
  $v.coreMajor=ObsMajor {[Object].Assembly.GetName().Version.Major}
  $v.cryptoMajor=ObsMajor {[Security.Cryptography.AesGcm].Assembly.GetName().Version.Major}
  $v.rsaMajor=ObsMajor {[Security.Cryptography.RSA].Assembly.GetName().Version.Major}
  $v.automationMajor=ObsMajor {[System.Management.Automation.PSObject].Assembly.GetName().Version.Major}
  $roots=($fixed -and $v.psHome -ceq 'pass' -and $v.processPath -ceq 'pass' -and $v.core -ceq 'pass')
  foreach($k in @('drivePath','driveAcl','programFilesPath','programFilesAcl','powershellPath','powershellAcl','psRootPath','psRootAcl')){$roots=$roots -and $v[$k] -ceq 'pass'}
  $roots=$roots -and $v.runtime -cin @('major9','major10')
  $coreLocation=if($v.coreLocation -ceq 'unknown' -or $v.coreMajor -ceq 'unknown'){'unknown'}elseif($v.coreLocation -ceq 'pass' -and $v.coreMajor -ceq $v.runtime){'pass'}else{'fail'}
  $cryptoLocation=if($v.aesLocation -ceq 'unknown' -or $v.rsaLocation -ceq 'unknown' -or $v.cryptoAssemblySame -ceq 'unknown' -or $v.cryptoMajor -ceq 'unknown' -or $v.rsaMajor -ceq 'unknown'){'unknown'}elseif($v.aesLocation -ceq 'pass' -and $v.rsaLocation -ceq 'pass' -and $v.cryptoAssemblySame -ceq 'pass' -and $v.cryptoMajor -ceq $v.runtime -and $v.rsaMajor -ceq $v.runtime){'pass'}else{'fail'}
  $autoLocation=if($v.automationLocation -ceq 'unknown' -or $v.automationMajor -ceq 'unknown'){'unknown'}elseif($v.automationLocation -ceq 'pass' -and $v.automationMajor -cin @('major9','major10','other')){'pass'}else{'fail'}
  $roles=@(
    (ObserveHeldRole $o (Join-Path $base 'pwsh.exe') $roots $v.processPath $until),
    (ObserveHeldRole $o $core $roots $coreLocation $until),
    (ObserveHeldRole $o $crypto $roots $cryptoLocation $until),
    (ObserveHeldRole $o $auto $roots $autoLocation $until))
  NeedObs (-not $o.pending -and $null -eq $o.first -and $null -eq $o.second -and $null -eq $o.firstHandle -and $null -eq $o.secondHandle)
  [Console]::WriteLine((FormatGetterProviderObservation $v $roles))
  exit 0
}catch{
  if($o.pending){[Console]::WriteLine('HUB_GETTER_PROVIDER_OBSERVATION_REFUSED phase=held-retirement');ParkObs}
  [Console]::WriteLine('HUB_GETTER_PROVIDER_OBSERVATION_REFUSED phase=observation')
  exit 1
}
