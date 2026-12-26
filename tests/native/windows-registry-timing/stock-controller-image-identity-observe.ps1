# Dormant, isolated named-file identity observation only. No broader controller acceptance.
param([Parameter(Mandatory=$true)][string]$WrapperPath)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$PSModuleAutoLoadingPreference='None'
$ownerControllerImageIdentityObservationApproved=$true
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
function ManagedClosure([string]$base){
  $rows=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $assemblies=[AppDomain]::CurrentDomain.GetAssemblies();Need ($assemblies.Length -le 512)
  $dynamic=0;$foreign=0;$total=[long]0
  foreach($a in $assemblies){
    if($a.IsDynamic){$dynamic++;continue}
    $path=$a.Location
    if(-not $path -or -not $path.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase)){$foreign++;continue}
    $rel=RelativeUnder $path $base
    if($rows.ContainsKey($rel)){continue}
    $file=ReadBounded $path 268435456
    Need ($total -le 536870912-$file.bytes);$total+=$file.bytes
    $rows.Add($rel,$file)
  }
  return [pscustomobject]@{count=$assemblies.Length;files=$rows.Count;dynamic=$dynamic;foreign=$foreign;digest=(SetDigest $rows 'HUB-CONTROLLER-MANAGED-V1')}
}
function ModuleClosure([string]$base){
  # Core cmdlet available in the initial session; do not import modules.
  $mods=@(Microsoft.PowerShell.Core\Get-Module);Need ($mods.Count -le 64)
  $rows=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $foreign=0;$total=[long]0
  foreach($m in $mods){
    if($m.Name -ceq 'Microsoft.PowerShell.Core' -and -not $m.Path){continue}
    $directUtility=($m.Name -ceq 'Microsoft.PowerShell.Commands.Utility' -and $m.Path -ceq [IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll'))
    if((-not $directUtility -and $m.Name -cnotin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Management','Microsoft.PowerShell.Security','Microsoft.PowerShell.Core')) -or
       -not $m.Path -or -not $m.Path.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase)){$foreign++;continue}
    $rel=RelativeUnder $m.Path $base
    if($rows.ContainsKey($rel)){continue}
    $file=ReadBounded $m.Path 268435456
    Need ($total -le 536870912-$file.bytes);$total+=$file.bytes
    $rows.Add($rel,$file)
  }
  return [pscustomobject]@{count=$mods.Count;files=$rows.Count;foreign=$foreign;digest=(SetDigest $rows 'HUB-CONTROLLER-MODULES-V1')}
}
function ObserveCount([string]$name,[string]$module,[string]$base){
  # ListImported prevents implicit command discovery/autoload; no import,
  # profile or arbitrary user function may be invoked.
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name $name -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){return [pscustomobject]@{available=$false;count=0}}
  Need ($cmd.Count -eq 1)
  $assembly=$cmd[0].ImplementingType.Assembly
  Need ($null -ne $assembly -and -not $assembly.IsDynamic -and $assembly.Location -and
    $assembly.Location.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase))
  $directUtility=($module -ceq 'Microsoft.PowerShell.Utility' -and $cmd[0].ModuleName -ceq 'Microsoft.PowerShell.Commands.Utility' -and
    $assembly.Location -ceq [IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll') -and [object]::ReferenceEquals($assembly,$provider))
  Need ($cmd[0].ModuleName -ceq $module -or $directUtility)
  $null=ReadBounded $assembly.Location 268435456
  $counter=[pscustomobject]@{count=0}
  & ($cmd[0]) | Microsoft.PowerShell.Core\ForEach-Object {Need ($counter.count -lt 64);$counter.count++}
  return [pscustomobject]@{available=$true;count=$counter.count}
}
$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$budget=[pscustomobject]@{total=[long]0}
$holder=$null;$phase='context'
try{
  Need ($ownerControllerImageIdentityObservationApproved)
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and
    $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and
    $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and
    [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8)
  $phase='argv-home'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $phase='argv-upper'
  $exe=[IO.Path]::Combine($base,'pwsh.exe');$upper=[IO.Path]::Combine($base,'pwsh.EXE')
  Need ([Environment]::ProcessPath -ceq $upper)
  $phase='argv'
  $argv=[Environment]::GetCommandLineArgs();Need ($argv.Length -eq 6)
  $entry=[Reflection.Assembly]::GetEntryAssembly();$entryPath=[IO.Path]::Combine($base,'pwsh.dll')
  Need ($null -ne $entry -and -not $entry.IsDynamic -and $entry.Location -ceq $entryPath)
  Need ($argv[0] -cin @($entryPath,$exe,$upper) -and $argv[1] -ceq '-NoLogo' -and $argv[2] -ceq '-NoProfile' -and $argv[3] -ceq '-NonInteractive' -and $argv[4] -ceq '-File' -and $argv[5] -ceq $WrapperPath)
  Need ([IO.Path]::GetDirectoryName($WrapperPath) -ceq $env:RUNNER_TEMP -and [IO.Path]::GetFileName($WrapperPath) -cmatch '\A[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.ps1\z')
  $phase='wrapper'
  $bodyPath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','stock-controller-image-identity-shell-body.ps1')
  $body=ReadBounded $bodyPath 65536 $true;$wrapper=ReadBounded $WrapperPath 65536 $true
  $utf=[Text.UTF8Encoding]::new($false,$true);$bodyText=$utf.GetString($body.raw)
  Need (-not $bodyText.EndsWith([char]10) -and -not $bodyText.Contains([char]13))
  # Official Runner PowerShell fixup and Windows CRLF normalization for exact
  # YAML run: |- body. Refuse any alternative encoding or wrapper shape.
  $lf=[char]10;$crlf=[string][char]13+[char]10
  $expectedText=('$ErrorActionPreference = ''stop'''+$lf+$bodyText+$lf+'if ((Test-Path -LiteralPath variable:\LASTEXITCODE)) { exit $LASTEXITCODE }').Replace([string]$lf,$crlf)
  $expected=$utf.GetBytes($expectedText)
  Need ($wrapper.bytes -eq $expected.Length -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($expected)).ToLowerInvariant() -ceq $wrapper.sha)
  $phase='source'
  $sourcePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','HubStockControllerImageIdentity.cs')
  $helper=ReadBounded $sourcePath 65536 $true
  Need ($helper.bytes -eq 8834 -and $helper.sha -ceq '193cf0e6352eb28edcc7c402ecc6aabbf25106959fe734bb9e7ea869d23e9d69')
  $sourceText=$utf.GetString($helper.raw)
  Need ([Regex]::Matches($sourceText,'(?m)^\s*static readonly bool ImageIdentityObservationApproved=true;$').Count -eq 1)
  $phase='compiler-hold'
  $fixed=@('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')
  foreach($name in $fixed){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-CONTROLLER-IMAGE-COMPILER-V1'
  $phase='compiler-provider'
  Need ([object].Assembly.Location -ceq [IO.Path]::Combine($base,'System.Private.CoreLib.dll') -and [psobject].Assembly.Location -ceq [IO.Path]::Combine($base,'System.Management.Automation.dll'))
  $utilityPath=[IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll')
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){
    # Explicit stock binary module path only; no discovery or profile.
    $mod=@(Microsoft.PowerShell.Core\Import-Module -Name $utilityPath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
    Need ($mod.Count -eq 1 -and $mod[0].Path -ceq $utilityPath)
    $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  }
  Need ($cmd.Count -eq 1 -and $cmd[0].ModuleName -cin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Commands.Utility') -and
    $cmd[0].ImplementingType.FullName -ceq 'Microsoft.PowerShell.Commands.AddTypeCommand' -and $cmd[0].ImplementingType.Assembly.Location -ceq $utilityPath)
  $provider=LoadedName 'Microsoft.PowerShell.Commands.Utility' $utilityPath
  Need ([object]::ReferenceEquals($provider,$cmd[0].ImplementingType.Assembly))
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  foreach($a in $before){Need ($null -eq $a.GetType('HubStockControllerImageIdentity',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='compiler-memory'
  $types=@(& ($cmd[0]) -TypeDefinition $sourceText -Language CSharp -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 1 -and $types.Count -le 4)
  $root=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubStockControllerImageIdentity'){Need ($null -eq $root);$root=$t}}
  Need ($null -ne $root -and $root.IsPublic -and $root.IsSealed -and -not $root.Assembly.IsDynamic -and -not $root.Assembly.Location -and
    [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($root.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$root.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$root.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='named-identity'
  $holder=[Activator]::CreateInstance($root)
  $holder.Observe();Need ($holder.Observed)
  $phase='host-readback'
  $hostImage=ReadBounded $exe 268435456
  $holder.VerifyBoundHost($hostImage.bytes,$hostImage.sha)
  $phase='ambient-host'
  $version=$PSVersionTable.PSVersion.ToString();Need ($version -cmatch '\A[0-9]+\.[0-9]+\.[0-9]+(?:\.[0-9]+)?\z')
  Need ($PSModuleAutoLoadingPreference -ceq 'None')
  $default=[System.Management.Automation.Runspaces.Runspace]::DefaultRunspace
  Need ($null -ne $default -and $default.RunspaceStateInfo.State -eq [System.Management.Automation.Runspaces.RunspaceState]::Opened)
  $phase='ambient-baseline'
  $beforeModules=ModuleClosure $base;$beforeManaged=ManagedClosure $base
  # Only observe imported stock cmdlets; absence and instability are evidence, not a pass.
  $phase='ambient-runspaces'
  $runspaces=ObserveCount 'Get-Runspace' 'Microsoft.PowerShell.Utility' $base
  $phase='ambient-jobs'
  $jobs=ObserveCount 'Get-Job' 'Microsoft.PowerShell.Core' $base
  $phase='ambient-subscribers'
  $subscribers=ObserveCount 'Get-EventSubscriber' 'Microsoft.PowerShell.Utility' $base
  $phase='ambient-events'
  $events=ObserveCount 'Get-Event' 'Microsoft.PowerShell.Utility' $base
  $phase='ambient-readback'
  $afterModules=ModuleClosure $base;$afterManaged=ManagedClosure $base
  $stable=($beforeModules.count -eq $afterModules.count -and $beforeModules.files -eq $afterModules.files -and $beforeModules.foreign -eq $afterModules.foreign -and $beforeModules.digest -ceq $afterModules.digest -and
    $beforeManaged.count -eq $afterManaged.count -and $beforeManaged.files -eq $afterManaged.files -and $beforeManaged.dynamic -eq $afterManaged.dynamic -and $beforeManaged.foreign -eq $afterManaged.foreign -and $beforeManaged.digest -ceq $afterManaged.digest)
  Need ($PSModuleAutoLoadingPreference -ceq 'None')
  $finalHost=ReadBounded $exe 268435456
  Need ($finalHost.bytes -eq $hostImage.bytes -and $finalHost.sha -ceq $hostImage.sha)
  $holder.VerifyBoundHost($finalHost.bytes,$finalHost.sha)
  $phase='final-readback'
  $helperAgain=ReadBounded $sourcePath 65536
  $wrapperAgain=ReadBounded $WrapperPath 65536
  Need ($helperAgain.bytes -eq $helper.bytes -and $helperAgain.sha -ceq $helper.sha -and $wrapperAgain.bytes -eq $wrapper.bytes -and $wrapperAgain.sha -ceq $wrapper.sha -and $PSModuleAutoLoadingPreference -ceq 'None')
  RecheckHeld $refMap $refDir
  Need ((SetDigest $held 'HUB-CONTROLLER-IMAGE-COMPILER-V1') -ceq $compilerDigest)
  $phase='normal-close'
  $holder.CloseAfterObservation();Need (-not $holder.Observed);$holder=$null
  foreach($x in $held.Values){$x.stream.Dispose()};$held.Clear()
  [Console]::WriteLine('HUB_STOCK_CONTROLLER_HELD_READONLY_OBSERVED exactNamedIdentity=true version='+$version+' hostBytes='+$hostImage.bytes+' hostSHA='+$hostImage.sha+' wrapperSHA='+$wrapper.sha+
    ' compilerSHA='+$compilerDigest+' refCount='+$refMap.Count+
    ' managedCount='+$afterManaged.count+' managedFiles='+$afterManaged.files+' managedDynamic='+$afterManaged.dynamic+' managedForeign='+$afterManaged.foreign+' managedSHA='+$afterManaged.digest+
    ' modules='+$afterModules.count+' moduleFiles='+$afterModules.files+' moduleForeign='+$afterModules.foreign+' moduleSHA='+$afterModules.digest+
    ' runspacesAvailable='+[int]$runspaces.available+' runspaces='+$runspaces.count+' jobsAvailable='+[int]$jobs.available+' jobs='+$jobs.count+
    ' subscribersAvailable='+[int]$subscribers.available+' subscribers='+$subscribers.count+' eventsAvailable='+[int]$events.available+' events='+$events.count+
    ' argv0Managed='+[int]($argv[0] -ceq $entryPath)+' snapshotStable='+[int]$stable+' signedHost=false loadedImage=false nativeClosure=false exclusive=false nativeJob=false stock=false release=false')
}catch{
  if($null -ne $holder){try{$holder.CloseRefused()}catch{}}
  foreach($x in $held.Values){try{$x.stream.Dispose()}catch{}}
  [Console]::WriteLine('HUB_STOCK_CONTROLLER_HELD_READONLY_REFUSED phase='+$phase);exit 1
}
