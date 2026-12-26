# Exact compile-only read-only runtime observer: candidate PE is never loaded/run.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$PSModuleAutoLoadingPreference='None'
function Need([bool]$ok){if(-not $ok){throw 'controller-observation-refused'}}
$phase='context'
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
$budget=[pscustomobject]@{total=[long]0};$phase='context'
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and
    $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and
    $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and
    [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8)
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $phase='compiler-hold'
  $fixed=@('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll','System.Reflection.Metadata.dll','System.Collections.Immutable.dll')
  foreach($name in $fixed){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-READONLY-RUNTIME-COMPILER-V1'
  $phase='source'
  $pins=@(@('tests/native/windows-registry-timing/HubStockRuntimeReadOnly.cs',17467,'060869e975658f204023af05aed55b965b216c30e27beba64123701b19074ddd'),@('tests/native/windows-registry-timing/HubDotnetRuntimeObservationReceipt.cs',5631,'af7f78660b015499ec68f0253359f0109395a81260a43a53591676ee54794b1c'))
  $utf=[Text.UTF8Encoding]::new($false,$true);$sourceRows=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  foreach($r in $pins){
    $p=[IO.Path]::Combine($env:GITHUB_WORKSPACE,$r[0].Replace('/',[string][char]92));HoldOne ('source/'+$r[0]) $p
    $raw=ReadBounded $p 65536 $true;Need ($raw.bytes -eq $r[1] -and $raw.sha -ceq $r[2])
    $sourceRows.Add($r[0],[pscustomobject]@{path=$p;bytes=$raw.bytes;sha=$raw.sha;text=$utf.GetString($raw.raw)})
  }
  $compilerDigest=SetDigest $held 'HUB-READONLY-RUNTIME-COMPILER-V1'
  $sourceDigest=SetDigest $sourceRows 'HUB-READONLY-RUNTIME-SOURCE-V1'
  $main=$sourceRows[$pins[0][0]].text;$pure=$sourceRows[$pins[1][0]].text
  Need ([Regex]::Matches($main,'(?m)^\s*static readonly bool ReadOnlyRuntimeObservationApproved=false;$').Count -eq 1 -and
    [Regex]::Matches($main,'(?m)^\s*static readonly bool ReadOnlyRuntimeObservationApproved=true;$').Count -eq 0 -and
    -not $pure.Contains('DllImport') -and -not $pure.Contains('FileStream') -and -not $pure.Contains('Environment.') -and -not $pure.Contains('Process.'))
  $phase='compiler-provider'
  foreach($name in @('Microsoft.CodeAnalysis','Microsoft.CodeAnalysis.CSharp','System.Reflection.Metadata','System.Collections.Immutable')){
    $p=[IO.Path]::Combine($base,$name+'.dll')
    $a=[Reflection.Assembly]::LoadFrom($p);$a2=LoadedName $name $p;Need ([object]::ReferenceEquals($a,$a2))
  }
  RecheckHeld $refMap $refDir
  $phase='compiler-syntax'
  $trees=[Collections.Generic.List[Microsoft.CodeAnalysis.SyntaxTree]]::new()
  foreach($r in $pins){
    $t=[Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($sourceRows[$r[0]].text,[Microsoft.CodeAnalysis.CSharp.CSharpParseOptions]::Default,$r[0],[Text.Encoding]::UTF8,[Threading.CancellationToken]::None)
    $trees.Add($t)
  }
  $refs=[Collections.Generic.List[Microsoft.CodeAnalysis.MetadataReference]]::new()
  $names=[string[]]@($refMap.Keys);[Array]::Sort($names,[StringComparer]::Ordinal)
  foreach($name in $names){$refs.Add([Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($refMap[$name],[Microsoft.CodeAnalysis.MetadataReferenceProperties]::Assembly,$null))}
  Need ($trees.Count -eq 2 -and $refs.Count -eq $refMap.Count)
  $phase='compiler-options'
  $opts=[Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::ConsoleApplication)
  $opts=$opts.WithPlatform([Microsoft.CodeAnalysis.Platform]::X64).WithDeterministic($true).WithConcurrentBuild($false).WithOptimizationLevel([Microsoft.CodeAnalysis.OptimizationLevel]::Release)
  $comp=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('HubStockRuntimeReadOnly',$trees,$refs,$opts)
  function EmitChecked($comp){
    $mem=[IO.MemoryStream]::new()
    try{
      $emit=$comp.Emit($mem)
      Need ($emit.Success -and $mem.Length -gt 0 -and $mem.Length -le 2097152)
      foreach($diag in $emit.Diagnostics){Need ($diag.Severity -ne [Microsoft.CodeAnalysis.DiagnosticSeverity]::Error -and $diag.Severity -ne [Microsoft.CodeAnalysis.DiagnosticSeverity]::Warning)}
      return ,$mem.ToArray()
    }finally{$mem.Dispose()}
  }
  function InspectRefs($md,$allowed){
    $seen=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    foreach($rh in $md.AssemblyReferences){
      $ar=$md.GetAssemblyReference($rh);$name=$md.GetString($ar.Name);$version=$ar.Version.ToString()
      Need ($seen.Count -lt 32 -and $name -cin $allowed -and -not $seen.ContainsKey($name) -and $refMap.ContainsKey($name+'.dll'))
      # Exact emitted reference identity must equal the held BCL reference assembly definition (not a loaded runtime type).
      $rmem=[IO.MemoryStream]::new([IO.File]::ReadAllBytes($refMap[$name+'.dll']),$false)
      try{
        $rp=[System.Reflection.PortableExecutable.PEReader]::new($rmem,[System.Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
        try{
          Need ($rp.HasMetadata);$rd=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($rp,[System.Reflection.Metadata.MetadataReaderOptions]::Default,$null)
          Need ($rd.IsAssembly);$ad=$rd.GetAssemblyDefinition();Need ($rd.GetString($ad.Name) -ceq $name -and $ad.Version.ToString() -ceq $version -and $rd.GetString($ad.Culture) -ceq '' -and $md.GetString($ar.Culture) -ceq '')
          $key=$rd.GetBlobBytes($ad.PublicKey);$token=$md.GetBlobBytes($ar.PublicKeyOrToken)
          Need ($key.Length -gt 0 -and $key.Length -le 16384 -and $token.Length -eq 8 -and ($ar.Flags -band [Reflection.AssemblyFlags]::PublicKey) -eq 0)
          $hash=[Security.Cryptography.SHA1]::HashData($key);$expectedToken=[byte[]]::new(8)
          for($i=0;$i -lt 8;$i++){$expectedToken[$i]=$hash[$hash.Length-1-$i]}
          Need ([Convert]::ToHexString($token) -ceq [Convert]::ToHexString($expectedToken))
        }finally{$rp.Dispose()}
      }finally{$rmem.Dispose()}
      # Compile-only compatibility gate, no alternate target framework. Later actual archive must corroborate runtime files.
      Need (($name -ceq 'netstandard' -and $ar.Version.Major -eq 2) -or ($name -cne 'netstandard' -and $ar.Version -eq [Version]::new(10,0,0,0)))
      $seen.Add($name,$version)
    }
    Need ($seen.ContainsKey('System.Runtime') -and $seen['System.Runtime'] -ceq '10.0.0.0')
    return ,$seen
  }
  $allowed=@('System.Runtime','System.Runtime.Extensions','System.Runtime.InteropServices','System.Runtime.InteropServices.RuntimeInformation','System.Runtime.Loader','System.Runtime.Handles','System.Collections','System.Collections.NonGeneric','System.Collections.Concurrent','System.Security.Cryptography','System.Security.Cryptography.Algorithms','System.Security.Cryptography.Primitives','System.Text.RegularExpressions','System.Text.Encoding','System.Text.Encoding.Extensions','System.IO','System.IO.FileSystem','System.IO.FileSystem.Primitives','System.Memory','System.ObjectModel','System.Globalization','System.Reflection','System.Reflection.Extensions','System.Threading','Microsoft.Win32.Primitives','netstandard')
  $phase='compiler-emit';$candidate=EmitChecked $comp
  $candidateSHA=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($candidate)).ToLowerInvariant()
  $phase='candidate-metadata'
  $mem=[IO.MemoryStream]::new($candidate,$false)
  try{
    $pe=[System.Reflection.PortableExecutable.PEReader]::new($mem,[System.Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
    try{
      $headers=$pe.get_PEHeaders()
      Need ($pe.HasMetadata -and $headers.CoffHeader.Machine -eq [System.Reflection.PortableExecutable.Machine]::Amd64 -and $headers.PEHeader.Magic -eq [System.Reflection.PortableExecutable.PEMagic]::PE32Plus -and
        $headers.PEHeader.Subsystem -eq [System.Reflection.PortableExecutable.Subsystem]::WindowsCui -and ($headers.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::ILOnly) -ne 0 -and
        ($headers.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::NativeEntryPoint) -eq 0)
      $md=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe,[System.Reflection.Metadata.MetadataReaderOptions]::Default,$null)
      Need ($md.IsAssembly);$ad=$md.GetAssemblyDefinition()
      Need ($md.GetString($ad.Name) -ceq 'HubStockRuntimeReadOnly' -and $ad.Version -eq [Version]::new(0,0,0,0))
      $token=$headers.CorHeader.EntryPointTokenOrRelativeVirtualAddress;Need (($token -band 0xff000000) -eq 0x06000000 -and ($token -band 0x00ffffff) -gt 0)
      $mh=[System.Reflection.Metadata.Ecma335.MetadataTokens]::MethodDefinitionHandle($token -band 0x00ffffff)
      $method=$md.GetMethodDefinition($mh);$type=$md.GetTypeDefinition($method.GetDeclaringType())
      Need ($md.GetString($method.Name) -ceq 'Main' -and $md.GetString($type.Name) -ceq 'HubStockRuntimeReadOnly' -and -not $md.GetString($type.Namespace) -and
        ($method.Attributes -band [Reflection.MethodAttributes]::Static) -ne 0 -and ($method.Attributes -band [Reflection.MethodAttributes]::MemberAccessMask) -eq [Reflection.MethodAttributes]::Assembly)
      $refsSeen=InspectRefs $md $allowed
    }finally{$pe.Dispose()}
  }finally{$mem.Dispose()}
  $phase='config-deps'
  # Fixed source-generated framework-dependent config and project-only deps; no probing paths or NuGet assets.
  $config=$utf.GetBytes('{"runtimeOptions":{"tfm":"net10.0","framework":{"name":"Microsoft.NETCore.App","version":"10.0.16"},"rollForward":"Disable"}}'+[char]10)
  $deps=$utf.GetBytes('{"runtimeTarget":{"name":".NETCoreApp,Version=v10.0","signature":""},"compilationOptions":{},"targets":{".NETCoreApp,Version=v10.0":{"HubStockRuntimeReadOnly/0.0.0":{"runtime":{"HubStockRuntimeReadOnly.dll":{}}}}},"libraries":{"HubStockRuntimeReadOnly/0.0.0":{"type":"project","serviceable":false,"sha512":""}}}'+[char]10)
  Need ($config.Length -gt 0 -and $config.Length -le 65536 -and $deps.Length -gt 0 -and $deps.Length -le 65536)
  $cfg=$null;$dep=$null
  try{
    $cfg=[System.Text.Json.JsonDocument]::Parse($utf.GetString($config));$dep=[System.Text.Json.JsonDocument]::Parse($utf.GetString($deps))
    $ro=$cfg.RootElement.GetProperty('runtimeOptions');Need ($ro.GetProperty('tfm').GetString() -ceq 'net10.0' -and $ro.GetProperty('rollForward').GetString() -ceq 'Disable' -and
      $ro.GetProperty('framework').GetProperty('name').GetString() -ceq 'Microsoft.NETCore.App' -and $ro.GetProperty('framework').GetProperty('version').GetString() -ceq '10.0.16')
    $target=$dep.RootElement.GetProperty('runtimeTarget').GetProperty('name').GetString()
    Need ($target -ceq '.NETCoreApp,Version=v10.0' -and $dep.RootElement.GetProperty('targets').GetProperty($target).GetProperty('HubStockRuntimeReadOnly/0.0.0').GetProperty('runtime').GetProperty('HubStockRuntimeReadOnly.dll').ValueKind -eq [System.Text.Json.JsonValueKind]::Object -and
      $dep.RootElement.GetProperty('libraries').GetProperty('HubStockRuntimeReadOnly/0.0.0').GetProperty('type').GetString() -ceq 'project')
  }finally{if($null -ne $cfg){$cfg.Dispose()};if($null -ne $dep){$dep.Dispose()}}
  $configSHA=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($config)).ToLowerInvariant();$depsSHA=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($deps)).ToLowerInvariant()
  $phase='pure-receipt-compile'
  # Separate exact pure source only. Candidate Main is never loaded. No source/path/output bytes are emitted.
  $pureTrees=[Collections.Generic.List[Microsoft.CodeAnalysis.SyntaxTree]]::new();$pureTrees.Add($trees[1])
  $pureOptions=$opts.WithOutputKind([Microsoft.CodeAnalysis.OutputKind]::DynamicallyLinkedLibrary)
  $pureComp=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('HubDotnetRuntimeReceiptPureControls',$pureTrees,$refs,$pureOptions)
  $purePE=EmitChecked $pureComp
  $phase='pure-receipt-metadata'
  $pm=[IO.MemoryStream]::new($purePE,$false)
  try{
    $pp=[System.Reflection.PortableExecutable.PEReader]::new($pm,[System.Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
    try{
      $ph=$pp.get_PEHeaders();Need ($pp.HasMetadata -and $ph.CoffHeader.Machine -eq [System.Reflection.PortableExecutable.Machine]::Amd64 -and $ph.CorHeader.EntryPointTokenOrRelativeVirtualAddress -eq 0)
      $pd=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pp,[System.Reflection.Metadata.MetadataReaderOptions]::Default,$null)
      Need ($pd.IsAssembly -and $pd.GetString($pd.GetAssemblyDefinition().Name) -ceq 'HubDotnetRuntimeReceiptPureControls')
      $pureRefs=InspectRefs $pd @('System.Runtime','System.Collections','System.Text.Encoding','System.Text.Encoding.Extensions','System.Memory','System.Globalization','System.Runtime.Extensions','netstandard')
      foreach($mh in $pd.MethodDefinitions){$method=$pd.GetMethodDefinition($mh);Need (($method.Attributes -band [Reflection.MethodAttributes]::PinvokeImpl) -eq 0)}
    }finally{$pp.Dispose()}
  }finally{$pm.Dispose()}
  $phase='pure-receipt-controls'
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  foreach($a in $before){Need ($a.GetName().Name -cnotin @('HubDotnetRuntimeReceiptPureControls','HubStockRuntimeReadOnly'))}
  $pa=[Reflection.Assembly]::Load($purePE)
  Need ($pa.GetName().Name -ceq 'HubDotnetRuntimeReceiptPureControls' -and -not $pa.IsDynamic -and -not $pa.Location -and $pa.GetTypes().Length -eq 2)
  $pt=$pa.GetType('HubDotnetRuntimeObservationReceipt',$true,$false)
  $method=$pt.GetMethod('PureControls',[Reflection.BindingFlags]::NonPublic -bor [Reflection.BindingFlags]::Static)
  Need ($null -ne $method -and $method.DeclaringType -eq $pt -and $method.GetParameters().Length -eq 0 -and $method.ReturnType -eq [void])
  $null=$method.Invoke($null,@())
  $after=[AppDomain]::CurrentDomain.GetAssemblies();Need ($after.Length -le 512)
  foreach($a in $after){Need ($a.GetName().Name -cne 'HubStockRuntimeReadOnly')}
  $phase='readback'
  foreach($row in $sourceRows.Values){$again=ReadBounded $row.path 65536;Need ($again.bytes -eq $row.bytes -and $again.sha -ceq $row.sha)}
  RecheckHeld $refMap $refDir
  Need ((SetDigest $held 'HUB-READONLY-RUNTIME-COMPILER-V1') -ceq $compilerDigest -and (SetDigest $sourceRows 'HUB-READONLY-RUNTIME-SOURCE-V1') -ceq $sourceDigest -and
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($candidate)).ToLowerInvariant() -ceq $candidateSHA -and
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($config)).ToLowerInvariant() -ceq $configSHA -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($deps)).ToLowerInvariant() -ceq $depsSHA)
  foreach($x in $held.Values){$x.stream.Dispose()};$held.Clear()
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_READONLY_COMPILE_OK sources=2 peBytes='+$candidate.Length+' peSHA='+$candidateSHA+' sourceSHA='+$sourceDigest+' compilerSHA='+$compilerDigest+' refs='+$refsSeen.Count+' runtimeMajor=10 configSHA='+$configSHA+' depsSHA='+$depsSHA+' pureControls=true candidateLoaded=false materialized=false runtime=false native=false stock=false release=false')
  exit 0
}catch{
  foreach($x in $held.Values){try{$x.stream.Dispose()}catch{}}
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_READONLY_COMPILE_REFUSED phase='+$phase);exit 1
}
