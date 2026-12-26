# Dormant compile-only diagnostic helper source; no stock discovery or native method invocation.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerReadOnlyPrivilegeApproved=$true
$ownerFixtureApproved=$false
function Need([bool]$ok){if(-not $ok){throw 'ordinary-nt-layout-compile-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*180L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context';$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);$budget=[pscustomobject]@{total=[long]0}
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
  $m=$null;if($keep){Need ($cap -le 2097152);$m=[IO.MemoryStream]::new()}
  try{
    Need ($stream.Length -eq $before.Length)
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $before.Length){Live;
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
    while($at -lt $n){Live;$k=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$n-$at));Need ($k -gt 0);$h.AppendData($buf,0,$k);$at+=$k}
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

try{
  Need ($ownerReadOnlyPrivilegeApproved -and -not $ownerFixtureApproved -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64)
  $phase='nt-layout-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $sourcePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-nt-negative-existing-privilege-observe','HubNtNegativeHostPrivilegeLease.cs')
  HoldOne 'src/nt-layout' $sourcePath
  $v=ReadBounded $sourcePath 65536 $true
  Need ($v.bytes -eq 9086 -and $v.sha -ceq '4d5c3572761bcff7cfc1a3ac5298cf72f8d9a14eedbe4b82a80d3481b2b55077' -and $v.sha -ceq $held['src/nt-layout'].sha)
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*private static readonly bool ReadOnlyPrivilegeObservationApproved=true;$').Count -eq 1)
  $phase='sdk-header'
  $sdk=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFilesX86),'Windows Kits','10','Include','10.0.26100.0','um')
  $names=@('winnt.h','securitybaseapi.h','processthreadsapi.h','WinBase.h')
  $texts=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  foreach($name in $names){
    $p=[IO.Path]::Combine($sdk,$name);HoldOne ('sdk/'+$name) $p
    $sv=ReadBounded $p 2097152 $true;Need ($sv.sha -ceq $held['sdk/'+$name].sha -and $sv.bytes -eq $held['sdk/'+$name].bytes)
    $texts.Add($name,[Text.UTF8Encoding]::new($false,$true).GetString($sv.raw))
  }
  $st=$texts['winnt.h']
  $patterns=@(
   '\btypedef\s+struct\s+_LUID\s*\{\s*DWORD\s+LowPart;\s*LONG\s+HighPart;\s*\}\s*LUID,',
   '#include\s+<pshpack4\.h>\s*typedef\s+struct\s+_LUID_AND_ATTRIBUTES\s*\{\s*LUID\s+Luid;\s*DWORD\s+Attributes;\s*\}\s*LUID_AND_ATTRIBUTES,',
   '\btypedef\s+struct\s+_TOKEN_PRIVILEGES\s*\{\s*DWORD\s+PrivilegeCount;\s*LUID_AND_ATTRIBUTES\s+Privileges\[ANYSIZE_ARRAY\];\s*\}\s*TOKEN_PRIVILEGES,',
   '\btypedef\s+struct\s+_TOKEN_STATISTICS\s*\{\s*LUID\s+TokenId;\s*LUID\s+AuthenticationId;\s*LARGE_INTEGER\s+ExpirationTime;\s*TOKEN_TYPE\s+TokenType;\s*SECURITY_IMPERSONATION_LEVEL\s+ImpersonationLevel;\s*DWORD\s+DynamicCharged;\s*DWORD\s+DynamicAvailable;\s*DWORD\s+GroupCount;\s*DWORD\s+PrivilegeCount;\s*LUID\s+ModifiedId;\s*\}\s*TOKEN_STATISTICS,',
   '\btypedef\s+enum\s+_TOKEN_INFORMATION_CLASS\s*\{\s*TokenUser\s*=\s*1,\s*TokenGroups,\s*TokenPrivileges,\s*TokenOwner,\s*TokenPrimaryGroup,\s*TokenDefaultDacl,\s*TokenSource,\s*TokenType,\s*TokenImpersonationLevel,\s*TokenStatistics,\s*TokenRestrictedSids,\s*TokenSessionId,\s*TokenGroupsAndPrivileges,\s*TokenSessionReference,\s*TokenSandBoxInert,\s*TokenAuditPolicy,\s*TokenOrigin,\s*TokenElevationType,\s*TokenLinkedToken,\s*TokenElevation,'
  )
  foreach($p in $patterns){Need ([Regex]::Matches($st,$p).Count -eq 1)}
  $expected=@{'TOKEN_QUERY'='8';'SE_PRIVILEGE_ENABLED_BY_DEFAULT'='1';'SE_PRIVILEGE_ENABLED'='2';'SE_PRIVILEGE_REMOVED'='4';'SE_PRIVILEGE_USED_FOR_ACCESS'='80000000'}
  foreach($k in $expected.Keys){Need ([Regex]::Matches($st,('(?mi)^[ \t]*#define[ \t]+'+$k+'[ \t]+\(\s*0x0*'+$expected[$k]+'L?\s*\)[ \t]*\r?$')).Count -eq 1)}
  Need ([Regex]::Matches($texts['securitybaseapi.h'],'\bBOOL\s+WINAPI\s+GetTokenInformation\s*\(\s*_In_\s+HANDLE\s+TokenHandle,\s*_In_\s+TOKEN_INFORMATION_CLASS\s+TokenInformationClass,\s*_Out_writes_bytes_to_opt_\(TokenInformationLength,\*ReturnLength\)\s+LPVOID\s+TokenInformation,\s*_In_\s+DWORD\s+TokenInformationLength,\s*_Out_\s+PDWORD\s+ReturnLength\s*\)\s*;').Count -eq 1)
  Need ([Regex]::Matches($texts['processthreadsapi.h'],'\bBOOL\s+WINAPI\s+OpenProcessToken\s*\(\s*_In_\s+HANDLE\s+ProcessHandle,\s*_In_\s+DWORD\s+DesiredAccess,\s*_Outptr_\s+PHANDLE\s+TokenHandle\s*\)\s*;').Count -eq 1)
  Need ([Regex]::Matches($texts['processthreadsapi.h'],'\bBOOL\s+WINAPI\s+OpenThreadToken\s*\(\s*_In_\s+HANDLE\s+ThreadHandle,\s*_In_\s+DWORD\s+DesiredAccess,\s*_In_\s+BOOL\s+OpenAsSelf,\s*_Outptr_\s+PHANDLE\s+TokenHandle\s*\)\s*;').Count -eq 1)
  Need ([Regex]::Matches($texts['WinBase.h'],'\bBOOL\s+WINAPI\s+LookupPrivilegeValueW\s*\(\s*_In_opt_\s+LPCWSTR\s+lpSystemName,\s*_In_\s+LPCWSTR\s+lpName,\s*_Out_\s+PLUID\s+lpLuid\s*\)\s*;').Count -eq 1)
  $phase='nt-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-NT-NEGATIVE-EXISTING-PRIVILEGE-V1'
  $PSModuleAutoLoadingPreference='None'
  $utilityPath=[IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll')
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){
    $mod=@(Microsoft.PowerShell.Core\Import-Module -Name $utilityPath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
    Need ($mod.Count -eq 1 -and $mod[0].Path -ceq $utilityPath)
    $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  }
  Need ($cmd.Count -eq 1 -and $cmd[0].ModuleName -cin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Commands.Utility') -and $cmd[0].ImplementingType.FullName -ceq 'Microsoft.PowerShell.Commands.AddTypeCommand' -and $cmd[0].ImplementingType.Assembly.Location -ceq $utilityPath)
  $provider=LoadedName 'Microsoft.PowerShell.Commands.Utility' $utilityPath
  Need ([object]::ReferenceEquals($provider,$cmd[0].ImplementingType.Assembly))
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  foreach($a in $before){Need ($null -eq $a.GetType('HubNtNegativeHostPrivilegeLease',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='nt-layout-compile'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 1 -and $types.Count -le 16)
  $sigType=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubNtNegativeHostPrivilegeLease'){Need ($null -eq $sigType);$sigType=$t}}
  Need ($null -ne $sigType -and $sigType.IsPublic -and $sigType.IsSealed -and -not $sigType.Assembly.IsDynamic -and -not $sigType.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($sigType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$sigType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$sigType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='pure-metadata'
  $flags=[Reflection.BindingFlags]::NonPublic -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly
  $gate=$sigType.GetField('ReadOnlyPrivilegeObservationApproved',$flags)
  Need ($null -ne $gate -and $gate.IsPrivate -and $gate.IsStatic -and $gate.IsInitOnly -and $gate.FieldType -eq [bool])
  $method=$sigType.GetMethod('ObserveReadOnlyVenue',[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly)
  Need ($null -ne $method -and $method.IsStatic -and $method.ReturnType -eq [string] -and $method.GetParameters().Length -eq 1 -and $method.GetParameters()[0].ParameterType -eq [long])
  $pure=$sigType.GetMethod('PureControls',[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly)
  Need ($null -ne $pure -and $pure.GetParameters().Length -eq 0 -and $pure.ReturnType -eq [int])
  $phase='pure-grammar';$result=$pure.Invoke($null,[object[]]@());Need ($result -is [int] -and $result -eq 3)
  $phase='current-host'
  $self=[Diagnostics.Process]::GetCurrentProcess()
  $start=$self.StartTime.ToFileTimeUtc();$actual=$self.MainModule.FileName
  $expectedPath=[IO.Path]::Combine($base,'pwsh.exe')
  Need ($self.Id -eq $PID -and $start -gt 0 -and [IO.Path]::GetFullPath($actual) -ceq $actual -and [string]::Equals($actual,$expectedPath,[StringComparison]::OrdinalIgnoreCase) -and -not $self.HasExited)
  $phase='read-only-privilege'
  $now=[Diagnostics.Stopwatch]::GetTimestamp();$queryUntil=[Math]::Min($until,$now+[Diagnostics.Stopwatch]::Frequency*60L);Need ($queryUntil -gt $now)
  $category=$method.Invoke($null,[object[]]@([long]$queryUntil))
  Need ($category -is [string] -and $category -cin @('enabled','absent','disabled','removed'))
  Live
  $phase='current-host-post'
  Need ($self.Id -eq $PID -and $self.StartTime.ToFileTimeUtc() -eq $start -and $self.MainModule.FileName -ceq $actual -and -not $self.HasExited)
  $self.Dispose();Live
  $phase='closure'
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-NT-NEGATIVE-EXISTING-PRIVILEGE-V1') -ceq $compilerDigest)
  [Console]::WriteLine('::notice title=Existing host privilege capability only::HUB_NT_NEGATIVE_PRIVILEGE_OBSERVATION category='+$category+' tokenRetired=true fixture=false ntCreateFile=false privilegeChanged=false release=false')
  exit 0
}catch{
  [Console]::WriteLine('HUB_NT_NEGATIVE_PRIVILEGE_COMPILE_REFUSED phase='+$phase);exit 1
}finally{foreach($x in $held.Values){$x.stream.Dispose()}}
