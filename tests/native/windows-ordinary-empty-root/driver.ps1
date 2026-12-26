# Dormant ordinary controller; no application registry read, archive, candidate, or child launch.
param([Parameter(Mandatory)][string]$ExpectedSid,[Parameter(Mandatory)][string]$ExpectedProfile,[Parameter(Mandatory)][string]$Candidate,[Parameter(Mandatory)][long]$HostDeadline)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerOrdinaryControllerApproved=$false
if(-not $ownerOrdinaryControllerApproved){[Console]::WriteLine('HUB_ORDINARY_CONTROLLER_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'ordinary-driver-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
function Live{Need ([Environment]::TickCount64 -lt $HostDeadline)}
function ReadGrant($stream,[int]$size,[string]$sha){
  Live;$b=[byte[]]::new($size);$at=0
  while($at -lt $b.Length){$n=$stream.Read($b,$at,$b.Length-$at);Need ($n -gt 0);$at+=$n;Live}
  Need ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)).ToLowerInvariant() -ceq $sha)
  return ,$b
}
function PlainPath([string]$p,[bool]$directory){
  Need ($p -and [IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p -and $p.Length -le 512)
  $root=[IO.Path]::GetPathRoot($p);Need ($root -cmatch '\A[A-Z]:\\\z')
  $parts=$p.Substring($root.Length).Split([char]92);$current=$root
  for($i=0;$i -lt $parts.Length;$i++){
    $leaf=$parts[$i];Need ($leaf -and $leaf -cnotin @('.','..') -and $leaf -notmatch '[~:*?"<>|]' -and -not $leaf.EndsWith('.') -and -not $leaf.EndsWith(' '))
    $current=[IO.Path]::Combine($current,$leaf)
    $a=[IO.File]::GetAttributes($current)
    Need (-not ($a -band [IO.FileAttributes]::ReparsePoint))
    $isDir=($a -band [IO.FileAttributes]::Directory) -ne 0
    Need ($isDir -eq ($i -lt $parts.Length-1 -or $directory))
  }
}
function ReadBounded([string]$p,[long]$cap,[bool]$keep=$false){
  PlainPath $p $false
  $before=[IO.FileInfo]::new($p);Need ($before.Exists -and $before.Length -gt 0 -and $before.Length -le $cap)
  $stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $m=$null;if($keep){Need ($cap -le 65536);$m=[IO.MemoryStream]::new()}
  try{
    Need ($stream.Length -eq $before.Length)
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $before.Length){
      $n=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$before.Length-$at));Need ($n -gt 0)
      $h.AppendData($buf,0,$n);if($keep){$m.Write($buf,0,$n)};$at+=$n
    }
    Need ($stream.ReadByte() -eq -1 -and $stream.Length -eq $before.Length)
    PlainPath $p $false;$after=[IO.FileInfo]::new($p)
    Need ($after.Exists -and $after.Length -eq $before.Length -and $after.LastWriteTimeUtc -eq $before.LastWriteTimeUtc)
    $digest=[Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
    $raw=$null;if($keep){$raw=$m.ToArray()}
    return [pscustomobject]@{bytes=$at;sha=$digest;raw=$raw}
  }finally{if($null -ne $m){$m.Dispose()};$h.Dispose();$stream.Dispose()}
}
function RelativeUnder([string]$path,[string]$base){
  Need ($path -and $base -and $path.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase))
  $rel=$path.Substring($base.Length+1);Need ($rel -cmatch '\A[A-Za-z0-9._ +\\-]{1,512}\z')
  return $rel.Replace('\','/')
}
function SetDigest($rows,[string]$domain){
  $keys=[string[]]@($rows.Keys);[Array]::Sort($keys,[StringComparer]::Ordinal)
  $h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256);$nul=[char]0
  try{
    $h.AppendData([Text.Encoding]::ASCII.GetBytes($domain+$nul))
    foreach($k in $keys){$x=$rows[$k];$h.AppendData([Text.Encoding]::ASCII.GetBytes($k+$nul+([long]$x.bytes).ToString([Globalization.CultureInfo]::InvariantCulture)+$nul+$x.sha+$nul))}
    return [Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
  }finally{$h.Dispose()}
}
# Hold only fixed public compiler/runtime/reference assembly paths while compiling
# and observing. This is same-job pathname+byte custody, not signing/loaded-code proof.
function HashHeld($stream,[long]$n){
  Need ($stream.Length -eq $n -and $n -gt 0 -and $n -le 268435456)
  $stream.Position=0;$h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  try{
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $n){$k=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$n-$at));Need ($k -gt 0);$h.AppendData($buf,0,$k);$at+=$k}
    Need ($stream.ReadByte() -eq -1 -and $stream.Length -eq $n)
    return [Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
  }finally{$h.Dispose()}
}
function HoldOne([string]$key,[string]$p){
  Need ($held.Count -lt 256 -and -not $held.ContainsKey($key))
  PlainPath $p $false;$i=[IO.FileInfo]::new($p)
  Need ($i.Exists -and $i.Length -gt 0 -and $i.Length -le 268435456 -and $budget.total -le 536870912-$i.Length)
  $stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    $sha=HashHeld $stream $i.Length
    PlainPath $p $false;$j=[IO.FileInfo]::new($p);Need ($j.Length -eq $i.Length -and $j.LastWriteTimeUtc -eq $i.LastWriteTimeUtc)
    $held.Add($key,[pscustomobject]@{path=$p;stream=$stream;bytes=$i.Length;sha=$sha;stamp=$i.LastWriteTimeUtc})
    $budget.total+=$i.Length
  }catch{$stream.Dispose();throw}
}
function RefRoster([string]$dir){
  PlainPath $dir $true
  $map=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  $folded=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach($p in [IO.Directory]::EnumerateFileSystemEntries($dir)){
    $name=[IO.Path]::GetFileName($p)
    Need ($map.Count -lt 248 -and $name -cmatch '\A[A-Za-z0-9._-]{5,128}\.dll\z' -and $folded.Add($name) -and $p -ceq [IO.Path]::Combine($dir,$name))
    PlainPath $p $false;$map.Add($name,$p)
  }
  Need ($map.Count -gt 0)
  return ,$map
}
function RecheckHeld($refMap,[string]$dir){
  $now=RefRoster $dir
  Need ($now.Count -eq $refMap.Count)
  foreach($name in $refMap.Keys){Need ($now.ContainsKey($name) -and $now[$name] -ceq $refMap[$name])}
  foreach($x in $held.Values){
    Need ((HashHeld $x.stream $x.bytes) -ceq $x.sha)
    $v=ReadBounded $x.path 268435456
    $i=[IO.FileInfo]::new($x.path)
    Need ($v.bytes -eq $x.bytes -and $v.sha -ceq $x.sha -and $i.LastWriteTimeUtc -eq $x.stamp)
  }
}
function LoadedName([string]$name,[string]$path){
  $a=[AppDomain]::CurrentDomain.GetAssemblies();Need ($a.Length -le 512)
  $found=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($x in $a){if($x.GetName().Name -ceq $name){$found.Add($x)}}
  Need ($found.Count -eq 1 -and -not $found[0].IsDynamic -and $found[0].Location -ceq $path)
  return $found[0]
}

$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$budget=[pscustomobject]@{total=[long]0}
$phase='admission'
try{
  Live
  Need ($PSVersionTable.PSVersion.Major -ge 7 -and [Environment]::Is64BitProcess -and
        $ExpectedSid -cmatch '\AS-1-5-21-[0-9]{1,10}-[0-9]{1,10}-[0-9]{1,10}-[0-9]{1,10}\z' -and
        $Candidate -cmatch '\A[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\z' -and
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ceq $ExpectedSid)
  $nativeProfile=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  Need ($nativeProfile -ceq $ExpectedProfile -and [IO.Path]::IsPathFullyQualified($nativeProfile) -and [IO.Path]::GetFullPath($nativeProfile) -ceq $nativeProfile)
  PlainPath $nativeProfile $true
  $phase='grant'
  $inputStream=[Console]::OpenStandardInput()
  $tokenBytes=ReadGrant $inputStream 7546 'f4ce6423cb09e8b78882e6d5b00860e59b05a7e1ab8bff00b19ae25379c2cde9'
  $ownerBytes=ReadGrant $inputStream 16896 'cc5b528309fd658db319083d89e2050955520c89da12633c7d9265161a3cb7ab'
  Need ($inputStream.ReadByte() -eq -1);$inputStream.Dispose();Live
  $phase='compiler'
  $base=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles),'PowerShell','7');Need ($PSHOME -ceq $base)
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-ORDINARY-EMPTY-ROOT-COMPILER-V1'
  $PSModuleAutoLoadingPreference='None'
  $utilityPath=[IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll')
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){
    $mod=@(Microsoft.PowerShell.Core\Import-Module -Name $utilityPath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
    Need ($mod.Count -eq 1 -and $mod[0].Path -ceq $utilityPath)
    $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  }
  Need ($cmd.Count -eq 1 -and $cmd[0].ModuleName -cin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Commands.Utility') -and $cmd[0].ImplementingType.FullName -ceq 'Microsoft.PowerShell.Commands.AddTypeCommand' -and $cmd[0].ImplementingType.Assembly.Location -ceq $utilityPath)
  $provider=LoadedName 'Microsoft.PowerShell.Commands.Utility' $utilityPath;Need ([object]::ReferenceEquals($provider,$cmd[0].ImplementingType.Assembly))
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  foreach($a in $before){Need ($null -eq $a.GetType('HubOrdinaryEmptyRoot',$false,$false) -and $null -eq $a.GetType('HubHostedTargetToken',$false,$false))}
  RecheckHeld $refMap $refDir;Live
  $types=@(& ($cmd[0]) -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($tokenBytes)) -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  $tokenType=$null;foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubHostedTargetToken'){Need ($null -eq $tokenType);$tokenType=$t}}
  Need ($null -ne $tokenType -and -not $tokenType.Assembly.IsDynamic -and -not $tokenType.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($tokenType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$tokenType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$tokenType.Assembly))}
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  $types=@(& ($cmd[0]) -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($ownerBytes)) -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  $target=$null;foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubOrdinaryEmptyRoot'){Need ($null -eq $target);$target=$t}}
  Need ($null -ne $target -and $target.IsPublic -and -not $target.IsAbstract -and $target.IsSealed -and -not $target.Assembly.IsDynamic -and -not $target.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($target.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$target.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$target.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir;Live
  $phase='self-token'
  $self=[Diagnostics.Process]::GetCurrentProcess();$state=[HubHostedTargetToken]::Observe($self)
  Need ($state.pid -eq $self.Id -and $state.token.userSid -ceq $ExpectedSid -and -not $state.token.isElevated -and
        -not $state.token.hasAdministratorsSid -and $state.token.elevationType -eq 1 -and $state.token.integrityRid -eq 8192)
  $phase='empty-root'
  $remaining=[Math]::Min(120000L,$HostDeadline-[Environment]::TickCount64);Need ($remaining -gt 0)
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*($remaining/1000.0))
  $category=[HubOrdinaryEmptyRoot]::Observe($ExpectedProfile,$ExpectedSid,$Candidate,$until)
  Need ($category -ceq 'primary-non-elevated');Live
  $phase='post-token'
  $again=[HubHostedTargetToken]::Observe($self)
  Need ($again.pid -eq $state.pid -and $again.createdFileTime -ceq $state.createdFileTime -and $again.image -ceq $state.image -and
        $again.token.userSid -ceq $ExpectedSid -and -not $again.token.isElevated -and -not $again.token.hasAdministratorsSid -and
        $again.token.elevationType -eq 1 -and $again.token.integrityRid -eq 8192)
  $self.Dispose();Live
  $phase='normal-close'
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-ORDINARY-EMPTY-ROOT-COMPILER-V1') -ceq $compilerDigest)
  foreach($x in $held.Values){$x.stream.Dispose()};$held.Clear();Live
  [Console]::WriteLine('HUB_ORDINARY_CONTROLLER_OK category=primary-non-elevated ownerBound=true emptyRoot=true rootRetired=true tokenRetired=true archive=false managedMain=false launch=false product=false release=false')
  exit 0
}catch{
  [Console]::WriteLine('HUB_ORDINARY_CONTROLLER_REFUSED phase='+$phase)
  Park
}
