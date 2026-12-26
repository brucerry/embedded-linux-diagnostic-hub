# Full authenticated official .NET 10.0.16 runtime archive materialization and held signature coverage.
# Exact one cache-only WinTrust VERIFY/CLOSE per PE; no installer, runtime load, child or launch.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerDotnetFullRuntimeSignatureApproved=$true
function Need([bool]$ok){if(-not $ok){throw 'dotnet-runtime-archive-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*240L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context'
$holder=$null;$selected=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$roles=@('dotnet.exe','host/fxr/10.0.16/hostfxr.dll','shared/Microsoft.NETCore.App/10.0.16/coreclr.dll','shared/Microsoft.NETCore.App/10.0.16/hostpolicy.dll','shared/Microsoft.NETCore.App/10.0.16/clrjit.dll')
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
function DataTextAudit([byte[]]$raw,$diag){
  # Microsoft PE format requires DOS MZ at the front and PE-NUL-NUL signature.
  # Non-PE leaves in this fixed archive must additionally be strict UTF-8 text,
  # not COFF or any other structurally recognized PEReader object.
  $diag.check='length';Need ($raw.Length -gt 0 -and $raw.Length -le 67108864)
  $diag.bom='none'
  if($raw.Length -ge 4 -and $raw[0] -eq 255 -and $raw[1] -eq 254 -and $raw[2] -eq 0 -and $raw[3] -eq 0){$diag.bom='utf32le'}
  elseif($raw.Length -ge 4 -and $raw[0] -eq 0 -and $raw[1] -eq 0 -and $raw[2] -eq 254 -and $raw[3] -eq 255){$diag.bom='utf32be'}
  elseif($raw.Length -ge 3 -and $raw[0] -eq 239 -and $raw[1] -eq 187 -and $raw[2] -eq 191){$diag.bom='utf8'}
  elseif($raw.Length -ge 2 -and $raw[0] -eq 255 -and $raw[1] -eq 254){$diag.bom='utf16le'}
  elseif($raw.Length -ge 2 -and $raw[0] -eq 254 -and $raw[1] -eq 255){$diag.bom='utf16be'}
  $at=0;if($raw.Length -ge 3 -and $raw[0] -eq 239 -and $raw[1] -eq 187 -and $raw[2] -eq 191){$at=3}
  $diag.check='post-bom-length';Need ($raw.Length -gt $at)
  $diag.check='mz-guard';if($raw.Length-$at -ge 2){Need (-not (($raw[$at] -eq 77 -and $raw[$at+1] -eq 90) -or ($raw[$at] -eq 90 -and $raw[$at+1] -eq 77)))}
  $diag.check='strict-utf8';$text=[Text.UTF8Encoding]::new($false,$true).GetString($raw)
  $diag.check='controls';$bad=[Regex]::Match($text,'[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]')
  if($bad.Success){$ch=[int][char]$bad.Value[0];$diag.check=if($ch -eq 0){'control-nul'}elseif($ch -eq 12){'control-formfeed'}elseif($ch -lt 32){'control-c0'}else{'control-del-c1'}}
  Need (-not [Regex]::IsMatch($text,'[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]'))
  $diag.check='pe-memory';$m=[IO.MemoryStream]::new($raw,$false);$pe=$null;$headers=$null;$invalid=$false
  try{
    try{
      $diag.check='pe-constructor';$pe=[System.Reflection.PortableExecutable.PEReader]::new($m,[System.Reflection.PortableExecutable.PEStreamOptions]::LeaveOpen)
      # PowerShell property access suppresses getter exceptions as null. Direct typed getter method preserves the actual exception.
      $diag.check='pe-type';Need ($pe -is [System.Reflection.PortableExecutable.PEReader] -and $pe.GetType() -eq [System.Reflection.PortableExecutable.PEReader])
      $diag.check='pe-headers';$headers=$pe.get_PEHeaders()
    }catch{
      $e=$_.Exception
      $diag.wrapper=if($e -is [System.Management.Automation.MethodInvocationException]){'method'}elseif($e -is [System.Management.Automation.GetValueInvocationException]){'getter'}elseif($e -is [BadImageFormatException]){'direct-badimage'}else{'other'}
      if($e -is [System.Management.Automation.MethodInvocationException] -or $e -is [System.Management.Automation.GetValueInvocationException]){$e=$e.InnerException}
      $diag.inner=if($null -eq $e){'null'}elseif($e.GetType() -eq [BadImageFormatException]){'badimage'}elseif($e -is [IO.IOException]){'io'}elseif($e -is [ArgumentException]){'argument'}elseif($e -is [System.Management.Automation.RuntimeException]){'runtime-wrapper'}else{'other'}
      Need ($null -ne $e -and $e.GetType() -eq [BadImageFormatException]);$invalid=$true
    }
    if(-not $invalid){
      $diag.check='pe-header-class'
      if($null -eq $headers){$diag.header='null'}
      elseif($headers -isnot [System.Reflection.PortableExecutable.PEHeaders]){$diag.header='other-type'}
      else{
        $coffOnly=$headers.IsCoffOnly;$peHeader=$headers.PEHeader;$coffHeader=$headers.CoffHeader;$corHeader=$headers.CorHeader
        if($coffOnly -isnot [bool] -or $null -eq $coffHeader){$diag.header='inconsistent'}
        elseif(-not $coffOnly -and $null -ne $peHeader){$diag.header='pe-image'}
        elseif($coffOnly -and $null -eq $peHeader){
          if($null -ne $corHeader -or $headers.MetadataSize -ne 0 -or $pe.HasMetadata){$diag.header='coff-metadata'}
          elseif($headers.CoffHeaderStartOffset -ne 0 -or $coffHeader.SizeOfOptionalHeader -ne 0){$diag.header='coff-inconsistent'}
          else{$diag.header='coff-only'}
        }else{$diag.header='inconsistent'}
      }
    }
    $diag.check='pe-recognized';Need ($invalid);$diag.check='pe-close'
  }finally{if($null -ne $pe){$pe.Dispose()};$m.Dispose()}
  $diag.check='complete'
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
function CheckPrivateDir([string]$path){
  PlainPath $path $true
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$sys=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $acl=Get-Acl -LiteralPath $path;$rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  Need ($owner -ne $sys -and $acl.AreAccessRulesProtected -and $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value -and $rules.Count -eq 2)
  foreach($principal in @($owner,$sys)){
    $row=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal.Value})
    Need ($row.Count -eq 1 -and -not $row[0].IsInherited -and $row[0].AccessControlType -eq 'Allow' -and
      $row[0].FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl -and
      $row[0].InheritanceFlags -eq ([Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit) -and $row[0].PropagationFlags -eq 'None')
  }
}
function PrivateDir([string]$p){
  PlainPath ([IO.Path]::GetDirectoryName($p)) $true
  Need (-not [IO.Directory]::Exists($p) -and -not [IO.File]::Exists($p))
  $null=New-Item -ItemType Directory -Path $p
  PlainPath $p $true
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  Need ($owner -ne $system)
  $acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetOwner($owner);$acl.SetAccessRuleProtection($true,$false)
  foreach($principal in @($owner,$system)){$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))}
  Set-Acl -LiteralPath $p -AclObject $acl
  CheckPrivateDir $p
}
function MaterializeCheck($diag,[string]$check){if($null -ne $diag){$diag.check=$check}}
function CheckPrivateFile([string]$p,$diag=$null){
  MaterializeCheck $diag 'acl-plain-path';PlainPath $p $false
  MaterializeCheck $diag 'acl-token';$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$sys=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  MaterializeCheck $diag 'acl-read';$acl=Get-Acl -LiteralPath $p
  MaterializeCheck $diag 'acl-rules';$rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  MaterializeCheck $diag 'acl-token-owner';Need ($owner -ne $sys)
  MaterializeCheck $diag 'acl-file-owner';Need ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value)
  MaterializeCheck $diag 'acl-rule-count';Need ($rules.Count -eq 2)
  foreach($principal in @($owner,$sys)){
    MaterializeCheck $diag 'acl-rule-match';$row=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal.Value})
    Need ($row.Count -eq 1)
    MaterializeCheck $diag 'acl-rule-inherited';Need ($row[0].IsInherited)
    MaterializeCheck $diag 'acl-rule-allow';Need ($row[0].AccessControlType -eq 'Allow')
    MaterializeCheck $diag 'acl-rule-rights';Need ($row[0].FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl)
    MaterializeCheck $diag 'acl-rule-inheritance';Need ($row[0].InheritanceFlags -eq 'None')
    MaterializeCheck $diag 'acl-rule-propagation';Need ($row[0].PropagationFlags -eq 'None')
  }
}
$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$budget=[pscustomobject]@{total=[long]0}
$materializeDiag=[pscustomobject]@{role=-1;check='entry'}
$dataDiag=[pscustomobject]@{kind='none';bom='none';check='entry';wrapper='none';inner='none';header='none'}
try{
  Need ($ownerDotnetFullRuntimeSignatureApproved -and $env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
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
    }else{
      $phase='non-pe-text'
      $dataDiag.kind=if($name -ceq 'LICENSE.txt'){'license-txt'}elseif($name -ceq 'ThirdPartyNotices.txt'){'thirdparty-txt'}elseif($name.EndsWith('/.version',[StringComparison]::Ordinal)){'version'}elseif($name.EndsWith('.json',[StringComparison]::Ordinal)){'json'}elseif($name.EndsWith('.txt',[StringComparison]::Ordinal)){'txt'}elseif($name.EndsWith('.xml',[StringComparison]::Ordinal)){'xml'}else{'other'}
      $dataDiag.bom='none';$dataDiag.check='entry';$dataDiag.wrapper='none';$dataDiag.inner='none';$dataDiag.header='none'
      DataTextAudit $raw $dataDiag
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
  $phase='private-root'
  Need ($env:GITHUB_RUN_ID -cmatch '\A[1-9][0-9]*\z')
  PlainPath $env:RUNNER_TEMP $true
  $root=[IO.Path]::Combine($env:RUNNER_TEMP,('HubStockDotnetFullRuntimeSignature-'+$env:GITHUB_RUN_ID+'-1'))
  $dirs=@('','runtime','runtime/host','runtime/host/fxr','runtime/host/fxr/10.0.16','runtime/shared','runtime/shared/Microsoft.NETCore.App','runtime/shared/Microsoft.NETCore.App/10.0.16')
  foreach($relative in $dirs){Live;$p=if($relative){[IO.Path]::Combine($root,$relative.Replace('/',[string][char]92))}else{$root};PrivateDir $p}
  $phase='full-materialize'
  $list=[Collections.Generic.List[string]]::new()
  foreach($name in $keys){if($rows[$name].kind -cne 'dir'){$list.Add('runtime\'+$name.Replace('/',[string][char]92))}}
  $relativePaths=$list.ToArray();[Array]::Sort($relativePaths,[StringComparer]::Ordinal)
  $fileCount=$relativePaths.Length;Need ($fileCount -ge 5 -and $fileCount -le 512)
  $sizes=[long[]]::new($fileCount);$digests=[string[]]::new($fileCount);$paths=[string[]]::new($fileCount);$kinds=[string[]]::new($fileCount)
  $materializedTotal=[long]0
  for($i=0;$i -lt $fileCount;$i++){
    $materializeDiag.role=$i;$materializeDiag.check='entry'
    Live;$relative=$relativePaths[$i];$name=$relative.Substring(8).Replace('\','/');$row=$rows[$name];$entry=$zip.GetEntry($name)
    Need ($null -ne $entry -and $entry.FullName -ceq $name -and $entry.Length -eq $row.bytes -and $row.kind -cne 'dir' -and $materializedTotal -le 536870912-$row.bytes)
    $stream=$entry.Open();try{$raw=ReadExact $stream $entry.Length 67108864}finally{$stream.Dispose()}
    $r=[pscustomobject]@{raw=$raw;bytes=$row.bytes;sha=$row.sha};$p=[IO.Path]::Combine($root,$relative)
    $materializeDiag.check='raw-match';Need ($r.bytes -gt 0 -and $r.bytes -le 67108864 -and $r.raw.Length -eq $r.bytes -and (Digest $r.raw) -ceq $r.sha)
    # A fresh file's default owner is the token default owner, not necessarily
    # the token user. Request WRITE_OWNER only on this create-new handle, with
    # the original inherited DACL, and set the explicit current-user owner.
    $materializeDiag.check='create-new'
    $rights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ReadPermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership -bor [Security.AccessControl.FileSystemRights]::Synchronize
    $f=[IO.FileSystemAclExtensions]::Create([IO.FileInfo]::new($p),[IO.FileMode]::CreateNew,$rights,[IO.FileShare]::None,65536,[IO.FileOptions]::None,$null)
    $written=$false
    try{
      $materializeDiag.check='owner-acl-read'
      $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
      $system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18');Need ($owner -ne $system)
      $acl=[IO.FileSystemAclExtensions]::GetAccessControl($f)
      $unchangedSections=[Security.AccessControl.AccessControlSections]::Access -bor [Security.AccessControl.AccessControlSections]::Group
      $beforeAcl=$acl.GetSecurityDescriptorSddlForm($unchangedSections)
      $materializeDiag.check='owner-set'
      $acl.SetOwner($owner);[IO.FileSystemAclExtensions]::SetAccessControl($f,$acl)
      $materializeDiag.check='owner-recheck'
      $afterAcl=[IO.FileSystemAclExtensions]::GetAccessControl($f)
      Need ($afterAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value -and $afterAcl.GetSecurityDescriptorSddlForm($unchangedSections) -ceq $beforeAcl)
      $materializeDiag.check='write';$f.Write($r.raw,0,$r.raw.Length)
      $materializeDiag.check='flush';$f.Flush($true)
      $materializeDiag.check='length';Need ($f.Length -eq $r.bytes);$written=$true
    }finally{if($written){$materializeDiag.check='close'};$f.Dispose()}
    CheckPrivateFile $p $materializeDiag
    $materializeDiag.check='readback';$v=ReadBounded $p 67108864
    $materializeDiag.check='readback-match';Need ($v.bytes -eq $r.bytes -and $v.sha -ceq $r.sha)
    $materializeDiag.check='record';$sizes[$i]=$r.bytes;$digests[$i]=$r.sha;$paths[$i]=$p;$kinds[$i]=$row.kind;$materializedTotal+=$r.bytes
  }
  Need ($materializedTotal -eq $total)
  $phase='full-signature-compiler-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $sourcePins=@(@('HubDotnetFullRuntimeSignatureAudit.cs',15201,'babfaf37a5d83ac128546ae2518762656c61cf95f52cd1ede2fcb9296d04e590'),@('HubDotnetFullRuntimeSignatureCustody.cs',16050,'7d815ab2839ca86c1f3616ac5d24ea103d491857a46705dcf15a32b89bf7114c'))
  $sourcePath=[string[]]::new(2)
  for($i=0;$i -lt 2;$i++){
    $r=$sourcePins[$i];$p=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing',$r[0])
    HoldOne ('src/'+$r[0]) $p
    $v=ReadBounded $p 65536 $true;Need ($v.bytes -eq $r[1] -and $v.sha -ceq $r[2])
    $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
    $ownerName=if($i -eq 0){'FullRuntimeSignatureObservationApproved'}else{'FullRuntimeSignatureCustodyApproved'}
    Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool '+$ownerName+'=true;$').Count -eq 1)
    $sourcePath[$i]=$p
  }
  $phase='signature-compiler-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-DOTNET-FULL-SIGNATURE-COMPILER-V1'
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
  foreach($a in $before){Need ($null -eq $a.GetType('HubDotnetFullRuntimeSignatureCustody',$false,$false) -and $null -eq $a.GetType('HubDotnetFullRuntimeSignatureAudit',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='full-signature-compiler'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 2 -and $types.Count -le 16)
  $custType=$null;$sigType=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubDotnetFullRuntimeSignatureCustody'){Need ($null -eq $custType);$custType=$t};if($t.FullName -ceq 'HubDotnetFullRuntimeSignatureAudit'){Need ($null -eq $sigType);$sigType=$t}}
  Need ($null -ne $custType -and $null -ne $sigType -and $custType.IsPublic -and $custType.IsSealed -and $sigType.IsPublic -and
    [object]::ReferenceEquals($custType.Assembly,$sigType.Assembly) -and -not $custType.Assembly.IsDynamic -and -not $custType.Assembly.Location -and
    [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($custType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$custType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$custType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='full-signature-custody'
  $holder=[Activator]::CreateInstance($custType)
  try{$out=@($holder.Observe($root,$relativePaths,$sizes,$digests,$kinds,$until));Need ($holder.Observed -and $out.Count -eq ($native+$managed))}catch{
    $sub=$holder.LastPhase
    if($sub -cin @('entry','roster','volume','hold-dirs','hold-files','pre-signature-stable','post-signature-stable','complete') -or
      ($sub -cmatch '\Asignature-r([0-9]|[1-9][0-9]|[1-4][0-9][0-9]|50[0-9]|51[01])\z')){$phase+='-'+$sub}
    throw 'full-signature-custody-refused'
  }
  $phase='full-signature-verdict-rows'
  $categories=@('known-pinned','unknown-leaf','known-pin-refused','unsigned','revocation-unverified','root-untrusted','digest-invalid','other-refused','selected-signer-ambiguous')
  $counts=[Collections.Generic.Dictionary[string,int]]::new([StringComparer]::Ordinal)
  foreach($kind in @('native','managed')){foreach($cat in $categories){$counts.Add($kind+'/'+$cat,0)}}
  $leafA='35e68cd82f647085ef7da13ce37929fa2d298fae6cb1d41c66a00709d00c8eae';$leafB='b89f8f6bf4f50250528995fd16e228f1b24ee0017d8f87b0c756c1b85b82f58c'
  $extraRoles=@('shared/Microsoft.NETCore.App/10.0.16/Microsoft.DiaSymReader.Native.amd64.dll','shared/Microsoft.NETCore.App/10.0.16/mscordaccore.dll','shared/Microsoft.NETCore.App/10.0.16/mscordaccore_amd64_amd64_10.0.1626.57010.dll','shared/Microsoft.NETCore.App/10.0.16/mscordbi.dll','shared/Microsoft.NETCore.App/10.0.16/msquic.dll')
  $extraFiles=@('ad3e85687b8d2d2eb09d1f097fdf7095372dbb044db5b64179f2d4b8024fed2b','2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398','2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398','276484373714cea887e57bd314811858d93defda68aa9a1ca8321894b331142e','5048afe18f0269735b89913785eee8bc4b33f43dc6341e5a639f30fdae18fcee')
  $extraLeaves=@('d33927e4dda9b91def9f8ed282549a49217ed8cacf54577a690963cbc5eff3ed','f97ba62467304494f95e34cf178a7b04a5b444e487c747d86e882c2f83526f16','f97ba62467304494f95e34cf178a7b04a5b444e487c747d86e882c2f83526f16','f97ba62467304494f95e34cf178a7b04a5b444e487c747d86e882c2f83526f16','c30b441672c82883d92eddac6d24cb57e9960bda4486c7fb5865e74157f35850')
  $iOut=0;$selectedCount=0;$selectedAccepted=0;$extraCount=0;$extraAccepted=0
  for($i=0;$i -lt $fileCount;$i++){
    if($kinds[$i] -ceq 'data'){continue}
    Need ($kinds[$i] -cin @('native','managed') -and $iOut -lt $out.Count);$ob=$out[$iOut];$iOut++
    Need ($null -ne $ob -and -not $ob.IndependentSignerPin -and -not $ob.RuntimeQualified)
    $roleName=$relativePaths[$i].Substring(8).Replace('\','/')
    $selectedRole=$roleName -cin $roles;if($selectedRole){Need ($kinds[$i] -ceq 'native');$selectedCount++}
    $extraRole=-1;for($j=0;$j -lt 5;$j++){if($roleName -ceq $extraRoles[$j]){Need ($extraRole -eq -1);$extraRole=$j}}
    if($extraRole -ge 0){Need (-not $selectedRole -and $kinds[$i] -ceq 'native' -and $digests[$i] -ceq $extraFiles[$extraRole]);$extraCount++}
    $expectedLeaf=if($extraRole -ge 0){$extraLeaves[$extraRole]}elseif($selectedRole){if($roleName -ceq $roles[3]){$leafB}else{$leafA}}else{''}
    $windowsChain=$extraRole -ge 1 -and $extraRole -le 3
    $expectedPrefix=if($extraRole -lt 0){'cn1-cm0-cw0-nd1-org1-om1-eku1-cs1-wc0'}elseif($windowsChain){'cn1-cm0-cw0-nd0-org1-om1-eku1-cs1-wc0-dac1'}else{'cn1-cm1-cw0-nd0-org1-om1-eku1-cs1-wc0-dac0'}
    $expectedIssuer=if($windowsChain){'fe229efc927f6d77b738896752a21803a59736baa17bf5be9a50c72e219cbcd2'}else{'3dadfaf812dd1bbaef45834ccbd188f3cd97139e2ed1aca69c2dd63082142f8f'}
    $expectedRoot=if($windowsChain){'df545bf919a2439c36983b54cdfc903dfa4f37d3996d8d84b4c31eec6f3c163e'}else{'847df6a78497943f27fc72eb93f9a637320a02b561d0a91b09e87a7807ed7c61'}
    if($ob.Category -cin @('selected-microsoft-publisher','selected-other-publisher')){
      Need ($ob.SelectedSignatureWindowsTrusted -and $ob.SignerSHA256 -cmatch '\A[a-f0-9]{64}\z' -and $ob.MicrosoftPublisher -eq ($ob.Category -ceq 'selected-microsoft-publisher'))
      $known=($ob.SignerSHA256 -cin @($leafA,$leafB)) -or ($extraRole -ge 0 -and $ob.SignerSHA256 -ceq $expectedLeaf)
      if($ob.MicrosoftPublisher){
        Need ($known -and (-not $expectedLeaf -or $ob.SignerSHA256 -ceq $expectedLeaf) -and $ob.PublisherFacts -ceq ($expectedPrefix+'-n3-self1-role1-chain1-leaf'+$ob.SignerSHA256+'-issuer'+$expectedIssuer+'-term'+$expectedRoot))
        $cat='known-pinned';if($selectedRole){$selectedAccepted++};if($extraRole -ge 0){$extraAccepted++}
      }elseif($known){
        Need ($ob.PublisherFacts -cmatch '\Acn([0-9]|[12][0-9]|3[0-2])-cm([0-9]|[12][0-9]|3[0-2])-cw([0-9]|[12][0-9]|3[0-2])-nd([0-9]|[12][0-9]|3[0-2])-org([0-9]|[12][0-9]|3[0-2])-om([0-9]|[12][0-9]|3[0-2])-eku[01]-cs[01]-wc[01](?:-dac([0-9]|[12][0-9]|3[0-2]))?-n[1-8]-self[01]-role[01]-chain[01]-leaf[a-f0-9]{64}-issuer[a-f0-9]{64}-term[a-f0-9]{64}\z' -and $ob.PublisherFacts.Contains('-leaf'+$ob.SignerSHA256+'-issuer'))
        $cat='known-pin-refused'
      }else{Need (-not $ob.PublisherFacts);$cat='unknown-leaf'}
    }elseif($ob.Category -ceq 'selected-signer-ambiguous'){Need ($ob.SelectedSignatureWindowsTrusted -and -not $ob.MicrosoftPublisher -and -not $ob.SignerSHA256 -and -not $ob.PublisherFacts);$cat=$ob.Category}
    else{
      Need ($ob.Category -cin @('unsigned','revocation-unverified','root-untrusted','digest-invalid','other-refused') -and -not $ob.SelectedSignatureWindowsTrusted -and -not $ob.MicrosoftPublisher -and -not $ob.SignerSHA256 -and -not $ob.PublisherFacts);$cat=$ob.Category
    }
    $counts[$kinds[$i]+'/'+$cat]++
  }
  Need ($iOut -eq $out.Count -and $selectedCount -eq 5 -and $extraCount -eq 5 -and $native -eq 16 -and $managed -eq 172)
  $nativeTotal=0;$managedTotal=0
  foreach($cat in $categories){$nativeTotal+=$counts['native/'+$cat];$managedTotal+=$counts['managed/'+$cat]}
  Need ($nativeTotal -eq $native -and $managedTotal -eq $managed)
  $phase='final-custody'
  foreach($relative in $dirs){$p=if($relative){[IO.Path]::Combine($root,$relative.Replace('/',[string][char]92))}else{$root};CheckPrivateDir $p}
  for($i=0;$i -lt $fileCount;$i++){Live;CheckPrivateFile $paths[$i];$v=ReadBounded $paths[$i] 67108864;Need ($v.bytes -eq $sizes[$i] -and $v.sha -ceq $digests[$i])}
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-DOTNET-FULL-SIGNATURE-COMPILER-V1') -ceq $compilerDigest)
  $phase='archive-readback'
  Live;$archive.Position=0
  Need ($archive.Length -eq $size -and [Convert]::ToHexString([Security.Cryptography.SHA512]::HashData($archive)).ToLowerInvariant() -ceq $expected);Live
  $phase='full-signature-verdict'
  $n=[Collections.Generic.List[string]]::new();$m=[Collections.Generic.List[string]]::new()
  foreach($cat in $categories){$n.Add($counts['native/'+$cat].ToString([Globalization.CultureInfo]::InvariantCulture));$m.Add($counts['managed/'+$cat].ToString([Globalization.CultureInfo]::InvariantCulture))}
  $vector=' categories=known-pinned,unknown-leaf,known-pin-refused,unsigned,revocation-unverified,root-untrusted,digest-invalid,other-refused,selected-signer-ambiguous native='+[string]::Join(',',$n)+' managed='+[string]::Join(',',$m)+' selected='+$selectedAccepted.ToString([Globalization.CultureInfo]::InvariantCulture)+' exactExtra='+$extraAccepted.ToString([Globalization.CultureInfo]::InvariantCulture)
  $strictCombinedCoverage=-not ($counts['native/known-pinned'] -ne 16 -or $counts['managed/known-pinned'] -ne 172 -or $selectedAccepted -ne 5 -or $extraAccepted -ne 5)
  # No runtime launch: a future separately reviewed caller may progress only if strict coverage is true while holders remain open.
  $phase='normal-close'
  $holder.CloseAfterObservation();Need (-not $holder.Observed);$holder=$null
  foreach($x in $held.Values){$x.stream.Dispose()};$held.Clear()
  Live;$zip.Dispose();$zip=$null;$archive.Dispose();$archive=$null;Live
  $phase='full-signature-verdict'
  if(-not $strictCombinedCoverage){
    [Console]::WriteLine('HUB_DOTNET_RUNTIME_FULL_SIGNATURE_REFUSED phase=full-signature-verdict'+$vector);exit 1
  }
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_FULL_SIGNATURE_COVERAGE_OK sha512=exact inventorySHA='+$manifestSHA+' files='+$fileCount+$vector+' compilerSHA='+$compilerDigest+' allPECacheOnlyKnownLeafChain=true independentLeafAttestation=false runtimeLoaded=false runtimeExecuted=false stock=false release=false')
}catch{
  if($null -ne $holder){try{$holder.CloseRefused()}catch{}}
  foreach($x in $held.Values){try{$x.stream.Dispose()}catch{}}
  foreach($x in @($zip,$archive,$body,$response,$cancel,$client)){if($null -ne $x){try{$x.Dispose()}catch{}}}
  if($phase -ceq 'full-materialize' -and $materializeDiag.role -ge 0 -and $materializeDiag.role -lt 512 -and
    $materializeDiag.check -cin @('entry','raw-match','create-new','owner-acl-read','owner-set','owner-recheck','write','flush','length','close','acl-plain-path','acl-token','acl-read','acl-rules','acl-token-owner','acl-file-owner','acl-rule-count','acl-rule-match','acl-rule-inherited','acl-rule-allow','acl-rule-rights','acl-rule-inheritance','acl-rule-propagation','readback','readback-match','record')){
    $phase='full-materialize-r'+$materializeDiag.role.ToString([Globalization.CultureInfo]::InvariantCulture)+'-'+$materializeDiag.check
  }
  if($phase -ceq 'non-pe-text' -and $dataDiag.kind -cin @('license-txt','thirdparty-txt','version','json','txt','xml','other') -and
    $dataDiag.bom -cin @('none','utf8','utf16le','utf16be','utf32le','utf32be') -and
    $dataDiag.check -cin @('entry','length','post-bom-length','mz-guard','strict-utf8','controls','control-nul','control-formfeed','control-c0','control-del-c1','pe-memory','pe-constructor','pe-type','pe-headers','pe-header-class','pe-recognized','pe-close','complete') -and
    $dataDiag.wrapper -cin @('none','method','getter','direct-badimage','other') -and $dataDiag.inner -cin @('none','null','badimage','io','argument','runtime-wrapper','other') -and
    $dataDiag.header -cin @('none','null','other-type','inconsistent','pe-image','coff-metadata','coff-inconsistent','coff-only')){
    $phase+='-'+$dataDiag.kind+'-'+$dataDiag.bom+'-'+$dataDiag.check+'-'+$dataDiag.wrapper+'-'+$dataDiag.inner+'-'+$dataDiag.header
  }
  [Console]::WriteLine('HUB_DOTNET_RUNTIME_FULL_SIGNATURE_REFUSED phase='+$phase);exit 1
}
