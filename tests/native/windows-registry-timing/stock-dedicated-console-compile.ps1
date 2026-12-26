# Exact compile-only dedicated console: no launch or native activation.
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
  $compilerDigest=SetDigest $held 'HUB-DEDICATED-COMPILER-V1'
  $phase='source'
  $pins=@(
    @('tests/native/windows-registry-timing/HubStockInertOuterCustody.cs',12860,'69057b457bfd5a62499892979b5c53e1e9c5330f0730fc48fcdbe612ffce329f'),
    @('tests/native/windows-registry-timing/HubStockJobAbi.cs',12442,'573c271334dd332c49c620b80aff760b62532d75e130c57c2f5d17750da1fbaa'),
    @('tests/native/windows-registry-timing/HubStockJobCommand.cs',7782,'e1441c143b9399a9c9ad65fbf49143fb6f7b4bd749616da1e1b5d475f5ab12ac'),
    @('tests/native/windows-registry-timing/HubStockJobInertNativeCaller.cs',9953,'2424958af3d50641a66724d2aa28f68a7d73abc315b105467d2f03d2c4e11ab1'),
    @('tests/native/windows-registry-timing/HubStockJobNativeCore.cs',19632,'35bdaae8e471b14176df51b7ac46e262fff7669eda6edd3b2bdebba3846f1065'),
    @('tests/native/windows-registry-timing/HubStockJobPureControls.cs',7287,'d6d021be86272f182cb566327e2e15113c3e8ba5161a263b9ca1558989f4ce95'),
    @('tests/native/windows-registry-timing/HubStockSourceCustody.cs',18431,'c9dd14b5ef719e081b6291e26c2a6fd97967fcef30a3876a5e0784d390e845e1'),
    @('tests/native/windows-registry-timing/HubStockSourceCustodyIndexControls.cs',3362,'2a98745603d490b05168b01f2dcfb115ebda0d6da58756d68940886c64d03f0d'),
    @('tests/native/windows-registry-timing/HubStockDedicatedEnvelope.cs',6226,'e475cef037354e0594ff082806414627737db01e14e6dce7760ca48bf30b2b5b'),
    @('tests/native/windows-registry-timing/HubStockDedicatedConsole.cs',444,'1898e7e83f5ec92d5b93b8cbec643de16dd0d5fc3fbebfed2b7ff643fc51ddad')
  )
  Need ($pins.Count -eq 10)
  $utf=[Text.UTF8Encoding]::new($false,$true);$sourceRows=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  foreach($r in $pins){
    $p=[IO.Path]::Combine($env:GITHUB_WORKSPACE,$r[0].Replace('/',[string][char]92));$raw=ReadBounded $p 65536 $true
    Need ($raw.bytes -eq $r[1] -and $raw.sha -ceq $r[2])
    $sourceRows.Add($r[0],[pscustomobject]@{path=$p;bytes=$raw.bytes;sha=$raw.sha;text=$utf.GetString($raw.raw)})
  }
  $sourceDigest=SetDigest $sourceRows 'HUB-DEDICATED-CONSOLE-SOURCE-V1'
  $dir='tests/native/windows-registry-timing/'
  foreach($r in @(@('HubStockJobAbi.cs','OwnerApproved'),@('HubStockJobNativeCore.cs','NativeCoreOwnerApproved'),@('HubStockJobInertNativeCaller.cs','InertNativeOwnerApproved'),@('HubStockInertOuterCustody.cs','OuterPhysicalOwnerApproved'),@('HubStockDedicatedConsole.cs','DedicatedConsoleOwnerApproved'))){
    $text=$sourceRows[$dir+$r[0]].text
    Need ([Regex]::Matches($text,'(?m)^\s*static readonly bool '+$r[1]+'=false;$').Count -eq 1 -and [Regex]::Matches($text,'(?m)^\s*static readonly bool '+$r[1]+'=true;$').Count -eq 0)
  }
  Need ($sourceRows[$dir+'HubStockJobInertNativeCaller.cs'].text.Contains('throw new InvalidOperationException("Stock inert exact outer custody/concurrency unimplemented.");') -and
    $sourceRows[$dir+'HubStockDedicatedConsole.cs'].text.Contains('throw new InvalidOperationException("Dedicated controller runtime/source/outer custody admission unimplemented.");'))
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
  foreach($name in $names){
    # Only held BCL reference assemblies. Deliberately no SMA or compiler refs.
    $refs.Add([Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($refMap[$name],[Microsoft.CodeAnalysis.MetadataReferenceProperties]::Assembly,$null))
  }
  Need ($trees.Count -eq 10 -and $refs.Count -eq $refMap.Count)
  $phase='compiler-options'
  $opts=[Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::ConsoleApplication)
  $opts=$opts.WithPlatform([Microsoft.CodeAnalysis.Platform]::X64).WithDeterministic($true).WithConcurrentBuild($false).WithOptimizationLevel([Microsoft.CodeAnalysis.OptimizationLevel]::Release)
  $comp=[Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('HubStockDedicatedConsole',$trees,$refs,$opts)
  $phase='compiler-emit'
  $mem=[IO.MemoryStream]::new()
  try{
    $emit=$comp.Emit($mem)
    Need ($emit.Success -and $mem.Length -gt 0 -and $mem.Length -le 2097152)
    foreach($diag in $emit.Diagnostics){Need ($diag.Severity -ne [Microsoft.CodeAnalysis.DiagnosticSeverity]::Error -and $diag.Severity -ne [Microsoft.CodeAnalysis.DiagnosticSeverity]::Warning)}
    $output=$mem.ToArray();$sha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($output)).ToLowerInvariant()
    $phase='pe'
    $mem.Position=0;$pe=[System.Reflection.PortableExecutable.PEReader]::new($mem,[System.Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
    try{
      Need ($pe.HasMetadata -and $pe.PEHeaders.CoffHeader.Machine -eq [System.Reflection.PortableExecutable.Machine]::Amd64 -and
        $pe.PEHeaders.PEHeader.Magic -eq [System.Reflection.PortableExecutable.PEMagic]::PE32Plus -and
        $pe.PEHeaders.PEHeader.Subsystem -eq [System.Reflection.PortableExecutable.Subsystem]::WindowsCui -and
        ($pe.PEHeaders.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::ILOnly) -ne 0 -and
        ($pe.PEHeaders.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::NativeEntryPoint) -eq 0)
      $md=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe,[System.Reflection.Metadata.MetadataReaderOptions]::Default,$null)
      $token=$pe.PEHeaders.CorHeader.EntryPointTokenOrRelativeVirtualAddress;Need (($token -band 0xff000000) -eq 0x06000000 -and ($token -band 0x00ffffff) -gt 0)
      $mh=[System.Reflection.Metadata.Ecma335.MetadataTokens]::MethodDefinitionHandle($token -band 0x00ffffff)
      $method=$md.GetMethodDefinition($mh);$type=$md.GetTypeDefinition($method.GetDeclaringType())
      Need ($md.GetString($method.Name) -ceq 'Main' -and $md.GetString($type.Name) -ceq 'HubStockDedicatedConsole' -and -not $md.GetString($type.Namespace) -and
        ($method.Attributes -band [Reflection.MethodAttributes]::Static) -ne 0 -and ($method.Attributes -band [Reflection.MethodAttributes]::Public) -ne 0)
      $phase='pe-reference'
      $refsSeen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
      $allowed=@('System.Runtime','System.Runtime.Extensions','System.Runtime.InteropServices','System.Runtime.InteropServices.RuntimeInformation','System.Collections','System.Collections.Concurrent','System.Diagnostics.Process','System.Diagnostics.TraceSource','System.Diagnostics.Tools','System.Diagnostics.Debug','System.Security.Cryptography','System.Security.Cryptography.Algorithms','System.Security.Cryptography.Primitives','System.Text.RegularExpressions','System.Text.Encoding','System.Text.Encoding.Extensions','System.Threading','System.Threading.Tasks','System.Threading.Thread','System.Threading.ThreadPool','System.IO','System.IO.FileSystem','System.IO.FileSystem.Primitives','System.Memory','System.ObjectModel','System.Globalization','System.Runtime.Handles','Microsoft.Win32.Primitives','netstandard')
      $runtimeMajor=0
      foreach($rh in $md.AssemblyReferences){
        $ar=$md.GetAssemblyReference($rh);$name=$md.GetString($ar.Name)
        Need ($refsSeen.Count -lt 32 -and $name -cin $allowed -and $refsSeen.Add($name))
        if($name -ceq 'System.Runtime'){$runtimeMajor=$ar.Version.Major}
      }
      Need ($runtimeMajor -ge 8 -and $runtimeMajor -le 12 -and $refsSeen.Contains('System.Runtime'))
    }finally{$pe.Dispose()}
    $phase='readback'
    foreach($row in $sourceRows.Values){$again=ReadBounded $row.path 65536;Need ($again.bytes -eq $row.bytes -and $again.sha -ceq $row.sha)}
    RecheckHeld $refMap $refDir
    Need ((SetDigest $held 'HUB-DEDICATED-COMPILER-V1') -ceq $compilerDigest -and (SetDigest $sourceRows 'HUB-DEDICATED-CONSOLE-SOURCE-V1') -ceq $sourceDigest)
    # Output only source/metadata receipt, never output PE bytes or load its assembly.
    $receipt=('HUB_STOCK_DEDICATED_CONSOLE_COMPILE_OK sources=10 peBytes='+$output.Length+' peSHA='+$sha+' sourceSHA='+$sourceDigest+' compilerSHA='+$compilerDigest+' refCount='+$refsSeen.Count+' runtimeMajor='+$runtimeMajor+' entry=Main native=false child=false loaded=false stock=false release=false')
  }finally{$mem.Dispose()}
  foreach($x in $held.Values){$x.stream.Dispose()};$held.Clear()
  [Console]::WriteLine($receipt)
}catch{
  foreach($x in $held.Values){try{$x.stream.Dispose()}catch{}}
  [Console]::WriteLine('HUB_STOCK_DEDICATED_CONSOLE_COMPILE_REFUSED phase='+$phase);exit 1
}
