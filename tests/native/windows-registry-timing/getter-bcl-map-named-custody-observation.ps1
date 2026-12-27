# Fixed three named public stock assembly custody only. No type discovery/import/native/compile/key or product operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterBclMapNamedCustodyApproved=$true
if(-not $ownerGetterBclMapNamedCustodyApproved){[Console]::WriteLine('HUB_GETTER_BCL_MAP_NAMED_CUSTODY_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-bcl-map-named-custody-observe-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-registry-timing-provenance.yml@'+$env:GITHUB_REF))
  NeedBcl ($selected -cin @($lower,$upper) -and [Environment]::ProcessPath -ceq $selected -and $env:SystemDrive -ceq 'C:' -and
    $env:ProgramFiles -ceq 'C:\Program Files' -and $PSHOME -ceq $base -and $PSVersionTable.PSEdition -ceq 'Core' -and
    $PSVersionTable.PSVersion.ToString() -ceq '7.6.11' -and [Environment]::Version.Major -eq 10 -and
    [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -and
    [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and
    [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8 -and
    $PSModuleAutoLoadingPreference -ceq 'None')
  $entry=[Reflection.Assembly]::GetEntryAssembly()
  NeedBcl ($null -ne $entry -and -not $entry.IsDynamic -and $entry.Location -ceq $entryPath -and
    [object].Assembly.Location -ceq ($base+'\System.Private.CoreLib.dll') -and [object].Assembly.GetName().Version.Major -eq 10 -and
    [psobject].Assembly.Location -ceq ($base+'\System.Management.Automation.dll'))
  $argv=[Environment]::GetCommandLineArgs()
  NeedBcl ($argv.Length -eq 6 -and $argv[0] -cin @($entryPath,$lower,$upper) -and
    $argv[1] -ceq '-NoLogo' -and $argv[2] -ceq '-NoProfile' -and $argv[3] -ceq '-NonInteractive' -and $argv[4] -ceq '-File' -and $argv[5] -ceq $wrapperPath)
  NeedBcl ([IO.Path]::GetDirectoryName($wrapperPath) -ceq $env:RUNNER_TEMP -and
    [IO.Path]::GetFileName($wrapperPath) -cmatch '\A[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.ps1\z')
}
function FixedAssemblyMetadata($assemblies,[string]$name,[string]$base){
  $found=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($a in $assemblies){if([string]::Equals($a.GetName().Name,$name,[StringComparison]::OrdinalIgnoreCase)){$found.Add($a)}}
  if($found.Count -eq 0){return [pscustomobject]@{category='absent';value=$null}}
  if($found.Count -ne 1){return [pscustomobject]@{category='ambiguous';value=$null}}
  $a=$found[0]
  if($a.GetName().Name -cne $name){return [pscustomobject]@{category='wrong-name';value=$null}}
  if($a.IsDynamic){return [pscustomobject]@{category='wrong-kind';value=$null}}
  if($a.Location -cne ($base+'\'+$name+'.dll')){return [pscustomobject]@{category='wrong-path';value=$null}}
  $alc=[Runtime.Loader.AssemblyLoadContext]::GetLoadContext($a)
  if($null -eq $alc -or $alc.IsCollectible -or -not [object]::ReferenceEquals($alc,[Runtime.Loader.AssemblyLoadContext]::Default)){return [pscustomobject]@{category='wrong-alc';value=$null}}
  return [pscustomobject]@{category='ok';value=$a}
}
function PlainFixedPath([string]$p,[bool]$dir){
  NeedBcl ($p -and $p.Length -le 512 -and [IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p)
  $root=[IO.Path]::GetPathRoot($p);NeedBcl ($root -cmatch '\A[A-Z]:\\\z')
  $ra=[IO.File]::GetAttributes($root);NeedBcl (($ra -band [IO.FileAttributes]::Directory) -and -not ($ra -band [IO.FileAttributes]::ReparsePoint))
  if($p -ceq $root){NeedBcl $dir;return}
  $parts=$p.Substring($root.Length).Split([char]92);$current=$root
  for($i=0;$i -lt $parts.Length;$i++){
    $leaf=$parts[$i];NeedBcl ($leaf -and $leaf -cnotin @('.','..') -and $leaf -notmatch '[~:*?"<>|]' -and -not $leaf.EndsWith('.') -and -not $leaf.EndsWith(' '))
    $current=[IO.Path]::Combine($current,$leaf);$a=[IO.File]::GetAttributes($current)
    NeedBcl (-not ($a -band [IO.FileAttributes]::ReparsePoint) -and (($a -band [IO.FileAttributes]::Directory) -ne 0) -eq ($i -lt $parts.Length-1 -or $dir))
  }
}
function LiveFixed{NeedBcl ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
function TrustedFixedSid([string]$sid){return ($sid -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))}
function FixedStockFacts([string]$p,[bool]$dir,[bool]$drive=$false){
  LiveFixed;PlainFixedPath $p $dir
  $i=if($dir){[IO.DirectoryInfo]::new($p)}else{[IO.FileInfo]::new($p)}
  $i.Refresh();NeedBcl ($i.Exists -and $i.FullName -ceq $p -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint))
  $acl=[IO.FileSystemAclExtensions]::GetAccessControl($i)
  NeedBcl (TrustedFixedSid ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value))
  $rights=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  if(-not $drive){$rights=$rights -bor [Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete}
  foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $rights) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){NeedBcl (TrustedFixedSid $r.IdentityReference.Value)}
  }
  $size=if($dir){0}else{$i.Length};NeedBcl ($dir -or ($size -gt 0 -and $size -le 134217728))
  return [pscustomobject]@{path=$p;dir=$dir;bytes=[long]$size;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;attrs=$i.Attributes;acl=$acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access -bor [Security.AccessControl.AccessControlSections]::Owner -bor [Security.AccessControl.AccessControlSections]::Group)}
}
function FixedFactsEqual($a,$b){return ($a.path -ceq $b.path -and $a.dir -eq $b.dir -and $a.bytes -eq $b.bytes -and $a.created -eq $b.created -and $a.written -eq $b.written -and $a.attrs -eq $b.attrs -and $a.acl -ceq $b.acl)}
function FixedRootFacts{
  $items=[Collections.Generic.List[object]]::new()
  foreach($p in @('C:\','C:\Program Files','C:\Program Files\PowerShell','C:\Program Files\PowerShell\7')){
    $items.Add((FixedStockFacts $p $true ($p -ceq 'C:\')))
  }
  return ,$items.ToArray()
}
function RecheckFixedRoots{
  $now=FixedRootFacts;NeedBcl ($now.Count -eq 4 -and $co.roots.Count -eq 4)
  for($i=0;$i -lt 4;$i++){NeedBcl (FixedFactsEqual $now[$i] $co.roots[$i])}
  NeedBcl ([Environment]::ProcessPath -ceq $selected)
}
function GetFixedNamedMapRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Collections.Specialized')
}
function SameAssemblySet($before,$after){
  NeedBcl ($before.Length -gt 0 -and $before.Length -eq $after.Length -and $after.Length -le 512)
  foreach($one in $before){$count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  foreach($one in $after){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
}
function FixedHashHeld($r){
  LiveFixed;NeedBcl ($null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and
    $r.stream.Length -eq $r.facts.bytes -and $r.facts.bytes -gt 0 -and $r.facts.bytes -le 134217728 -and -not $co.hashPending -and $null -eq $co.hash)
  $co.hashPending=$true;$r.stream.Position=0
  $co.hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $buf=[byte[]]::new(65536);$at=0L
  while($at -lt $r.facts.bytes){LiveFixed;$n=$r.stream.Read($buf,0,[int][Math]::Min($buf.Length,$r.facts.bytes-$at));NeedBcl ($n -gt 0 -and $at -le $r.facts.bytes-$n);$co.hash.AppendData($buf,0,$n);$at+=$n}
  NeedBcl ($r.stream.ReadByte() -eq -1 -and $r.stream.Length -eq $r.facts.bytes)
  $sha=[Convert]::ToHexString($co.hash.GetHashAndReset()).ToLowerInvariant();NeedBcl ($sha -cmatch '\A[a-f0-9]{64}\z')
  $co.hash.Dispose();$co.hash=$null;$co.hashPending=$false
  return $sha
}
function HoldFixedMapRole([int]$index){
  RecheckFixedRoots;NeedBcl (-not $co.pending -and -not $co.hashPending -and $co.held.Count -eq $index -and $index -ge 0 -and $index -lt 3)
  $p=$base+'\'+$mapNames[$index]+'.dll';$facts=FixedStockFacts $p $false
  NeedBcl ($co.total -le 402653184-$facts.bytes)
  $r=[pscustomobject]@{facts=$facts;stream=$null;handle=$null;sha=$null}
  $co.pending=$true;$co.held.Add($r);RecheckFixedRoots
  $r.stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$r.handle=$r.stream.SafeFileHandle
  $r.sha=FixedHashHeld $r;NeedBcl (FixedFactsEqual $facts (FixedStockFacts $p $false));RecheckFixedRoots
  $co.total+=$facts.bytes;$co.pending=$false
}
function RecheckFixedMapRole([int]$index){
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.temp -and $co.held.Count -eq 3 -and $index -ge 0 -and $index -lt 3)
  $r=$co.held[$index];NeedBcl ($r.facts.path -ceq ($base+'\'+$mapNames[$index]+'.dll'))
  LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  NeedBcl ((FixedHashHeld $r) -ceq $r.sha)
  $co.pending=$true;$co.temp=[pscustomobject]@{facts=$r.facts;stream=$null;handle=$null;sha=$null};RecheckFixedRoots
  $co.temp.stream=[IO.File]::Open($r.facts.path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$co.temp.handle=$co.temp.stream.SafeFileHandle
  NeedBcl ((FixedHashHeld $co.temp) -ceq $r.sha)
  NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
  $co.temp.stream.Dispose();NeedBcl ($co.temp.handle.IsClosed);$co.temp=$null
  RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));$co.pending=$false
}
function CloseFixedMapRole([int]$index){
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.temp -and $co.held.Count -eq ($index+1) -and $index -ge 0 -and $index -lt 3)
  $r=$co.held[$index];NeedBcl ($r.facts.path -ceq ($base+'\'+$mapNames[$index]+'.dll') -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
  $co.pending=$true;LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  RecheckFixedRoots;$r.stream.Dispose();NeedBcl ($r.handle.IsClosed)
  LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
  $co.held.RemoveAt($index);$co.pending=$false
}
function FormatFixedMapReceipt([object[]]$rows,[string]$shape){
  NeedBcl ($rows.Length -eq 3 -and $shape -cin @('exact-lower','exact-upper-extension'))
  $out=[Collections.Generic.List[string]]::new();$total=0L
  for($i=0;$i -lt 3;$i++){
    $r=$rows[$i];NeedBcl ($r.bytes -is [long] -and $r.bytes -gt 0 -and $r.bytes -le 134217728 -and $total -le 402653184-$r.bytes -and $r.sha -cmatch '\A[a-f0-9]{64}\z')
    $total+=$r.bytes;$out.Add(([string]($i+1)+':'+$r.bytes+':'+$r.sha))
  }
  return ('HUB_GETTER_BCL_MAP_NAMED_CUSTODY_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' roles='+($out -join ',')+
    ' directRolesAll=true specializedProvider=ok assemblySetStable=true namedRead=true namedAcl=true heldFreshHash=true managedRetired=true physicalId=false loadedImage=false signature=false typeLookup=false import=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false')
}
$phase='context';$co=[pscustomobject]@{pending=$false;hashPending=$false;hash=$null;temp=$null;held=[Collections.Generic.List[object]]::new();total=0L;roots=$null}
try{
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  AssertBclObservationContext $wrapperPath $selected
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=GetFixedBclRoles;NeedBcl ($fixedAssemblies.Length -eq 10)
  $mapNames=GetFixedNamedMapRoles;NeedBcl ($mapNames.Length -eq 3)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($name in $fixedAssemblies){
    $fact=FixedAssemblyMetadata $before $name $base;NeedBcl ($fact.category -ceq 'ok');$known.Add($fact.value)
  }
  $provider=FixedAssemblyMetadata $before 'System.Collections.Specialized' $base;NeedBcl ($provider.category -ceq 'ok')
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*90)
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='stock-roots';$co.roots=FixedRootFacts;RecheckFixedRoots
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  for($i=0;$i -lt 3;$i++){
    $phase='hold-'+($i+1);HoldFixedMapRole $i
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  $out=[Collections.Generic.List[object]]::new()
  for($i=0;$i -lt 3;$i++){
    $phase='recheck-'+($i+1);RecheckFixedMapRole $i
    $out.Add([pscustomobject]@{bytes=$co.held[$i].facts.bytes;sha=$co.held[$i].sha})
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies();SameAssemblySet $before $after
  for($i=0;$i -lt 10;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base
    NeedBcl ($fact.category -ceq 'ok' -and [object]::ReferenceEquals($fact.value,$known[$i]))
  }
  $again=FixedAssemblyMetadata $after 'System.Collections.Specialized' $base
  NeedBcl ($again.category -ceq 'ok' -and [object]::ReferenceEquals($again.value,$provider.value))
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  for($i=2;$i -ge 0;$i--){
    $phase='retire-'+($i+1);CloseFixedMapRole $i
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.hash -and $null -eq $co.temp -and $co.held.Count -eq 0)
  RecheckFixedRoots;AssertBclObservationContext $wrapperPath $selected
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='receipt';[Console]::WriteLine((FormatFixedMapReceipt ($out.ToArray()) $shape));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|stock-roots|hold-[1-3]|recheck-[1-3]|assembly-readback|retire-[1-3]|receipt)\z'){$phase='context'}
  # Never force cleanup or attest retirement on uncertain acquisition/closure. Owner remains rooted until natural host exit.
  $parked=($co.pending -or $co.hashPending -or $null -ne $co.hash -or $null -ne $co.temp -or $co.held.Count -gt 0)
  [Console]::WriteLine('HUB_GETTER_BCL_MAP_NAMED_CUSTODY_REFUSED phase='+$phase+' parked='+$parked.ToString().ToLowerInvariant()+' qualification=false typeLookup=false import=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
