# Four fixed stock compiler ancestry roots metadata/ACL only. No compiler files, PE parsing, fixture execution, type/ref discovery/import/native/compile/key or product operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerStageZeroCompilerNamedPeApproved=$false
$ownerStageZeroCompilerPePureApproved=$false
$ownerStageZeroCompilerNamedCustodyApproved=$false
$ownerStageZeroCompilerStockRootsApproved=$true
if($ownerStageZeroCompilerNamedPeApproved -or $ownerStageZeroCompilerPePureApproved -or $ownerStageZeroCompilerNamedCustodyApproved -or -not $ownerStageZeroCompilerStockRootsApproved){[Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_STOCK_ROOTS_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl','System.Security.AccessControl','System.Security.Principal.Windows')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-stock-stage-zero-compiler-stock-roots-phases-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-stock-stage-zero-compiler-named-pe.yml@'+$env:GITHUB_REF))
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
  $script:rootCheckpoint='path-canonical';NeedBcl ($p -and $p.Length -le 512 -and [IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p)
  $script:rootCheckpoint='drive-root';$root=[IO.Path]::GetPathRoot($p);NeedBcl ($root -cmatch '\A[A-Z]:\\\z')
  $script:componentOrdinal=0;$script:rootCheckpoint='root-attrs';$ra=[IO.File]::GetAttributes($root);NeedBcl (($ra -band [IO.FileAttributes]::Directory) -and -not ($ra -band [IO.FileAttributes]::ReparsePoint))
  if($p -ceq $root){NeedBcl $dir;return}
  $parts=$p.Substring($root.Length).Split([char]92);$current=$root
  for($i=0;$i -lt $parts.Length;$i++){
    $script:componentOrdinal=$i+1;$script:rootCheckpoint='component-grammar';$leaf=$parts[$i];NeedBcl ($leaf -and $leaf -cnotin @('.','..') -and $leaf -notmatch '[~:*?"<>|]' -and -not $leaf.EndsWith('.') -and -not $leaf.EndsWith(' '))
    $script:rootCheckpoint='component-attrs';$current=[IO.Path]::Combine($current,$leaf);$a=[IO.File]::GetAttributes($current)
    NeedBcl (-not ($a -band [IO.FileAttributes]::ReparsePoint) -and (($a -band [IO.FileAttributes]::Directory) -ne 0) -eq ($i -lt $parts.Length-1 -or $dir))
  }
}
function LiveFixed{NeedBcl ([Diagnostics.Stopwatch]::GetTimestamp() -lt $(if($co.retiring){$retireUntil}else{$workUntil}))}
function TrustedFixedSid([string]$sid){return ($sid -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))}
function FixedStockFacts([string]$p,[bool]$dir,[bool]$drive=$false){
  $script:rootCheckpoint='before-root-set';AssertFixedStable;$script:rootCheckpoint='live';LiveFixed;PlainFixedPath $p $dir
  NeedBcl $dir;$script:rootCheckpoint='item-refresh';$i=[IO.DirectoryInfo]::new($p)
  $i.Refresh();$script:rootCheckpoint='item-facts';NeedBcl ($i.Exists -and $i.FullName -ceq $p -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint))
  $script:rootCheckpoint='acl-get';$acl=[IO.FileSystemAclExtensions]::GetAccessControl($i)
  $script:rootCheckpoint='acl-owner';NeedBcl (TrustedFixedSid ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value))
  $script:rootCheckpoint='acl-rights';$rights=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  if(-not $drive){$rights=$rights -bor [Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete}
  $script:rootCheckpoint='acl-rules-get';foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    $script:rootCheckpoint='acl-rule';if($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $rights) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){NeedBcl (TrustedFixedSid $r.IdentityReference.Value)}
  }
  $script:rootCheckpoint='named-facts';$size=0;NeedBcl $dir
  $fact=[pscustomobject]@{path=$p;dir=$dir;bytes=[long]$size;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;attrs=$i.Attributes;acl=$acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access -bor [Security.AccessControl.AccessControlSections]::Owner -bor [Security.AccessControl.AccessControlSections]::Group)}
  $script:rootCheckpoint='after-root-set';AssertFixedStable;return $fact
}
function FixedFactsEqual($a,$b){return ($a.path -ceq $b.path -and $a.dir -eq $b.dir -and $a.bytes -eq $b.bytes -and $a.created -eq $b.created -and $a.written -eq $b.written -and $a.attrs -eq $b.attrs -and $a.acl -ceq $b.acl)}
function FixedRootFacts{
  $script:rootCheckpoint='root-array';$items=[Collections.Generic.List[object]]::new()
  foreach($p in @('C:\','C:\Program Files','C:\Program Files\PowerShell','C:\Program Files\PowerShell\7')){
    $script:rootOrdinal=$items.Count+1;$script:componentOrdinal=0;$items.Add((FixedStockFacts $p $true ($p -ceq 'C:\')))
  }
  $script:rootCheckpoint='root-array';return ,$items.ToArray()
}
function RecheckFixedRoots{
  $now=FixedRootFacts;$script:rootCheckpoint='comparison-count';NeedBcl ($now.Count -eq 4 -and $co.roots.Count -eq 4)
  for($i=0;$i -lt 4;$i++){$script:rootOrdinal=$i+1;$script:rootCheckpoint='compare-facts';NeedBcl (FixedFactsEqual $now[$i] $co.roots[$i])}
  $script:rootOrdinal=0;$script:componentOrdinal=0;$script:rootCheckpoint='process-path';NeedBcl ([Environment]::ProcessPath -ceq $selected)
}
function GetFixedNamedMapRoles{
  return ,@('Microsoft.CodeAnalysis','Microsoft.CodeAnalysis.CSharp','System.Reflection.Metadata','System.Collections.Immutable')
}
function SameAssemblySet($before,$after){
  $script:setStage='before';NeedBcl ($before.Length -gt 0)
  $script:setStage='count';$script:countDirection='none'
  if($after.Length -gt 512){$script:countDirection='overcap'}elseif($after.Length -gt $before.Length){$script:countDirection='expanded'}elseif($after.Length -lt $before.Length){$script:countDirection='contracted'}
  NeedBcl ($before.Length -eq $after.Length)
  $script:setStage='cap';NeedBcl ($after.Length -le 512)
  $script:setStage='before-reference';foreach($one in $before){$count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  $script:setStage='after-reference';foreach($one in $after){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  $script:setStage='none'
}
function AssertFixedStable{
  $script:setStage='live-before';LiveFixed;$script:setStage='snapshot';SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies());$script:setStage='live-after';LiveFixed;$script:setStage='none'
}
$script:rootPass='none';$script:rootOrdinal=0;$script:componentOrdinal=0;$script:rootCheckpoint='context';$script:setStage='none';$script:countDirection='none'
$phase='context';$co=[pscustomobject]@{roots=$null;retiring=$false}
try{
  $origin=[Diagnostics.Stopwatch]::GetTimestamp();$workUntil=$origin+[long]([Diagnostics.Stopwatch]::Frequency*120);$retireUntil=$origin+[long]([Diagnostics.Stopwatch]::Frequency*150)
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  LiveFixed;AssertBclObservationContext $wrapperPath $selected
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=GetFixedBclRoles;NeedBcl ($fixedAssemblies.Length -eq 6)
  $mapNames=GetFixedNamedMapRoles;NeedBcl ($mapNames.Length -eq 4)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($name in $fixedAssemblies){
    $fact=FixedAssemblyMetadata $before $name $base;NeedBcl ($fact.category -ceq 'ok');$known.Add($fact.value)
  }
  foreach($name in $mapNames){NeedBcl ((FixedAssemblyMetadata $before $name $base).category -ceq 'absent')}
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  AssertFixedStable
  $phase='stock-roots';$script:rootPass='first';$co.roots=FixedRootFacts
  $script:rootPass='recheck';RecheckFixedRoots
  $script:rootPass='final';$script:rootOrdinal=0;$script:componentOrdinal=0;$script:rootCheckpoint='final-set';AssertFixedStable
  $script:rootCheckpoint='receipt'
  [Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_STOCK_ROOTS_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' roots=4 exactParity=true compilerAbsent=true assemblySetStable=true rootMetadata=true namedRead=false physicalId=false envelope=false pure=false qualification=false publisher=false assemblyIdentity=false references=false typeLookup=false import=false load=false native=false compile=false providerAdmitted=false codeAdmission=false release=false');exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|stock-roots)\z'){$phase='context'}
  $pass=$script:rootPass;if($pass -cnotin @('none','first','recheck','final')){$pass='none'}
  $ordinal=$script:rootOrdinal;if($ordinal -lt 0 -or $ordinal -gt 4){$ordinal=0}
  $component=$script:componentOrdinal;if($component -lt 0 -or $component -gt 3){$component=0}
  $cp=$script:rootCheckpoint;if($cp -cnotmatch '\A(?:context|before-root-set|live|path-canonical|drive-root|root-attrs|component-grammar|component-attrs|item-refresh|item-facts|acl-get|acl-owner|acl-rights|acl-rules-get|acl-rule|named-facts|after-root-set|root-array|comparison-count|compare-facts|process-path|final-set|receipt)\z'){$cp='context'}
  $ss=$script:setStage;if($ss -cnotin @('none','live-before','snapshot','before','count','cap','before-reference','after-reference','live-after')){$ss='none'}
  $direction=$script:countDirection;if($direction -cnotin @('none','expanded','contracted','overcap')){$direction='none'}
  $category=if($_.Exception.Message -ceq 'bcl-loaded-observation-refused'){'need'}else{'other'}
  [Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_STOCK_ROOTS_REFUSED phase='+$phase+' pass='+$pass+' ordinal='+$ordinal+' component='+$component+' checkpoint='+$cp+' setStage='+$ss+' countDirection='+$direction+' category='+$category+' qualification=false namedRead=false envelope=false pure=false publisher=false assemblyIdentity=false references=false typeLookup=false import=false load=false native=false compile=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
