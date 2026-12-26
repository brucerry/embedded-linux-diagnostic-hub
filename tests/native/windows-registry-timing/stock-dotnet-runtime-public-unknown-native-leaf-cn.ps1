# Exact fixed public .NET 10.0.16 x64 archive data-only embedded leaf CN diagnostic.
# No extraction to disk, signature verdict, trust mutation, runtime load, child, or launch.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerDotnetPublicUnknownNativeLeafDataApproved=$true
function Need([bool]$ok){if(-not $ok){throw 'dotnet-runtime-archive-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*240L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context'
$selected=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$roles=@('shared/Microsoft.NETCore.App/10.0.16/Microsoft.DiaSymReader.Native.amd64.dll','shared/Microsoft.NETCore.App/10.0.16/mscordaccore.dll','shared/Microsoft.NETCore.App/10.0.16/mscordaccore_amd64_amd64_10.0.1626.57010.dll','shared/Microsoft.NETCore.App/10.0.16/mscordbi.dll','shared/Microsoft.NETCore.App/10.0.16/msquic.dll')
$filePins=@('ad3e85687b8d2d2eb09d1f097fdf7095372dbb044db5b64179f2d4b8024fed2b','2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398','2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398','276484373714cea887e57bd314811858d93defda68aa9a1ca8321894b331142e','5048afe18f0269735b89913785eee8bc4b33f43dc6341e5a639f30fdae18fcee')
$archive=$null;$client=$null;$response=$null;$body=$null;$cancel=$null;$zip=$null
function Digest([byte[]]$b){[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)).ToLowerInvariant()}
function ValidLeaf([string]$s){
  Need ($s -cmatch '\A[A-Za-z0-9._-]{1,180}\z' -and $s -cnotin @('.','..') -and -not $s.EndsWith('.') -and -not $s.EndsWith(' '))
  $stem=$s.Split('.')[0].TrimEnd()
  Need ($stem -notmatch '\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z')
}
function EntryRole([string]$path,[bool]$directory){
  Need ($path -and $path.Length -le 240 -and -not $path.StartsWith('/') -and -not $path.Contains('\') -and -not $path.Contains('//'))
  if($directory){Need ($path.EndsWith('/'));$path=$path.Substring(0,$path.Length-1)}
  else{Need (-not $path.EndsWith('/'))}
  foreach($part in $path.Split('/')){ValidLeaf $part}
  $dirs=@('host','host/fxr','host/fxr/10.0.16','shared','shared/Microsoft.NETCore.App','shared/Microsoft.NETCore.App/10.0.16')
  if($directory){Need ($path -cin $dirs);return 'dir'}
  if($path -cin @('dotnet.exe','LICENSE.txt','ThirdPartyNotices.txt','host/fxr/10.0.16/hostfxr.dll')){return 'root'}
  $prefix='shared/Microsoft.NETCore.App/10.0.16/'
  Need ($path.StartsWith($prefix,[StringComparison]::Ordinal))
  $leaf=$path.Substring($prefix.Length)
  Need (-not $leaf.Contains('/') -and ($leaf -ceq '.version' -or $leaf -cmatch '\A[A-Za-z0-9._-]{1,170}\.(dll|exe|json|txt|xml)\z'))
  return 'framework'
}
function ReadExact($stream,[long]$size,[long]$cap){
  Need ($size -ge 0 -and $size -le $cap -and $size -le [int]::MaxValue)
  $raw=[byte[]]::new([int]$size);$at=0
  while($at -lt $raw.Length){Live;$n=$stream.Read($raw,$at,[Math]::Min(65536,$raw.Length-$at));Need ($n -gt 0);$at+=$n}
  Need ($stream.ReadByte() -eq -1)
  return ,$raw
}
function PeAudit([byte[]]$raw){
  # Metadata-only parser; never load the candidate assembly or invoke its code.
  $m=[IO.MemoryStream]::new($raw,$false)
  try{
    $pe=[System.Reflection.PortableExecutable.PEReader]::new($m,[System.Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
    try{
      $headers=$pe.PEHeaders;Need ($null -ne $headers.PEHeader)
      $cert=$headers.PEHeader.CertificateTableDirectory
      $embedded=($cert.Size -gt 0)
      if($embedded){Need ($cert.RelativeVirtualAddress -gt 0 -and $cert.Size -gt 0 -and $cert.RelativeVirtualAddress -le $raw.Length-$cert.Size -and ($cert.RelativeVirtualAddress % 8) -eq 0)}
      else{Need ($cert.Size -eq 0 -and $cert.RelativeVirtualAddress -eq 0)}
      $managed=($pe.HasMetadata -and $null -ne $headers.CorHeader)
      $machine=$headers.CoffHeader.Machine
      $amd64=($machine -eq [System.Reflection.PortableExecutable.Machine]::Amd64)
      $ilAny=($managed -and $machine -eq [System.Reflection.PortableExecutable.Machine]::I386 -and
        ($headers.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::ILOnly) -ne 0 -and
        ($headers.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::Requires32Bit) -eq 0)
      Need ($amd64 -or $ilAny)
      $strongFlag=$false;$strongTable=$false;$refCount=0;$refSHA='';$runtimeMajor=0
      if($managed){
        $md=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe,[System.Reflection.Metadata.MetadataReaderOptions]::Default,$null)
        Need ($md.IsAssembly)
        $ad=$md.GetAssemblyDefinition()
        $strongFlag=($headers.CorHeader.Flags -band [System.Reflection.PortableExecutable.CorFlags]::StrongNameSigned) -ne 0
        $strongTable=($headers.CorHeader.StrongNameSignatureDirectory.Size -gt 0)
        # Structural flags only. Strong name is not publisher authentication.
        $names=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
        foreach($rh in $md.AssemblyReferences){Live;
          $ar=$md.GetAssemblyReference($rh);$name=$md.GetString($ar.Name);$version=$ar.Version.ToString()
          Need ($names.Count -lt 256 -and $name -cmatch '\A[A-Za-z0-9._-]{1,180}\z' -and $version -cmatch '\A[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+\z' -and -not $names.ContainsKey($name))
          $names.Add($name,$version)
          if($name -ceq 'System.Runtime'){$runtimeMajor=$ar.Version.Major}
        }
        $keys=[string[]]@($names.Keys);[Array]::Sort($keys,[StringComparer]::Ordinal)
        $sb=[Text.StringBuilder]::new();$null=$sb.Append('HUB-DOTNET-REFS-V1'+[char]0)
        foreach($name in $keys){$null=$sb.Append($name+[char]0+$names[$name]+[char]0)}
        $refCount=$keys.Length;$refSHA=Digest ([Text.Encoding]::ASCII.GetBytes($sb.ToString()))
      }
      return [pscustomobject]@{managed=$managed;amd64=$amd64;embeddedCertificate=$embedded;strongFlag=$strongFlag;strongTable=$strongTable;refCount=$refCount;refSHA=$refSHA;runtimeMajor=$runtimeMajor}
    }finally{$pe.Dispose()}
  }finally{$m.Dispose()}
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
try{
  Need ($ownerDotnetPublicUnknownNativeLeafDataApproved -and $env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and
    $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and
    $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8)
  $url='https://builds.dotnet.microsoft.com/dotnet/Runtime/10.0.16/dotnet-runtime-10.0.16-win-x64.zip'
  $expected='49d59abed15d08c1369a9b8b4441dc472ef95a915d38c0c1090d0b2d6b5fa9e430cf4e6a410629afeab54dac4b3b0d102ebcdc07ae3930f5954dcf8fe0c30858'
  $phase='transport'
  # Same reviewed direct fixed-public-URL route as Node provenance; no retry,
  # alternate route/redirect or credential use.
  $handler=[Net.Http.HttpClientHandler]::new()
  $handler.AllowAutoRedirect=$false;$handler.UseCookies=$false;$handler.UseDefaultCredentials=$false;$handler.Credentials=$null;$handler.UseProxy=$false
  $client=[Net.Http.HttpClient]::new($handler);$client.Timeout=[TimeSpan]::FromSeconds(180)
  $cancel=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(180))
  $response=$client.GetAsync($url,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()
  $phase='transport-headers'
  Need ([int]$response.StatusCode -eq 200 -and $response.RequestMessage.RequestUri.AbsoluteUri -ceq $url -and $null -eq $response.Headers.Location -and $response.Content.Headers.ContentEncoding.Count -eq 0)
  $size=$response.Content.Headers.ContentLength;Need ($null -ne $size -and $size -gt 0 -and $size -le 134217728)
  $phase='transport-body'
  $body=$response.Content.ReadAsStreamAsync($cancel.Token).GetAwaiter().GetResult()
  $archive=[IO.MemoryStream]::new([int]$size);$buf=[byte[]]::new(65536);$at=[long]0
  $hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA512)
  try{
    while($at -lt $size){Live;$n=$body.ReadAsync($buf,0,[int][Math]::Min($buf.Length,$size-$at),$cancel.Token).GetAwaiter().GetResult();Need ($n -gt 0);$archive.Write($buf,0,$n);$hash.AppendData($buf,0,$n);$at+=$n}
    Need ($body.ReadAsync($buf,0,1,$cancel.Token).GetAwaiter().GetResult() -eq 0 -and -not $cancel.IsCancellationRequested -and $archive.Length -eq $size)
    $actual=[Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
    $phase='archive-sha512';Need ($actual -ceq $expected)
  }finally{$hash.Dispose()}
  $body.Dispose();$body=$null;$response.Dispose();$response=$null;$cancel.Dispose();$cancel=$null;$client.Dispose();$client=$null
  $phase='zip-roster'
  $archive.Position=0;$zip=[IO.Compression.ZipArchive]::new($archive,[IO.Compression.ZipArchiveMode]::Read,$true,[Text.Encoding]::UTF8)
  Need ($zip.Entries.Count -gt 0 -and $zip.Entries.Count -le 512)
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  $rows=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $total=[long]0;$dirs=0;$native=0;$managed=0;$certificateTables=0;$strongFlags=0;$strongTables=0;$refTotal=0
  foreach($entry in $zip.Entries){Live;
    $phase='zip-entry'
    $name=$entry.FullName;$directory=$name.EndsWith('/')
    $role=EntryRole $name $directory
    $key=if($directory){$name.Substring(0,$name.Length-1)}else{$name}
    Need ($seen.Add($key))
    $attr=[BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$entry.ExternalAttributes),0)
    $unixType=($attr -shr 16) -band 0xf000;$dos=$attr -band 0xffff
    Need (($dos -band 0x408) -eq 0 -and ($unixType -eq 0 -or $unixType -eq $(if($directory){0x4000}else{0x8000})))
    if($directory){Need ($entry.Length -eq 0 -and $entry.CompressedLength -le 16);$dirs++;$rows.Add($name,[pscustomobject]@{bytes=0;sha='';kind='dir';refSHA='';refCount=0;runtimeMajor=0;cert=0;strongFlag=0;strongTable=0});continue}
    Need (($dos -band 0x10) -eq 0 -and $entry.Length -gt 0 -and $entry.Length -le 67108864 -and $entry.CompressedLength -gt 0 -and $entry.CompressedLength -le $size -and $total -le 536870912-$entry.Length)
    $phase='zip-entry-stream'
    $stream=$entry.Open()
    try{$raw=ReadExact $stream $entry.Length 67108864}finally{$stream.Dispose()}
    $total+=$entry.Length;$sha=Digest $raw
    $kind='data';$refSHA='';$refCount=0;$runtimeMajor=0;$cert=0;$strongFlag=0;$strongTable=0
    if($name.EndsWith('.dll',[StringComparison]::Ordinal)-or $name.EndsWith('.exe',[StringComparison]::Ordinal)){
      $phase='pe-metadata';$audit=PeAudit $raw
      if($audit.managed){$kind='managed';$managed++}else{$kind='native';$native++}
      $refSHA=$audit.refSHA;$refCount=$audit.refCount;$runtimeMajor=$audit.runtimeMajor
      $cert=[int]$audit.embeddedCertificate;$strongFlag=[int]$audit.strongFlag;$strongTable=[int]$audit.strongTable
      $certificateTables+=$cert;$strongFlags+=$strongFlag;$strongTables+=$strongTable;$refTotal+=$refCount
      if($name -cin @('dotnet.exe','host/fxr/10.0.16/hostfxr.dll','shared/Microsoft.NETCore.App/10.0.16/coreclr.dll','shared/Microsoft.NETCore.App/10.0.16/hostpolicy.dll','shared/Microsoft.NETCore.App/10.0.16/clrjit.dll')){Need (-not $audit.managed -and $audit.amd64)}
    }
    if($name -cin $roles){Need ($kind -ceq 'native' -and $selected.Count -lt 5);$selected.Add($name,[pscustomobject]@{raw=$raw;bytes=$entry.Length;sha=$sha})}
    $rows.Add($name,[pscustomobject]@{bytes=$entry.Length;sha=$sha;kind=$kind;refSHA=$refSHA;refCount=$refCount;runtimeMajor=$runtimeMajor;cert=$cert;strongFlag=$strongFlag;strongTable=$strongTable})
  }
  $phase='zip-required'
  foreach($name in @('dotnet.exe','LICENSE.txt','ThirdPartyNotices.txt','host/fxr/10.0.16/hostfxr.dll','shared/Microsoft.NETCore.App/10.0.16/coreclr.dll','shared/Microsoft.NETCore.App/10.0.16/hostpolicy.dll','shared/Microsoft.NETCore.App/10.0.16/clrjit.dll','shared/Microsoft.NETCore.App/10.0.16/System.Private.CoreLib.dll','shared/Microsoft.NETCore.App/10.0.16/System.Runtime.dll','shared/Microsoft.NETCore.App/10.0.16/Microsoft.NETCore.App.deps.json','shared/Microsoft.NETCore.App/10.0.16/Microsoft.NETCore.App.runtimeconfig.json')){
    Need ($rows.ContainsKey($name) -and $rows[$name].bytes -gt 0)
  }
  Need ($native -ge 5 -and $managed -gt 0 -and $rows.Count -eq $zip.Entries.Count)
  $phase='inventory-fingerprint'
  $keys=[string[]]@($rows.Keys);[Array]::Sort($keys,[StringComparer]::Ordinal)
  $sb=[Text.StringBuilder]::new();$null=$sb.Append('HUB-DOTNET-RUNTIME-ZIP-V1'+[char]0)
  foreach($name in $keys){Live;$x=$rows[$name];$null=$sb.Append($name+[char]0+$x.bytes.ToString([Globalization.CultureInfo]::InvariantCulture)+[char]0+$x.sha+[char]0+$x.kind+[char]0+$x.refSHA+[char]0+$x.refCount+[char]0+$x.runtimeMajor+[char]0+$x.cert+[char]0+$x.strongFlag+[char]0+$x.strongTable+[char]0)}
  $manifestSHA=Digest ([Text.Encoding]::ASCII.GetBytes($sb.ToString()))
  $phase='selected-archive-roles'
  Need ($selected.Count -eq 5)
  foreach($name in $roles){Need ($selected.ContainsKey($name) -and $rows.ContainsKey($name) -and $selected[$name].bytes -eq $rows[$name].bytes -and $selected[$name].sha -ceq $rows[$name].sha -and (Digest $selected[$name].raw) -ceq $rows[$name].sha)}
  $phase='public-leaf-compiler-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $p=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','HubDotnetPublicUnknownNativeLeafCN.cs')
  HoldOne 'src/HubDotnetPublicUnknownNativeLeafCN.cs' $p
  $v=ReadBounded $p 65536 $true;Need ($v.bytes -eq 6534 -and $v.sha -ceq 'b582a3fc3bfb4ea16a81ee682558804970daac0e0f202d73cbdd4cc458c1f909')
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool PublicUnknownNativeLeafDataObservationApproved=true;$').Count -eq 1)
  $sourcePath=[string[]]@($p)
  $phase='signature-compiler-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-DOTNET-PUBLIC-UNKNOWN-NATIVE-LEAF-COMPILER-V1'
  $PSModuleAutoLoadingPreference='None'
  $utilityPath=[IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll')
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){
    $mod=@(Microsoft.PowerShell.Core\Import-Module -Name $utilityPath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
    Need ($mod.Count -eq 1 -and $mod[0].Path -ceq $utilityPath)
    $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  }
  Need ($cmd.Count -eq 1 -and $cmd[0].ModuleName -cin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Commands.Utility') -and
    $cmd[0].ImplementingType.FullName -ceq 'Microsoft.PowerShell.Commands.AddTypeCommand' -and $cmd[0].ImplementingType.Assembly.Location -ceq $utilityPath)
  $provider=LoadedName 'Microsoft.PowerShell.Commands.Utility' $utilityPath
  Need ([object]::ReferenceEquals($provider,$cmd[0].ImplementingType.Assembly))
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  foreach($a in $before){Need ($null -eq $a.GetType('HubDotnetPublicUnknownNativeLeafCN',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='public-leaf-compiler'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -eq 1)
  $leafType=$types[0];Need ($leafType -is [Type] -and $leafType.FullName -ceq 'HubDotnetPublicUnknownNativeLeafCN' -and $leafType.IsPublic -and $leafType.IsSealed -and
    -not $leafType.Assembly.IsDynamic -and -not $leafType.Assembly.Location -and
    [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($leafType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$leafType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $cn=[string[]]::new(5)
  for($i=0;$i -lt 5;$i++){
    $phase='public-leaf-role-'+$i.ToString([Globalization.CultureInfo]::InvariantCulture)+'-pre';Live
    $r=$selected[$roles[$i]];Need ($r.sha -ceq $filePins[$i] -and (Digest $r.raw) -ceq $r.sha)
    $phase='public-leaf-role-'+$i.ToString([Globalization.CultureInfo]::InvariantCulture)+'-parser'
    try{$cn[$i]=$leafType::Observe($r.raw,$i)}catch{
      $sub=$leafType::LastPhase
      if($sub -cin @('cn-load','cn-raw','cn-subject','cn-set','cn-attribute','cn-tag','cn-value','cn-other-attribute','cn-attribute-tail','cn-final','cms-content','cms-wrapper','cms-signed','cms-version','cms-digests','cms-encapsulated','cms-cert-set','cms-cert-record','cms-cert-digest','cms-exact-duplicate','cms-other-known-leaf','cms-crls','cms-signerinfos','entry','pe-open','pe-header','pe-directory','win-cert-count','win-cert-header','win-cert-align','win-cert-asn','win-cert-asn-tail','win-cert-padding-inner','win-cert-padding-outer','win-cert-exact-duplicate','win-cert-final-offset','win-cert-no-exact-leaf','complete','file-sha','cn-bounded','cn-utf8','org-grammar','cn-count','org-exact')){$phase+='-'+$sub}
      throw 'public-leaf-parser-refused'
    }
    $phase='public-leaf-role-'+$i.ToString([Globalization.CultureInfo]::InvariantCulture)+'-post'
    Need ($cn[$i] -cmatch '\A(?:[a-f0-9]{2}){1,512}\z' -and (Digest $r.raw) -ceq $r.sha)
    $exact=[Convert]::FromHexString($cn[$i]);$utf8=[Text.UTF8Encoding]::new($false,$true);$decoded=$utf8.GetString($exact)
    Need ($decoded.Length -gt 0 -and $decoded.Length -le 128 -and -not [string]::IsNullOrWhiteSpace($decoded) -and
      [Convert]::ToHexString($utf8.GetBytes($decoded)).ToLowerInvariant() -ceq $cn[$i])
    foreach($char in $decoded.ToCharArray()){Need (-not [char]::IsControl($char))}
  }
  $phase='public-leaf-parity'
  Need ($cn[0] -ceq '4d6963726f736f667420436f72706f726174696f6e' -and $cn[4] -ceq $cn[0] -and $cn[1] -ceq $cn[2] -and $cn[1] -ceq $cn[3])
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-DOTNET-PUBLIC-UNKNOWN-NATIVE-LEAF-COMPILER-V1') -ceq $compilerDigest)
  $phase='archive-readback'
  Live;$archive.Position=0;Need ($archive.Length -eq $size -and [Convert]::ToHexString([Security.Cryptography.SHA512]::HashData($archive)).ToLowerInvariant() -ceq $expected);Live
  $phase='normal-close'
  foreach($x in $held.Values){$x.stream.Dispose()};$held.Clear()
  $zip.Dispose();$zip=$null;$archive.Dispose();$archive=$null;Live
  # Only lowercase hex of exact strict UTF-8 CN; no raw CN, control/escaping characters, or arbitrary fields.
  [Console]::WriteLine('::notice title=HUB_DOTNET_PUBLIC_UNKNOWN_NATIVE_LEAF_CN::leafA=d33927e4dda9b91def9f8ed282549a49217ed8cacf54577a690963cbc5eff3ed;cnUtf8HexA='+$cn[0]+';leafB=f97ba62467304494f95e34cf178a7b04a5b444e487c747d86e882c2f83526f16;cnUtf8HexB='+$cn[1]+';leafC=c30b441672c82883d92eddac6d24cb57e9960bda4486c7fb5865e74157f35850;cnUtf8HexC='+$cn[4]+';roles=5')
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_PUBLIC_UNKNOWN_NATIVE_LEAF_CN_OBSERVED publicArchive=exact filePins=5 leafPins=3 compilerSHA='+$compilerDigest+' trustVerdict=false independentSignerPin=false runtimeLoaded=false runtimeExecuted=false stock=false release=false')
}catch{
  foreach($x in $held.Values){try{$x.stream.Dispose()}catch{}}
  foreach($x in @($zip,$archive,$body,$response,$cancel,$client)){if($null -ne $x){try{$x.Dispose()}catch{}}}
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_PUBLIC_UNKNOWN_NATIVE_LEAF_CN_REFUSED phase='+$phase);exit 1
}
