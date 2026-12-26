# Dormant compile-only diagnostic helper source; no stock discovery or native method invocation.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerCompileOnlyApproved=$true
$ownerNtPositiveNativeApproved=$false
$ownerNtNegativeNativeApproved=$false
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
  $m=$null;if($keep){Need ($cap -le 65536);$m=[IO.MemoryStream]::new()}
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
  Need ($ownerCompileOnlyApproved -and -not $ownerNtPositiveNativeApproved -and -not $ownerNtNegativeNativeApproved -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64)
  $phase='nt-layout-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $sourcePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-ordinary-nt-capability-sources-compile','HubOrdinaryNtPositiveDirectory.cs')
  HoldOne 'src/nt-layout' $sourcePath
  $v=ReadBounded $sourcePath 65536 $true
  Need ($v.bytes -eq 30250 -and $v.sha -ceq '88ac87cd8dee8f85874adcc862694edd83af4a532911ffcdbcd8beac72fbedc0' -and $v.sha -ceq $held['src/nt-layout'].sha)
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool OrdinaryNtPositiveCapabilityApproved=false;$').Count -eq 1)
  $negativePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-ordinary-nt-capability-sources-compile','HubOrdinaryNtNegativeMountPointLayout.cs')
  HoldOne 'src/negative-layout' $negativePath
  $nv=ReadBounded $negativePath 65536 $true
  Need ($nv.bytes -eq 3501 -and $nv.sha -ceq '5497e3c2c2cc897b6e47a5c98a60a219e3d68d35a0797904c1ea6cf55448b4e0' -and $nv.sha -ceq $held['src/negative-layout'].sha)
  $ntxt=[Text.UTF8Encoding]::new($false,$true).GetString($nv.raw)
  Need ([Regex]::Matches($ntxt,'(?m)^\s*private static readonly bool NegativeFixtureApproved=false;$').Count -eq 1)
  $phase='sdk-header'
  $sdk=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFilesX86),'Windows Kits','10','Include','10.0.26100.0','um','winternl.h')
  HoldOne 'sdk-winternl' $sdk
  $sv=ReadBounded $sdk 65536 $true
  Need ($sv.sha -ceq $held['sdk-winternl'].sha -and $sv.bytes -eq $held['sdk-winternl'].bytes)
  $st=[Text.UTF8Encoding]::new($false,$true).GetString($sv.raw)
  $patterns=@(
   '\btypedef\s+struct\s+_UNICODE_STRING\s*\{\s*USHORT\s+Length;\s*USHORT\s+MaximumLength;\s*PWSTR\s+Buffer;\s*\}\s*UNICODE_STRING;',
   '\btypedef\s+struct\s+_OBJECT_ATTRIBUTES\s*\{\s*ULONG\s+Length;\s*HANDLE\s+RootDirectory;\s*PUNICODE_STRING\s+ObjectName;\s*ULONG\s+Attributes;\s*PVOID\s+SecurityDescriptor;\s*PVOID\s+SecurityQualityOfService;\s*\}\s*OBJECT_ATTRIBUTES;',
   '(?s)\btypedef\s+struct\s+_IO_STATUS_BLOCK\s*\{(?:(?!\}\s*IO_STATUS_BLOCK).)*?union\s*\{\s*NTSTATUS\s+Status;\s*PVOID\s+Pointer;\s*\}\s*DUMMYUNIONNAME;(?:(?!\}\s*IO_STATUS_BLOCK).)*?ULONG_PTR\s+Information;\s*\}\s*IO_STATUS_BLOCK,',
   '\bNTSTATUS\s+NTAPI\s+NtCreateFile\s*\(\s*OUT\s+PHANDLE\s+FileHandle,\s*IN\s+ACCESS_MASK\s+DesiredAccess,\s*IN\s+POBJECT_ATTRIBUTES\s+ObjectAttributes,\s*OUT\s+PIO_STATUS_BLOCK\s+IoStatusBlock,\s*IN\s+PLARGE_INTEGER\s+AllocationSize\s+OPTIONAL,\s*IN\s+ULONG\s+FileAttributes,\s*IN\s+ULONG\s+ShareAccess,\s*IN\s+ULONG\s+CreateDisposition,\s*IN\s+ULONG\s+CreateOptions,\s*IN\s+PVOID\s+EaBuffer\s+OPTIONAL,\s*IN\s+ULONG\s+EaLength\s*\)\s*;'
  )
  foreach($p in $patterns){Need ([Regex]::Matches($st,$p).Count -eq 1)}
  $expected=@{'OBJ_CASE_INSENSITIVE'='40';'OBJ_DONT_REPARSE'='1000';'FILE_CREATE'='2';'FILE_OPEN'='1';'FILE_DIRECTORY_FILE'='1';'FILE_SYNCHRONOUS_IO_NONALERT'='20';'FILE_OPENED'='1';'FILE_CREATED'='2'}
  foreach($k in $expected.Keys){Need ([Regex]::Matches($st,('(?m)^[ \t]*#define[ \t]+'+$k+'[ \t]+0x0*'+$expected[$k]+'L?[ \t]*\r?$')).Count -eq 1)}
  $phase='nt-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-ORDINARY-NT-CAPABILITY-SOURCES-V1'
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
  foreach($a in $before){Need ($null -eq $a.GetType('HubOrdinaryNtPositiveDirectory',$false,$false) -and $null -eq $a.GetType('HubOrdinaryNtNegativeMountPointLayout',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='nt-layout-compile'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 1 -and $types.Count -le 16)
  $sigType=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubOrdinaryNtPositiveDirectory'){Need ($null -eq $sigType);$sigType=$t}}
  Need ($null -ne $sigType -and $sigType.IsPublic -and $sigType.IsSealed -and -not $sigType.Assembly.IsDynamic -and -not $sigType.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($sigType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$sigType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$sigType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='pure-metadata'
  $flags=[Reflection.BindingFlags]::NonPublic -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly
  $gate=$sigType.GetField('OrdinaryNtPositiveCapabilityApproved',$flags)
  Need ($null -ne $gate -and $gate.IsPrivate -and $gate.IsStatic -and $gate.IsInitOnly -and $gate.FieldType -eq [bool])
  $method=$sigType.GetMethod('NtCreateFile',$flags)
  Need ($null -ne $method -and $method.IsStatic -and $method.IsPrivate -and $method.ReturnType -eq [int] -and ($method.Attributes -band [Reflection.MethodAttributes]::PinvokeImpl) -ne 0)
  $params=$method.GetParameters();Need ($params.Length -eq 11)
  $wanted=@([IntPtr],[uint32],[IntPtr],[IntPtr],[IntPtr],[uint32],[uint32],[uint32],[uint32],[IntPtr],[uint32])
  for($i=0;$i -lt $wanted.Length;$i++){Need ($params[$i].ParameterType -eq $wanted[$i] -and -not $params[$i].IsOut -and -not $params[$i].ParameterType.IsByRef)}
  $attributes=@($method.GetCustomAttributesData()|Where-Object {$_.AttributeType -eq [Runtime.InteropServices.DllImportAttribute]})
  Need ($attributes.Count -eq 1 -and $attributes[0].ConstructorArguments.Count -eq 1 -and $attributes[0].ConstructorArguments[0].Value -ceq 'ntdll.dll')
  $named=$attributes[0].NamedArguments; $cc=@($named|Where-Object {$_.MemberName -ceq 'CallingConvention'});$exact=@($named|Where-Object {$_.MemberName -ceq 'ExactSpelling'})
  Need ($cc.Count -eq 1 -and [int]$cc[0].TypedValue.Value -eq 1 -and $exact.Count -eq 1 -and $exact[0].TypedValue.Value -is [bool] -and $exact[0].TypedValue.Value)
  $pure=$sigType.GetMethod('PureControls',[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly)
  Need ($null -ne $pure -and $pure.IsStatic -and $pure.ReturnType -eq [int] -and $pure.GetParameters().Length -eq 0)
  $phase='pure-layout';$result=$pure.Invoke($null,[object[]]@());Need ($result -is [int] -and $result -eq 51)
  $phase='negative-compile'
  RecheckHeld $refMap $refDir
  $ntypes=@(& ($cmd[0]) -Path $negativePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($ntypes.Count -eq 1 -and $ntypes[0] -is [Type])
  $neg=$ntypes[0];Need ($neg.FullName -ceq 'HubOrdinaryNtNegativeMountPointLayout' -and $neg.IsPublic -and $neg.IsSealed -and -not $neg.Assembly.IsDynamic -and -not $neg.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($neg.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default) -and -not [object]::ReferenceEquals($neg.Assembly,$sigType.Assembly))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$neg.Assembly))}
  $phase='negative-metadata'
  $ngate=$neg.GetField('NegativeFixtureApproved',$flags);Need ($null -ne $ngate -and $ngate.IsPrivate -and $ngate.IsStatic -and $ngate.IsInitOnly -and $ngate.FieldType -eq [bool])
  $allFlags=$flags -bor [Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Instance
  foreach($method in $neg.GetMethods($allFlags)){Need (($method.Attributes -band [Reflection.MethodAttributes]::PinvokeImpl) -eq 0)}
  $npure=$neg.GetMethod('PureControls',[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly)
  Need ($null -ne $npure -and $npure.IsStatic -and $npure.ReturnType -eq [int] -and $npure.GetParameters().Length -eq 0)
  $phase='negative-pure';$nresult=$npure.Invoke($null,[object[]]@());Need ($nresult -is [int] -and $nresult -eq 8)
  $phase='closure'
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-ORDINARY-NT-CAPABILITY-SOURCES-V1') -ceq $compilerDigest)
  [Console]::WriteLine('HUB_ORDINARY_NT_CAPABILITY_SOURCES_COMPILE_OK sdkHeader=true purePositive=51 pureNegative=8 observation=false native=false account=false product=false release=false')
  exit 0
}catch{
  [Console]::WriteLine('HUB_ORDINARY_NT_CAPABILITY_SOURCES_COMPILE_REFUSED phase='+$phase);exit 1
}finally{foreach($x in $held.Values){$x.stream.Dispose()}}
