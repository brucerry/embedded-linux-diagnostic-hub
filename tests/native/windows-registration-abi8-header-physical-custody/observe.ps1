# Dormant four fixed stock header physical custody and raw hash observation; no compiler/installer/link/product/child.
# Reproduce exact prior named candidate digest; physical read-only custody only, no catalog/WinTrust/network request.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerMsvcHeaderPhysicalCustodyApproved=$true
function Need([bool]$ok){if(-not $ok){throw 'stock-msvc-header-physical-custody-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*180L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context';$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);$budget=[pscustomobject]@{total=[long]0}
function NativeRoot([string]$p){
  Need ($p -and $p.Length -ge 3 -and $p -cmatch '\A[A-Z]:\\' -and [IO.Path]::GetFullPath($p) -ceq $p)
  return $p.Substring(0,3)
}
function PlainPath([string]$p,[bool]$directory){
  Need ($p -and [IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p -and $p.Length -le 512)
  $root=NativeRoot $p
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
function HoldOne([string]$key,[string]$p,[long]$cap=268435456){
  Need ($held.Count -lt 256 -and -not $held.ContainsKey($key) -and $cap -gt 0 -and $cap -le 268435456)
  PlainPath $p $false;$i=[IO.FileInfo]::new($p)
  Need ($i.Exists -and $i.Length -gt 0 -and $i.Length -le $cap -and $budget.total -le 536870912-$i.Length)
  $stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    Need ($stream.Length -eq $i.Length -and $stream.Length -le $cap)
    $sha=HashHeld $stream $i.Length
    PlainPath $p $false;$j=[IO.FileInfo]::new($p);Need ($j.Length -eq $i.Length -and $j.LastWriteTimeUtc -eq $i.LastWriteTimeUtc)
    $held.Add($key,[pscustomobject]@{path=$p;stream=$stream;bytes=$i.Length;sha=$sha;stamp=$i.LastWriteTimeUtc;cap=$cap})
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
    $v=ReadBounded $x.path $x.cap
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

function ExistingPlainDir([string]$p){
  $root=NativeRoot $p;$current=$root
  $parts=$p.Substring(3).Split([char]92);Need ($parts.Count -gt 0)
  foreach($leaf in $parts){
    Need ($leaf -and $leaf -cnotin @('.','..') -and $leaf -notmatch '[~:*?"<>|]' -and -not $leaf.EndsWith('.') -and -not $leaf.EndsWith(' '))
    Need ($leaf.Split('.')[0].TrimEnd() -notmatch '\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z')
    $current=[IO.Path]::Combine($current,$leaf)
    try{$attr=[IO.File]::GetAttributes($current)}
    catch{
      $e=$_.Exception
      if($e -is [System.Management.Automation.MethodInvocationException] -or $e -is [System.Management.Automation.GetValueInvocationException]){$e=$e.InnerException}
      if($null -ne $e -and ($e.GetType() -eq [IO.FileNotFoundException] -or $e.GetType() -eq [IO.DirectoryNotFoundException])){return $false}
      throw 'directory-metadata-refused'
    }
    Need (($attr -band [IO.FileAttributes]::Directory) -ne 0 -and ($attr -band [IO.FileAttributes]::ReparsePoint) -eq 0)
  }
  PlainPath $p $true;return $true
}
function FixedHeader([string]$role,[string]$dir,[string]$leaf){
  PlainPath $dir $true;HoldOne ('header/'+$role) ([IO.Path]::Combine($dir,$leaf)) 4194304
}
function VersionList([string]$parent){
  PlainPath $parent $true
  $list=[Collections.Generic.List[string]]::new()
  foreach($p in [IO.Directory]::EnumerateFileSystemEntries($parent)){
    Live;Need ($list.Count -lt 32)
    $leaf=[IO.Path]::GetFileName($p)
    Need ($leaf -cmatch '\A10\.0\.[0-9]{1,8}\.[0-9]{1,8}\z' -and -not $list.Contains($leaf) -and $p -ceq [IO.Path]::Combine($parent,$leaf))
    PlainPath $p $true;$list.Add($leaf)
  }
  Need ($list.Count -gt 0)
  return ,$list.ToArray()
}
try{
  Need ($ownerMsvcHeaderPhysicalCustodyApproved -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64)
  $phase='stock-root'
  $pf=[Environment]::GetEnvironmentVariable('ProgramFiles');$pf86=[Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  PlainPath $pf $true;PlainPath $pf86 $true;Need (-not [string]::Equals($pf,$pf86,[StringComparison]::OrdinalIgnoreCase))
  $candidate=[Collections.Generic.List[string]]::new()
  foreach($p in @($pf,$pf86)){foreach($y in @('2022','2026','18')){
    $r=[IO.Path]::Combine($p,'Microsoft Visual Studio',$y)
    if(-not (ExistingPlainDir $r)){continue}
    foreach($edition in @('Enterprise','Professional','Community','BuildTools')){
      $v=[IO.Path]::Combine($r,$edition)
      if(ExistingPlainDir $v){$candidate.Add($v)}
    }
  }}
  Need ($candidate.Count -eq 1)
  $vs=$candidate[0];$phase='stock-vc-default'
  $default=[IO.Path]::Combine($vs,'VC','Auxiliary','Build','Microsoft.VCToolsVersion.default.txt')
  HoldOne 'metadata/vc-default' $default
  $r=ReadBounded $default 256 $true;Need ($r.sha -ceq $held['metadata/vc-default'].sha)
  $vc=[Text.UTF8Encoding]::new($false,$true).GetString($r.raw).Trim()
  Need ($vc -cmatch '\A14\.[0-9]{1,3}\.[0-9]{1,8}\z')
  $vcRoot=[IO.Path]::Combine($vs,'VC','Tools','MSVC',$vc);PlainPath $vcRoot $true
  $bin=[IO.Path]::Combine($vcRoot,'bin','Hostx64','x64');PlainPath $bin $true
  $phase='sdk-candidates'
  $sdkRoot=[IO.Path]::Combine($pf86,'Windows Kits','10');PlainPath $sdkRoot $true
  $sdkIncludes=[IO.Path]::Combine($sdkRoot,'Include')
  $versions=VersionList $sdkIncludes
  # Candidate selection only, not claimed stock VsDevCmd default or order. The next independent route must establish those.
  $sdk=$null
  foreach($version in $versions){
    Live;$root=[IO.Path]::Combine($sdkIncludes,$version);$complete=$true
    foreach($leaf in @('ucrt','shared','um')){if(-not (ExistingPlainDir ([IO.Path]::Combine($root,$leaf)))){$complete=$false}}
    if($complete -and ($null -eq $sdk -or [version]$version -gt [version]$sdk)){$sdk=$version}
  }
  Need ($null -ne $sdk)
  $sdkInclude=[IO.Path]::Combine($sdkIncludes,$sdk)
  $sdkBin=[IO.Path]::Combine($sdkRoot,'bin',$sdk,'x64');PlainPath $sdkBin $true
  $phase='candidate-roots'
  $roots=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  $roots.Add('vc',[IO.Path]::Combine($vcRoot,'include'))
  $atl=[IO.Path]::Combine($vcRoot,'atlmfc','include');if(ExistingPlainDir $atl){$roots.Add('atlmfc',$atl)}
  foreach($leaf in @('ucrt','shared','um','winrt','cppwinrt')){
    $d=[IO.Path]::Combine($sdkInclude,$leaf)
    if(ExistingPlainDir $d){$roots.Add('sdk-'+$leaf,$d)}
  }
  $ordered=[Collections.Generic.List[string]]::new()
  foreach($role in @('vc','atlmfc','sdk-ucrt','sdk-shared','sdk-um','sdk-winrt','sdk-cppwinrt')){
    if($roots.ContainsKey($role)){
      $d=$roots[$role];PlainPath $d $true
      foreach($prevRole in $ordered){$prev=$roots[$prevRole];Need (-not [string]::Equals($prev,$d,[StringComparison]::OrdinalIgnoreCase) -and -not $prev.StartsWith($d+'\',[StringComparison]::OrdinalIgnoreCase) -and -not $d.StartsWith($prev+'\',[StringComparison]::OrdinalIgnoreCase))}
      $ordered.Add($role)
    }
  }
  foreach($role in @('vc','sdk-ucrt','sdk-shared','sdk-um')){Need ($ordered.Contains($role))}
  # Electron include role not materialized or transferred in this observation.
  FixedHeader 'vc' $roots['vc'] 'vcruntime.h'
  FixedHeader 'sdk-ucrt' $roots['sdk-ucrt'] 'corecrt.h'
  FixedHeader 'sdk-shared' $roots['sdk-shared'] 'sdkddkver.h'
  FixedHeader 'sdk-um' $roots['sdk-um'] 'Windows.h'
  if($roots.ContainsKey('atlmfc')){FixedHeader 'atlmfc' $roots['atlmfc'] 'atlbase.h'}
  if($roots.ContainsKey('sdk-winrt')){FixedHeader 'sdk-winrt' $roots['sdk-winrt'] 'inspectable.h'}
  if($roots.ContainsKey('sdk-cppwinrt')){FixedHeader 'sdk-cppwinrt' $roots['sdk-cppwinrt'] 'winrt\base.h'}
  $phase='fixed-components'
  $tools=[Collections.Generic.List[string]]::new()
  foreach($leaf in @('cl.exe','c1.dll','c1xx.dll','c2.dll','mspdbcore.dll','mspdb140.dll','mspdbsrv.exe')){
    $key='vc/'+$leaf;HoldOne $key ([IO.Path]::Combine($bin,$leaf));$tools.Add($key)
  }
  foreach($leaf in @('rc.exe','mt.exe')){
    $key='sdk/'+$leaf;HoldOne $key ([IO.Path]::Combine($sdkBin,$leaf));$tools.Add($key)
  }
  $stockDigest=SetDigest $held 'HUB-MSVC-STOCK-CANDIDATES-V1'
  Need ($vc -ceq '14.52.37025' -and $sdk -ceq '10.0.26100.0' -and $versions.Length -eq 1 -and $stockDigest -ceq '96c79572c00bbdbe0087c7af0fe3b7ce120907ce49359404031b1cea83b9d2d3')
  Need ([string]::Join(',',$ordered) -ceq 'vc,atlmfc,sdk-ucrt,sdk-shared,sdk-um,sdk-winrt,sdk-cppwinrt')
  $phase='signature-helper-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $sourcePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registration-abi8-header-physical-custody','HubMsvcHeaderPhysicalCustody.cs')
  HoldOne 'src/signature-helper' $sourcePath
  $v=ReadBounded $sourcePath 65536 $true
  Need ($v.bytes -eq 12418 -and $v.sha -ceq '3be44cd53f3ec46295edada64f24239990db0f043d14e4932428884ede151356' -and $v.sha -ceq $held['src/signature-helper'].sha)
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool HeaderPhysicalCustodyApproved=true;$').Count -eq 1)
  $phase='signature-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-MSVC-HEADER-PHYSICAL-CUSTODY-HELPER-V1'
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
  foreach($a in $before){Need ($null -eq $a.GetType('HubMsvcHeaderPhysicalCustody',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='signature-helper-compile'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 1 -and $types.Count -le 16)
  $sigType=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubMsvcHeaderPhysicalCustody'){Need ($null -eq $sigType);$sigType=$t}}
  Need ($null -ne $sigType -and $sigType.IsPublic -and $sigType.IsSealed -and -not $sigType.Assembly.IsDynamic -and -not $sigType.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($sigType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$sigType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$sigType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='fixed-roles'
  $fixed=@('header/vc','header/sdk-ucrt','header/sdk-shared','header/sdk-um')
  $streams=[IO.FileStream[]]::new(4);$digests=[string[]]::new(4);$physicalRoots=[string[]]::new(4)
  for($i=0;$i -lt 4;$i++){
    $x=$held[$fixed[$i]];Need ($x.bytes -gt 0 -and $x.bytes -le 4194304 -and ((HashHeld $x.stream $x.bytes) -ceq $x.sha))
    $streams[$i]=$x.stream;$digests[$i]=$x.sha
    $physicalRoots[$i]=$roots[$fixed[$i].Substring(7)]
    Need ($physicalRoots[$i] -and [IO.Path]::GetDirectoryName($x.path) -ceq $physicalRoots[$i])
  }
  $systemRoot=$env:SystemRoot;PlainPath $systemRoot $true
  $phase='physical-custody'
  $rows=@($sigType::ObserveDormant($streams,$digests,$physicalRoots,$systemRoot))
  Need ($rows.Count -eq 4)
  $facts=[Collections.Generic.List[string]]::new()
  for($i=0;$i -lt 4;$i++){
    $row=$rows[$i];$x=$held[$fixed[$i]]
    Need ($null -ne $row -and $row.Role -eq $i -and $row.HeaderSHA256 -ceq $digests[$i] -and $row.Bytes -eq $x.bytes -and $row.NamedPhysicalEquivalent -and -not $row.Qualified)
    $facts.Add($fixed[$i]+':'+$row.Bytes.ToString([Globalization.CultureInfo]::InvariantCulture)+':'+$row.HeaderSHA256+':physical=true')
  }
  $phase='closure'
  RecheckHeld $refMap $refDir
  Need ((SetDigest $held 'HUB-MSVC-HEADER-PHYSICAL-CUSTODY-HELPER-V1') -ceq $compilerDigest)
  foreach($d in $roots.Values){PlainPath $d $true}
  $now=VersionList $sdkIncludes;Need ($now.Length -eq 1 -and $now[0] -ceq '10.0.26100.0')
  foreach($fact in $facts){[Console]::WriteLine('::notice title=HUB_MSVC_HEADER_PHYSICAL_CUSTODY_ROLE::'+$fact)}
  [Console]::WriteLine('HUB_MSVC_HEADER_PHYSICAL_CUSTODY_OK roles=4 exactPriorNamedDigest=true catalog=false signature=false networkRequest=false qualification=false release=false')
  exit 0
}catch{
  [Console]::WriteLine('HUB_MSVC_HEADER_PHYSICAL_CUSTODY_REFUSED phase='+$phase);exit 1
}finally{foreach($x in $held.Values){$x.stream.Dispose()}}
