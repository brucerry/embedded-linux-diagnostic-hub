# Conditional exact fixed spelling text/physical identity diagnostic only.
param([Parameter(Mandatory=$true)][string]$WrapperPath)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterFixedIdentityApproved=$true
if(-not $ownerGetterFixedIdentityApproved){[Console]::WriteLine('HUB_GETTER_FIXED_PROCESS_IDENTITY_DISABLED');exit 1}
# Pure finite lexical classifier. No arbitrary path resolution or I/O.
function NeedPath([bool]$ok){if(-not $ok){throw 'fixed-path-diagnostic-refused'}}
function ClassifyGetterProcessPath($p){
  $lower='C:\Program Files\PowerShell\7\pwsh.exe';$upper='C:\Program Files\PowerShell\7\pwsh.EXE'
  if($null -eq $p){return [pscustomobject]@{shape='null';lower=$false;upper=$false;fold=$false;dir=$false;leaf=$false;simple=$false}}
  if($p -isnot [string] -or $p.Length -gt 1024){return [pscustomobject]@{shape='invalid';lower=$false;upper=$false;fold=$false;dir=$false;leaf=$false;simple=$false}}
  if($p.Length -eq 0){return [pscustomobject]@{shape='empty';lower=$false;upper=$false;fold=$false;dir=$false;leaf=$false;simple=$false}}
  if($p -cnotmatch '\A[\x20-\x7e]+\z'){return [pscustomobject]@{shape='invalid';lower=$false;upper=$false;fold=$false;dir=$false;leaf=$false;simple=$false}}
  $l=[string]::Equals($p,$lower,[StringComparison]::Ordinal);$u=[string]::Equals($p,$upper,[StringComparison]::Ordinal)
  $fold=[string]::Equals($p,$lower,[StringComparison]::OrdinalIgnoreCase)
  $simple=$p -cmatch '\A[A-Za-z]:\\[^\\]+(?:\\[^\\]+)*\z' -and $p.Substring(2) -notmatch '[/:*?"<>|~]'
  $dir=$false;$leaf=$false
  if($simple){
    $parts=$p.Split('\');$last=$parts[-1];$folder=$parts[0..($parts.Count-2)] -join '\'
    $dir=[string]::Equals($folder,'C:\Program Files\PowerShell\7',[StringComparison]::OrdinalIgnoreCase)
    $leaf=[string]::Equals($last,'pwsh.exe',[StringComparison]::OrdinalIgnoreCase)
  }
  $shape=if($l){'exact-lower'}elseif($u){'exact-upper-extension'}elseif($fold){'other-case-only'}
    elseif($p.StartsWith('\\?\',[StringComparison]::Ordinal) -or $p.StartsWith('\\.\',[StringComparison]::Ordinal) -or $p.StartsWith('\??\',[StringComparison]::Ordinal)){'device-prefix'}
    elseif($p.StartsWith('\\',[StringComparison]::Ordinal)){'unc'}
    elseif($p.Contains('/') -and [string]::Equals($p.Replace('/','\'),$lower,[StringComparison]::OrdinalIgnoreCase)){'alternate-separator-fixed'}
    elseif($p.Split('\') -ccontains '.' -or $p.Split('\') -ccontains '..'){'dot-segment'}
    elseif($p.Contains('~')){'short-name-marker'}
    elseif($p -cmatch '\A[A-Za-z]:\\' -and -not [string]::Equals($p.Substring(0,2),'C:',[StringComparison]::OrdinalIgnoreCase)){'drive-other'}
    elseif($simple -and $dir -and -not $leaf){'fixed-dir-other-leaf'}
    elseif($p -cmatch '\A[A-Za-z]:\\'){'absolute-other'}
    else{'relative-or-rooted'}
  return [pscustomobject]@{shape=$shape;lower=$l;upper=$u;fold=$fold;dir=$dir;leaf=$leaf;simple=[bool]$simple}
}
function FormatGetterFixedIdentity($v,[string]$runtime,[string]$ps,[bool]$repeat,[bool]$physical,[bool]$same,[string]$category){
  NeedPath ($v.shape -cmatch '\A(?:null|invalid|empty|exact-lower|exact-upper-extension|other-case-only|device-prefix|unc|alternate-separator-fixed|dot-segment|short-name-marker|drive-other|fixed-dir-other-leaf|absolute-other|relative-or-rooted|unknown)\z' -and
    $runtime -cmatch '\A(?:major9|major10|other|unknown)\z' -and $ps -cmatch '\A(?:7\.5|7\.6|other|unknown)\z' -and
    $category -cmatch '\A(?:noncandidate|runtime|patch-unreviewed|text-unstable|same-file)\z')
  foreach($k in @('lower','upper','fold','dir','leaf','simple')){NeedPath ($v.$k -is [bool])}
  NeedPath ($physical -eq $same -and (($same -and $repeat -and $category -ceq 'same-file' -and ($v.lower -or $v.upper)) -or (-not $same -and $category -cne 'same-file')))
  $truth=if($same){'true'}else{'false'}
  return ('HUB_GETTER_FIXED_PROCESS_IDENTITY_COMPLETE runtime='+$runtime+' ps='+$ps+' shape='+$v.shape+' exactLower='+$v.lower.ToString().ToLowerInvariant()+' exactUpper='+$v.upper.ToString().ToLowerInvariant()+' fullFold='+$v.fold.ToString().ToLowerInvariant()+' fixedDirFold='+$v.dir.ToString().ToLowerInvariant()+' fixedLeafFold='+$v.leaf.ToString().ToLowerInvariant()+' simple='+$v.simple.ToString().ToLowerInvariant()+' secondSame='+$repeat.ToString().ToLowerInvariant()+' category='+$category+' physicalAttempted='+$physical.ToString().ToLowerInvariant()+' sameFileProved='+$truth+' fullId='+$truth+' namedHashesEqual='+$truth+' knownClosed=true loadedImage=false signedHost=false providerAdmitted=false rsaCreated=false kat=false node=false npm=false sourceAcquired=false upload=false codeAdmission=false release=false')
}

function StockContextFact([scriptblock]$f){
  try{if((& $f) -eq $true){return 'pass'}else{return 'fail'}}catch{return 'unknown'}
}
function StockContextFlag($x,[string]$expected){
  if($null -eq $x){return 'missing'}
  if($x -isnot [string]){return 'unknown'}
  if($x -ceq $expected){return 'exact'}
  if([string]::Equals($x,$expected,[StringComparison]::OrdinalIgnoreCase)){return 'case-only'}
  if($x -ieq '-Command'){return 'command'}
  if($x -ieq '-File'){return 'file'}
  return 'other'
}
function FormatStockContextRefusal($r){
  $facts=@('selected','systemDrive','programFiles','psHome','coreEdition','windows','processX64','osX64','pointer8','entryPresent','entryNonDynamic','entryLocation','coreLocation','coreMajor10','automationLocation','wrapperDir','wrapperGuid','argv5')
  NeedPath ($r.Count -eq ($facts.Count+7) -and $r.candidate -cmatch '\A(?:exact-lower|exact-upper-extension|unknown)\z' -and
    $r.argvArity -cmatch '\A(?:six|other|unknown)\z' -and $r.argv0 -cmatch '\A(?:entry|lower|upper|other|missing|unknown|not-attempted)\z')
  $out='HUB_GETTER_FIXED_PROCESS_IDENTITY_REFUSED phase=stock-context snapshot=post-refusal candidate='+$r.candidate+' argvArity='+$r.argvArity+' argv0='+$r.argv0
  foreach($k in @('argv1','argv2','argv3','argv4')){
    NeedPath ($r[$k] -cmatch '\A(?:exact|case-only|command|file|other|missing|unknown|not-attempted)\z')
    $out+=' '+$k+'='+$r[$k]
  }
  foreach($k in $facts){
    NeedPath ($r[$k] -cmatch '\A(?:pass|fail|unknown|not-attempted)\z')
    $out+=' '+$k+'='+$r[$k]
  }
  return ($out+' physicalAttempted=false sameFileProved=false providerAdmitted=false rsaCreated=false kat=false node=false npm=false upload=false release=false')
}
function ObserveStockContextRefusal($v,[string]$selected,[string]$base,[string]$WrapperPath){
  $r=[ordered]@{candidate='unknown';argvArity='unknown';argv0='not-attempted';argv1='not-attempted';argv2='not-attempted';argv3='not-attempted';argv4='not-attempted'}
  if($v.lower){$r.candidate='exact-lower'}elseif($v.upper){$r.candidate='exact-upper-extension'}
  $r.selected=StockContextFact {[Environment]::ProcessPath -ceq $selected}
  $r.systemDrive=StockContextFact {$env:SystemDrive -ceq 'C:'}
  $r.programFiles=StockContextFact {$env:ProgramFiles -ceq 'C:\Program Files'}
  $r.psHome=StockContextFact {$PSHOME -ceq $base}
  $r.coreEdition=StockContextFact {$PSVersionTable.PSEdition -ceq 'Core'}
  $r.windows=StockContextFact {[Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows)}
  $r.processX64=StockContextFact {[Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64}
  $r.osX64=StockContextFact {[Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64}
  $r.pointer8=StockContextFact {[IntPtr]::Size -eq 8}
  $r.entryPresent='unknown';$r.entryNonDynamic='not-attempted';$r.entryLocation='not-attempted'
  try{
    $e=[Reflection.Assembly]::GetEntryAssembly()
    $r.entryPresent=if($null -ne $e){'pass'}else{'fail'}
    if($null -ne $e){
      $r.entryNonDynamic=StockContextFact {-not $e.IsDynamic}
      if($r.entryNonDynamic -ceq 'pass'){$r.entryLocation=StockContextFact {$e.Location -ceq ($base+'\pwsh.dll')}}
    }
  }catch{}
  $r.coreLocation=StockContextFact {[object].Assembly.Location -ceq ($base+'\System.Private.CoreLib.dll')}
  $r.coreMajor10=StockContextFact {[object].Assembly.GetName().Version.Major -eq 10}
  $r.automationLocation=StockContextFact {[psobject].Assembly.Location -ceq ($base+'\System.Management.Automation.dll')}
  $r.wrapperDir=StockContextFact {[IO.Path]::GetDirectoryName($WrapperPath) -ceq $env:RUNNER_TEMP}
  $r.wrapperGuid=StockContextFact {[IO.Path]::GetFileName($WrapperPath) -cmatch '\A[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.ps1\z'}
  $r.argv5='not-attempted'
  try{
    $a=[Environment]::GetCommandLineArgs()
    $r.argvArity=if($a.Length -eq 6){'six'}else{'other'}
    if($a.Length -le 16){
      $r.argv0=if($a.Length -lt 1){'missing'}elseif($a[0] -ceq ($base+'\pwsh.dll')){'entry'}elseif($a[0] -ceq ($base+'\pwsh.exe')){'lower'}elseif($a[0] -ceq ($base+'\pwsh.EXE')){'upper'}else{'other'}
      $expected=@('-NoLogo','-NoProfile','-NonInteractive','-File')
      for($i=1;$i -le 4;$i++){
        $k='argv'+$i
        $r[$k]=if($a.Length -le $i){'missing'}else{StockContextFlag $a[$i] $expected[$i-1]}
      }
      if($a.Length -gt 5){$r.argv5=StockContextFact {$a[5] -ceq $WrapperPath}}
    }
  }catch{}
  return (FormatStockContextRefusal $r)
}

function PlainFixedPath([string]$p,[bool]$dir){
  NeedPath ($p -and $p.Length -le 512 -and [IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p)
  $root=[IO.Path]::GetPathRoot($p);NeedPath ($root -cmatch '\A[A-Z]:\\\z')
  $ra=[IO.File]::GetAttributes($root);NeedPath (($ra -band [IO.FileAttributes]::Directory) -and -not ($ra -band [IO.FileAttributes]::ReparsePoint))
  if($p -ceq $root){NeedPath $dir;return}
  $parts=$p.Substring($root.Length).Split([char]92);$current=$root
  for($i=0;$i -lt $parts.Length;$i++){
    $leaf=$parts[$i];NeedPath ($leaf -and $leaf -cnotin @('.','..') -and $leaf -notmatch '[~:*?"<>|]' -and -not $leaf.EndsWith('.') -and -not $leaf.EndsWith(' '))
    $current=[IO.Path]::Combine($current,$leaf);$a=[IO.File]::GetAttributes($current)
    NeedPath (-not ($a -band [IO.FileAttributes]::ReparsePoint) -and (($a -band [IO.FileAttributes]::Directory) -ne 0) -eq ($i -lt $parts.Length-1 -or $dir))
  }
}
function LiveFixed{NeedPath ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
function TrustedFixedSid([string]$sid){return ($sid -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))}
function FixedStockFacts([string]$p,[bool]$dir,[bool]$drive=$false){
  LiveFixed;PlainFixedPath $p $dir
  $i=if($dir){[IO.DirectoryInfo]::new($p)}else{[IO.FileInfo]::new($p)}
  $i.Refresh();NeedPath ($i.Exists -and $i.FullName -ceq $p -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint))
  $acl=[IO.FileSystemAclExtensions]::GetAccessControl($i)
  NeedPath (TrustedFixedSid ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value))
  $rights=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  if(-not $drive){$rights=$rights -bor [Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete}
  foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $rights) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){NeedPath (TrustedFixedSid $r.IdentityReference.Value)}
  }
  $size=if($dir){0}else{$i.Length};NeedPath ($dir -or ($size -gt 0 -and $size -le 134217728))
  return [pscustomobject]@{path=$p;dir=$dir;bytes=[long]$size;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;attrs=$i.Attributes;acl=$acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access -bor [Security.AccessControl.AccessControlSections]::Owner -bor [Security.AccessControl.AccessControlSections]::Group)}
}
function FixedFactsEqual($a,$b){return ($a.path -ceq $b.path -and $a.dir -eq $b.dir -and $a.bytes -eq $b.bytes -and $a.created -eq $b.created -and $a.written -eq $b.written -and $a.attrs -eq $b.attrs -and $a.acl -ceq $b.acl)}
function FixedRootFacts{
  $items=[Collections.Generic.List[object]]::new()
  foreach($p in @('C:\','C:\Program Files','C:\Program Files\PowerShell','C:\Program Files\PowerShell\7','C:\Program Files\PowerShell\7\ref')){
    $items.Add((FixedStockFacts $p $true ($p -ceq 'C:\')))
  }
  return ,$items.ToArray()
}
function RecheckFixedRoots{
  $now=FixedRootFacts;NeedPath ($now.Count -eq 5 -and $co.roots.Count -eq 5)
  for($i=0;$i -lt 5;$i++){NeedPath (FixedFactsEqual $now[$i] $co.roots[$i])}
  NeedPath ([Environment]::ProcessPath -ceq $selected)
}
function FixedHashHeld($r){
  LiveFixed;NeedPath ($null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and
    $r.stream.Length -eq $r.facts.bytes -and $r.facts.bytes -gt 0 -and $r.facts.bytes -le 134217728)
  $r.stream.Position=0;$h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  try{
    $buf=[byte[]]::new(65536);$at=0L
    while($at -lt $r.facts.bytes){LiveFixed;$n=$r.stream.Read($buf,0,[int][Math]::Min($buf.Length,$r.facts.bytes-$at));NeedPath ($n -gt 0 -and $at -le $r.facts.bytes-$n);$h.AppendData($buf,0,$n);$at+=$n}
    NeedPath ($r.stream.ReadByte() -eq -1 -and $r.stream.Length -eq $r.facts.bytes)
    return [Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
  }finally{$h.Dispose()}
}
function HoldFixedCompiler([string]$key,[string]$p){
  RecheckFixedRoots;NeedPath (-not $co.pending -and $co.held.Count -lt 256 -and -not $co.held.ContainsKey($key))
  $facts=FixedStockFacts $p $false;NeedPath ($co.total -le 536870912-$facts.bytes)
  $r=[pscustomobject]@{facts=$facts;stream=$null;handle=$null;sha=$null}
  $co.pending=$true;$co.held.Add($key,$r);RecheckFixedRoots
  $r.stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$r.handle=$r.stream.SafeFileHandle
  $r.sha=FixedHashHeld $r;NeedPath (FixedFactsEqual $facts (FixedStockFacts $p $false));RecheckFixedRoots
  $co.total+=$facts.bytes;$co.pending=$false
}
function FixedRefRoster{
  $ref='C:\Program Files\PowerShell\7\ref';RecheckFixedRoots
  $map=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal);$fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach($p in [IO.Directory]::EnumerateFileSystemEntries($ref)){
    LiveFixed;$name=[IO.Path]::GetFileName($p);NeedPath ($map.Count -lt 248 -and $name -cmatch '\A[A-Za-z0-9._-]{5,128}\.dll\z' -and $fold.Add($name) -and $p -ceq [IO.Path]::Combine($ref,$name))
    PlainFixedPath $p $false;$map.Add($name,$p)
  }
  NeedPath ($map.Count -gt 0);RecheckFixedRoots;return ,$map
}
function RecheckFixedCompiler($refMap){
  NeedPath (-not $co.pending -and $null -eq $co.temp);RecheckFixedRoots
  $now=FixedRefRoster;NeedPath ($now.Count -eq $refMap.Count)
  foreach($n in $refMap.Keys){NeedPath ($now.ContainsKey($n) -and $now[$n] -ceq $refMap[$n])}
  foreach($r in $co.held.Values){
    LiveFixed;RecheckFixedRoots;NeedPath (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
    NeedPath ((FixedHashHeld $r) -ceq $r.sha)
    $co.pending=$true;$co.temp=[pscustomobject]@{facts=$r.facts;stream=$null;handle=$null;sha=$null};RecheckFixedRoots
    $co.temp.stream=[IO.File]::Open($r.facts.path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$co.temp.handle=$co.temp.stream.SafeFileHandle
    NeedPath ((FixedHashHeld $co.temp) -ceq $r.sha)
    NeedPath (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
    $co.temp.stream.Dispose();NeedPath ($co.temp.handle.IsClosed);$co.temp=$null
    RecheckFixedRoots;NeedPath (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));$co.pending=$false
  }
}
function ReadFixedSource([string]$p,[long]$cap){
  LiveFixed;PlainFixedPath $p $false
  $i=[IO.FileInfo]::new($p);NeedPath ($i.Exists -and $i.Length -gt 0 -and $i.Length -le $cap -and $cap -le 65536)
  NeedPath (-not $co.pending -and $null -eq $co.temp)
  $co.pending=$true;$co.temp=[pscustomobject]@{stream=$null;handle=$null}
  $co.temp.stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$co.temp.handle=$co.temp.stream.SafeFileHandle
  NeedPath (-not $co.temp.handle.IsClosed -and -not $co.temp.handle.IsInvalid -and $co.temp.stream.Length -eq $i.Length)
  $raw=[byte[]]::new([int]$i.Length);$at=0
  while($at -lt $raw.Length){LiveFixed;$n=$co.temp.stream.Read($raw,$at,$raw.Length-$at);NeedPath ($n -gt 0 -and $n -le $raw.Length-$at);$at+=$n}
  NeedPath ($co.temp.stream.ReadByte() -eq -1 -and $co.temp.stream.Length -eq $i.Length)
  PlainFixedPath $p $false;$j=[IO.FileInfo]::new($p);NeedPath ($j.Exists -and $j.Length -eq $i.Length -and $j.CreationTimeUtc -eq $i.CreationTimeUtc -and $j.LastWriteTimeUtc -eq $i.LastWriteTimeUtc)
  $co.temp.stream.Dispose();NeedPath ($co.temp.handle.IsClosed);$co.temp=$null;$co.pending=$false
  return [pscustomobject]@{bytes=$raw.Length;sha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant();raw=$raw}
}
function LoadedFixedName([string]$name,[string]$path){
  $a=[AppDomain]::CurrentDomain.GetAssemblies();NeedPath ($a.Length -le 512)
  $found=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($x in $a){if($x.GetName().Name -ceq $name){$found.Add($x)}}
  NeedPath ($found.Count -eq 1 -and -not $found[0].IsDynamic -and $found[0].Location -ceq $path)
  return $found[0]
}
function CheckOptionalFixedRoslyn{
  # Before Utility import and again immediately before compile, neither simple name can bind a different or duplicate loaded assembly.
  $all=[AppDomain]::CurrentDomain.GetAssemblies();NeedPath ($all.Length -le 512)
  foreach($name in @('Microsoft.CodeAnalysis','Microsoft.CodeAnalysis.CSharp')){
    $path=[IO.Path]::Combine($base,$name+'.dll')
    NeedPath ($co.held.ContainsKey($name+'.dll') -and $co.held[$name+'.dll'].facts.path -ceq $path)
    $found=[Collections.Generic.List[Reflection.Assembly]]::new()
    foreach($x in $all){if([string]::Equals($x.GetName().Name,$name,[StringComparison]::OrdinalIgnoreCase)){$found.Add($x)}}
    NeedPath ($found.Count -le 1)
    if($found.Count -eq 1){NeedPath (-not $found[0].IsDynamic -and $found[0].GetName().Name -ceq $name -and $found[0].Location -ceq $path)}
  }
}
function GetGetterV10RecipientDer{
  $der=[Convert]::FromBase64String('MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAyoUXp7iKb+x3LO7+HvV+eNO+q9dDNugWAzbPmDDMUetIxY84DBZch7B02S8AzV3dHayMRZiBVWLr8X2kpjwJwayhO0JZCcRs3OKSK00ZQjZZpmyIq3tkiWtPDXbqsmv7Qg1lt2JrwEJ6/W135Q2ydNSDYWTn0ZBT4cyEx9ud86GsAkad3VntR+mXct44K7CqtkGrVBrKfY9vqCfV5v2VOfme/HRKiPWZ7eDwLcmFjWon4wj4DhC+n6SNqTMVWZOhg9Z1jpcWbNYhhvtUa2r5kmDOAqQNZaPFYRvvuNYvpILQGFj/098UE4uLhYMJ69LDz3M933wIjHf453p6sGx1KsxUHJqpJBA+frBvRuYVnTlEz0GeOPbbkLM2yhz2pbA3xY+QsW9rUIt6rA/dKYDbR+MZAci67SdWYSpWtfG6QDkDWIfnqGPyilNR+V+XhHpsvF+HyGZlmVy7MKhbahB2iruP5efrPl9b91qLKLMpoSkngRWZ1O37Slz7UrB/4o5pAgMBAAE=')
  NeedPath ($der.Length -eq 422 -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($der)).ToLowerInvariant() -ceq '7f8fb640c74a62c6f163e2e5931f5ed6b52fb72e22207cdaad66918839a8d179')
  return ,$der
}
function CheckGetterV10RecipientTime{
  NeedPath ([DateTimeOffset]::UtcNow -lt [DateTimeOffset]::ParseExact('2026-12-28T03:17:58Z','yyyy-MM-ddTHH:mm:ssZ',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AssumeUniversal))
}
function ParseGetterV10SpkiGeometry([byte[]]$der){
  NeedPath ($der.Length -eq 422)
  $prefix='308201a2300d06092a864886f70d01010105000382018f003082018a0282018100'
  NeedPath ([Convert]::ToHexString($der,0,33).ToLowerInvariant() -ceq $prefix -and
    ($der[33] -band 128) -ne 0 -and $der[416]%2 -eq 1 -and [Convert]::ToHexString($der,417,5) -ceq '0203010001')
  $p=[Security.Cryptography.RSAParameters]::new();$p.Modulus=[byte[]]::new(384);$p.Exponent=[byte[]]@(1,0,1)
  [Buffer]::BlockCopy($der,33,$p.Modulus,0,384)
  NeedPath ($null -eq $p.D -and $null -eq $p.P -and $null -eq $p.Q -and $null -eq $p.DP -and $null -eq $p.DQ -and $null -eq $p.InverseQ)
  return $p
}
function CheckGetterV10ProviderContext([string]$base){
  LiveFixed
  $core=[object].Assembly;$crypto=[Security.Cryptography.AesGcm].Assembly;$rsa=[Security.Cryptography.RSA].Assembly;$automation=[psobject].Assembly
  NeedPath ([Environment]::Version.Major -eq 10 -and $PSVersionTable.PSVersion.ToString() -ceq '7.6.11' -and
    [Security.Cryptography.AesGcm]::IsSupported -and [object]::ReferenceEquals($crypto,$rsa) -and
    $core.Location -ceq ($base+'\System.Private.CoreLib.dll') -and $core.GetName().Version.Major -eq 10 -and
    $crypto.Location -ceq ($base+'\System.Security.Cryptography.dll') -and $crypto.GetName().Name -ceq 'System.Security.Cryptography' -and $crypto.GetName().Version.Major -eq 10 -and
    $automation.Location -ceq ($base+'\System.Management.Automation.dll'))
  $all=[AppDomain]::CurrentDomain.GetAssemblies();NeedPath ($all.Length -le 512)
  $found=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($entry in $all){if([string]::Equals($entry.GetName().Name,'System.Security.Cryptography',[StringComparison]::OrdinalIgnoreCase)){$found.Add($entry)}}
  NeedPath ($found.Count -eq 1 -and -not $found[0].IsDynamic -and $found[0].GetName().Name -ceq 'System.Security.Cryptography' -and
    $found[0].Location -ceq ($base+'\System.Security.Cryptography.dll') -and [object]::ReferenceEquals($found[0],$crypto))
}
function RunGetterV10ProviderKat($c,[byte[]]$der,[string]$base){
  NeedPath ($co.pending -and -not $c.done -and $null -eq $c.rsa -and $null -eq $c.aes)
  $c.stage='provider-kat-public-spki';LiveFixed
  $p=ParseGetterV10SpkiGeometry $der
  $c.stage='provider-kat-rsa-create';LiveFixed
  $c.rsa=[Security.Cryptography.RSA]::Create()
  $c.stage='provider-kat-rsa-type';LiveFixed
  NeedPath ($null -ne $c.rsa -and $c.rsa.GetType().FullName -ceq 'System.Security.Cryptography.RSABCrypt' -and
    $c.rsa.GetType().Assembly.GetName().Name -ceq 'System.Security.Cryptography' -and $c.rsa.GetType().Assembly.GetName().Version.Major -eq 10 -and
    $c.rsa.GetType().Assembly.Location -ceq ($base+'\System.Security.Cryptography.dll') -and
    [object]::ReferenceEquals($c.rsa.GetType().Assembly,[Security.Cryptography.RSA].Assembly))
  $c.stage='provider-kat-rsa-import';LiveFixed
  $c.rsa.ImportParameters($p);NeedPath ($c.rsa.KeySize -eq 3072 -and [Convert]::ToHexString($c.rsa.ExportSubjectPublicKeyInfo()) -ceq [Convert]::ToHexString($der))
  $c.stage='provider-kat-rsa-public';LiveFixed
  $public=$c.rsa.ExportParameters($false)
  NeedPath ($null -eq $public.D -and $null -eq $public.P -and $null -eq $public.Q -and $null -eq $public.DP -and $null -eq $public.DQ -and $null -eq $public.InverseQ)
  $c.stage='provider-kat-rsa-oaep';LiveFixed
  $pad=[Security.Cryptography.RSAEncryptionPadding]::OaepSHA256
  NeedPath ($pad.Mode -eq [Security.Cryptography.RSAEncryptionPaddingMode]::Oaep -and $pad.OaepHashAlgorithm.Name -ceq 'SHA256')
  $c.synthetic=[byte[]]::new(32);$c.trial=$c.rsa.Encrypt($c.synthetic,$pad)
  NeedPath ($c.trial.Length -eq 384)
  # Exact official v10 NIST CaseId16, byte array overload, explicit 16-byte tag.
  $c.stage='provider-kat-aes-create';LiveFixed
  $c.key=[Convert]::FromHexString('feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308')
  $c.nonce=[Convert]::FromHexString('cafebabefacedbaddecaf888')
  $c.plain=[Convert]::FromHexString('d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39')
  $c.aad=[Convert]::FromHexString('feedfacedeadbeeffeedfacedeadbeefabaddad2')
  $c.cipher=[byte[]]::new(60);$c.tag=[byte[]]::new(16);$c.out=[byte[]]::new(60)
  $c.aes=[Security.Cryptography.AesGcm]::new([byte[]]$c.key,16)
  $c.stage='provider-kat-aes-encrypt';LiveFixed
  $c.aes.Encrypt([byte[]]$c.nonce,[byte[]]$c.plain,[byte[]]$c.cipher,[byte[]]$c.tag,[byte[]]$c.aad)
  NeedPath ([Convert]::ToHexString($c.cipher).ToLowerInvariant() -ceq '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662' -and
    [Convert]::ToHexString($c.tag).ToLowerInvariant() -ceq '76fc6ece0f4e1768cddf8853bb2d551b')
  $c.stage='provider-kat-aes-decrypt';LiveFixed
  $c.aes.Decrypt([byte[]]$c.nonce,[byte[]]$c.cipher,[byte[]]$c.tag,[byte[]]$c.out,[byte[]]$c.aad)
  NeedPath ([Convert]::ToHexString($c.out) -ceq [Convert]::ToHexString($c.plain))
  $c.stage='provider-kat-aes-tamper';LiveFixed
  $c.tag[0]=$c.tag[0] -bxor 1;$caught=$false
  try{$c.aes.Decrypt([byte[]]$c.nonce,[byte[]]$c.cipher,[byte[]]$c.tag,[byte[]]$c.out,[byte[]]$c.aad)}catch{
    $caught=$_.Exception -is [Security.Cryptography.AuthenticationTagMismatchException] -or $_.Exception.InnerException -is [Security.Cryptography.AuthenticationTagMismatchException]
  }
  NeedPath ($caught)
  $c.stage='provider-kat-aes-close';LiveFixed
  $c.aes.Dispose();$c.aes=$null
  $c.stage='provider-kat-rsa-close';LiveFixed
  $c.rsa.Dispose();$c.rsa=$null
  $c.stage='provider-kat-buffer-clear';LiveFixed
  foreach($k in @('synthetic','trial','key','nonce','plain','aad','cipher','tag','out')){
    NeedPath ($c.$k -is [byte[]]);[Array]::Clear($c.$k,0,$c.$k.Length);$c.$k=$null
  }
  LiveFixed;$c.done=$true
}

function ParkFixed{while($true){[Threading.Thread]::Sleep(10000);[GC]::KeepAlive($co);[GC]::KeepAlive($holder)}}
$co=[pscustomobject]@{pending=$false;temp=$null;held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);total=0L;roots=$null;crypto=$null}
$holder=$null;$phase='context';$until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*420)
try{
  NeedPath ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-v10-provider-kat-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-registry-timing-provenance.yml@'+$env:GITHUB_REF))
  $phase='text'
  $reported=$null;$repeat=$false
  try{$reported=[Environment]::ProcessPath;$v=ClassifyGetterProcessPath $reported;$repeat=[string]::Equals($reported,[Environment]::ProcessPath,[StringComparison]::Ordinal)}
  catch{$v=[pscustomobject]@{shape='unknown';lower=$false;upper=$false;fold=$false;dir=$false;leaf=$false;simple=$false}}
  $runtime=if([Environment]::Version.Major -eq 9){'major9'}elseif([Environment]::Version.Major -eq 10){'major10'}else{'other'}
  $ps=if($PSVersionTable.PSVersion.Major -eq 7 -and $PSVersionTable.PSVersion.Minor -eq 5){'7.5'}elseif($PSVersionTable.PSVersion.Major -eq 7 -and $PSVersionTable.PSVersion.Minor -eq 6){'7.6'}else{'other'}
  if(-not ($v.lower -or $v.upper)){[Console]::WriteLine((FormatGetterFixedIdentity $v $runtime $ps $repeat $false $false 'noncandidate'));exit 1}
  if(-not $repeat){[Console]::WriteLine((FormatGetterFixedIdentity $v $runtime $ps $repeat $false $false 'text-unstable'));exit 1}
  if($runtime -cne 'major10' -or $ps -cne '7.6'){[Console]::WriteLine((FormatGetterFixedIdentity $v $runtime $ps $repeat $false $false 'runtime'));exit 1}
  if($PSVersionTable.PSVersion.ToString() -cne '7.6.11'){[Console]::WriteLine((FormatGetterFixedIdentity $v $runtime $ps $repeat $false $false 'patch-unreviewed'));exit 1}
  $phase='stock-context'
  $base='C:\Program Files\PowerShell\7';$exe=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE'
  $selected=if($v.lower){$exe}else{$upper}
  NeedPath ([Environment]::ProcessPath -ceq $selected -and $env:SystemDrive -ceq 'C:' -and $env:ProgramFiles -ceq 'C:\Program Files' -and $PSHOME -ceq $base -and
    $PSVersionTable.PSEdition -ceq 'Core' -and [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -and
    [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and
    [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8)
  $entry=[Reflection.Assembly]::GetEntryAssembly();$entryPath=$base+'\pwsh.dll'
  NeedPath ($null -ne $entry -and -not $entry.IsDynamic -and $entry.Location -ceq $entryPath -and
    [object].Assembly.Location -ceq ($base+'\System.Private.CoreLib.dll') -and [object].Assembly.GetName().Version.Major -eq 10 -and
    [psobject].Assembly.Location -ceq ($base+'\System.Management.Automation.dll'))
  $argv=[Environment]::GetCommandLineArgs();NeedPath ($argv.Length -eq 6 -and $argv[0] -cin @($entryPath,$exe,$upper) -and
    $argv[1] -ceq '-NoLogo' -and $argv[2] -ceq '-NoProfile' -and $argv[3] -ceq '-NonInteractive' -and $argv[4] -ceq '-File' -and $argv[5] -ceq $WrapperPath)
  NeedPath ([IO.Path]::GetDirectoryName($WrapperPath) -ceq $env:RUNNER_TEMP -and [IO.Path]::GetFileName($WrapperPath) -cmatch '\A[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.ps1\z')
  $phase='wrapper'
  $dir=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing')
  $bodyPath=[IO.Path]::Combine($dir,'getter-fixed-process-identity-shell-body.ps1')
  $body=ReadFixedSource $bodyPath 65536;$wrapper=ReadFixedSource $WrapperPath 65536
  $utf=[Text.UTF8Encoding]::new($false,$true);$bodyText=$utf.GetString($body.raw)
  NeedPath (-not $bodyText.EndsWith([char]10) -and -not $bodyText.Contains([char]13))
  $lf=[char]10;$crlf=[string][char]13+[char]10
  $expectedText=('$ErrorActionPreference = ''stop'''+$lf+$bodyText+$lf+'if ((Test-Path -LiteralPath variable:\LASTEXITCODE)) { exit $LASTEXITCODE }').Replace([string]$lf,$crlf)
  $expected=$utf.GetBytes($expectedText)
  NeedPath ($wrapper.bytes -eq $expected.Length -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($expected)).ToLowerInvariant() -ceq $wrapper.sha)
  $phase='helper-source'
  $sourcePath=[IO.Path]::Combine($dir,'HubGetterFixedProcessImageIdentity.cs')
  $helper=ReadFixedSource $sourcePath 65536
  NeedPath ($helper.bytes -eq 12039 -and $helper.sha -ceq '3b69e9916b80337cad80fbf220b6256476b9a22efe098654db018492fa0b59d3')
  $sourceText=$utf.GetString($helper.raw)
  NeedPath ([Regex]::Matches($sourceText,'(?m)^\s*static readonly bool ImageIdentityObservationApproved=true;$').Count -eq 1)
  # Helper's own owner gate remains hard false in this dormant copy.
  $phase='provider-context';CheckGetterV10ProviderContext $base;CheckGetterV10RecipientTime
  $phase='compiler-roots';$co.roots=FixedRootFacts;RecheckFixedRoots
  $phase='compiler-hold'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll','System.Security.Cryptography.dll')){
    HoldFixedCompiler $name ([IO.Path]::Combine($base,$name))
  }
  $refMap=FixedRefRoster
  foreach($name in $refMap.Keys){HoldFixedCompiler ('ref/'+$name) $refMap[$name]}
  RecheckFixedCompiler $refMap
  $phase='compiler-provider'
  CheckOptionalFixedRoslyn
  $utilityPath=$base+'\Microsoft.PowerShell.Commands.Utility.dll'
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){
    $mod=@(Microsoft.PowerShell.Core\Import-Module -Name $utilityPath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
    NeedPath ($mod.Count -eq 1 -and $mod[0].Path -ceq $utilityPath)
    $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  }
  NeedPath ($cmd.Count -eq 1 -and $cmd[0].ModuleName -cin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Commands.Utility') -and
    $cmd[0].ImplementingType.FullName -ceq 'Microsoft.PowerShell.Commands.AddTypeCommand' -and $cmd[0].ImplementingType.Assembly.Location -ceq $utilityPath)
  $provider=LoadedFixedName 'Microsoft.PowerShell.Commands.Utility' $utilityPath
  NeedPath ([object]::ReferenceEquals($provider,$cmd[0].ImplementingType.Assembly))
  $before=[AppDomain]::CurrentDomain.GetAssemblies();NeedPath ($before.Length -le 512)
  foreach($a in $before){NeedPath ($null -eq $a.GetType('HubStockControllerImageIdentity',$false,$false))}
  RecheckFixedCompiler $refMap
  $phase='compiler-memory'
  CheckOptionalFixedRoslyn
  $co.pending=$true
  $types=@(& ($cmd[0]) -TypeDefinition $sourceText -Language CSharp -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  NeedPath ($types.Count -ge 1 -and $types.Count -le 5)
  $root=$null
  foreach($t in $types){NeedPath ($t -is [Type]);if($t.FullName -ceq 'HubStockControllerImageIdentity'){NeedPath ($null -eq $root);$root=$t}}
  NeedPath ($null -ne $root -and $root.IsPublic -and $root.IsSealed -and -not $root.Assembly.IsDynamic -and -not $root.Assembly.Location -and
    [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($root.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){NeedPath (-not [object]::ReferenceEquals($a,$root.Assembly))}
  foreach($t in $types){NeedPath ([object]::ReferenceEquals($t.Assembly,$root.Assembly))}
  $null=LoadedFixedName 'Microsoft.CodeAnalysis' ($base+'\Microsoft.CodeAnalysis.dll')
  $null=LoadedFixedName 'Microsoft.CodeAnalysis.CSharp' ($base+'\Microsoft.CodeAnalysis.CSharp.dll')
  $co.pending=$false;RecheckFixedCompiler $refMap
  $phase='named-identity';$co.pending=$true
  $holder=[Activator]::CreateInstance($root);NeedPath ($null -ne $holder)
  $holder.Observe();NeedPath ($holder.Observed -and $holder.Outstanding)
  $co.pending=$false
  $phase='host-readback-facts';$hf=FixedStockFacts $exe $false
  # Separate fixed host-named read-only hold with exact provider root/ACL.
  $phase='host-readback-hold';HoldFixedCompiler 'fixed-host-image' $exe
  $phase='host-readback-row';$fixedHostRow=$co.held['fixed-host-image']
  $phase='host-readback-facts-equal';NeedPath (FixedFactsEqual $hf $fixedHostRow.facts)
  $phase='host-readback-native-bind';$co.pending=$true;$holder.VerifyBoundHost([long]$fixedHostRow.facts.bytes,[string]$fixedHostRow.sha);$co.pending=$false
  $phase='provider-kat-precheck';RecheckFixedCompiler $refMap;CheckGetterV10ProviderContext $base;CheckGetterV10RecipientTime
  NeedPath ($co.held.ContainsKey('System.Security.Cryptography.dll') -and $holder.Observed -and $holder.Outstanding)
  $co.pending=$true;$holder.VerifyBoundHost([long]$fixedHostRow.facts.bytes,[string]$fixedHostRow.sha);$co.pending=$false
  $der=GetGetterV10RecipientDer
  $co.crypto=[pscustomobject]@{stage='provider-kat-init';done=$false;rsa=$null;aes=$null;synthetic=$null;trial=$null;key=$null;nonce=$null;plain=$null;aad=$null;cipher=$null;tag=$null;out=$null}
  $phase='provider-kat';$co.pending=$true
  RunGetterV10ProviderKat $co.crypto $der $base
  NeedPath ($co.crypto.done -and $null -eq $co.crypto.rsa -and $null -eq $co.crypto.aes)
  $co.pending=$false
  $phase='provider-kat-postcheck';CheckGetterV10ProviderContext $base;CheckGetterV10RecipientTime
  $co.pending=$true;$holder.VerifyBoundHost([long]$fixedHostRow.facts.bytes,[string]$fixedHostRow.sha);$co.pending=$false
  $phase='final-readback';RecheckFixedCompiler $refMap
  $again=ReadFixedSource $sourcePath 65536;$wrapperAgain=ReadFixedSource $WrapperPath 65536;$bodyAgain=ReadFixedSource $bodyPath 65536
  NeedPath ($again.bytes -eq $helper.bytes -and $again.sha -ceq $helper.sha -and $wrapperAgain.bytes -eq $wrapper.bytes -and $wrapperAgain.sha -ceq $wrapper.sha -and
    $bodyAgain.bytes -eq $body.bytes -and $bodyAgain.sha -ceq $body.sha -and $PSModuleAutoLoadingPreference -ceq 'None')
  $phase='normal-close';$co.pending=$true
  $holder.CloseAfterObservation();NeedPath ($holder.Closed -and -not $holder.Outstanding -and -not $holder.Observed);$co.pending=$false
  RecheckFixedRoots
  foreach($r in $co.held.Values){
    NeedPath (-not $co.pending -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
    $co.pending=$true;$r.stream.Dispose();NeedPath ($r.handle.IsClosed)
    NeedPath (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots;$co.pending=$false
  }
  $co.held.Clear();NeedPath (-not $co.pending -and $null -eq $co.temp -and $holder.Closed -and -not $holder.Outstanding)
  $phase='provider-kat-terminal';LiveFixed;CheckGetterV10RecipientTime
  NeedPath ($co.crypto.done -and $null -eq $co.crypto.rsa -and $null -eq $co.crypto.aes -and $v.shape -cin @('exact-lower','exact-upper-extension'))
  [Console]::WriteLine('HUB_GETTER_V10_PROVIDER_KAT_COMPLETE runtime=major10 ps=7.6.11 shape='+$v.shape+' sameFileProved=true fullId=true namedHashesEqual=true knownClosed=true rsaType=true rsaPublicOnly=true rsaOaepSHA256=true oaepTrialLength=true aesGcmEncrypt=true aesGcmDecrypt=true aesGcmTamperRefused=true emptyLabel=true crossRuntimeUnwrap=false loadedImage=false signedHost=false providerAdmitted=false node=false npm=false sourceAcquired=false upload=false codeAdmission=false release=false')
  exit 0
}catch{
  if($phase -ceq 'provider-kat' -and $null -ne $co.crypto){$phase=$co.crypto.stage}
  if($phase -cnotmatch '\A[a-z-]{1,64}\z'){$phase='unknown'}
  if($phase -ceq 'stock-context'){
    try{[Console]::WriteLine((ObserveStockContextRefusal $v $selected $base $WrapperPath))}catch{[Console]::WriteLine('HUB_GETTER_FIXED_PROCESS_IDENTITY_REFUSED phase=stock-context-vector')}
  }else{[Console]::WriteLine('HUB_GETTER_FIXED_PROCESS_IDENTITY_REFUSED phase='+$phase)}
  if($co.pending -or $co.held.Count -gt 0 -or ($null -ne $holder -and -not $holder.Closed)){ParkFixed}
  exit 1
}
