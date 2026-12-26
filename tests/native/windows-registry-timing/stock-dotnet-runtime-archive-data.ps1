# Dormant official .NET 10.0.16 x64 runtime archive data-only verification.
# No extraction to executable files, installer, runtime load, child, or launch.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerDotnetRuntimeArchiveApproved=$true
function Need([bool]$ok){if(-not $ok){throw 'dotnet-runtime-archive-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*240L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context'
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
try{
  Need ($ownerDotnetRuntimeArchiveApproved -and $env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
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
  Live;$zip.Dispose();$zip=$null;$archive.Dispose();$archive=$null;Live
  # Presence of PE certificate/strong-name structures is not signature verification.
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_ARCHIVE_DATA_OK sha512=exact bytes='+$size+' entries='+$rows.Count+' directories='+$dirs+' expandedBytes='+$total+' native='+$native+' managed='+$managed+' certificateTables='+$certificateTables+' strongFlags='+$strongFlags+' strongTables='+$strongTables+' refTotal='+$refTotal+' inventorySHA='+$manifestSHA+' authenticodeVerified=false strongNameVerified=false runtimeLoaded=false runtimeExecuted=false stock=false release=false')
}catch{
  foreach($x in @($zip,$archive,$body,$response,$cancel,$client)){if($null -ne $x){try{$x.Dispose()}catch{}}}
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_ARCHIVE_DATA_REFUSED phase='+$phase);exit 1
}
