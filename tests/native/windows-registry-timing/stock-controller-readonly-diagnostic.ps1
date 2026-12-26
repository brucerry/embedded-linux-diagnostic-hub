# Read-only hosted dedicated-controller observation. This is not native
# exclusivity, signed host provenance, or stock qualification.
param([Parameter(Mandatory=$true)][string]$WrapperPath)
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
    if($m.Name -cnotin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Management','Microsoft.PowerShell.Security','Microsoft.PowerShell.Core') -or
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
  Need ($cmd.Count -eq 1 -and $cmd[0].ModuleName -ceq $module)
  $assembly=$cmd[0].ImplementingType.Assembly
  Need ($null -ne $assembly -and -not $assembly.IsDynamic -and $assembly.Location -and
    $assembly.Location.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase))
  $null=ReadBounded $assembly.Location 268435456
  $rows=@(& $cmd[0]);Need ($rows.Count -le 64)
  return [pscustomobject]@{available=$true;count=$rows.Count}
}
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and
    $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and
    $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and
    [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8)
  $phase='argv-home'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $phase='argv-process-read'
  $exe=[IO.Path]::Combine($base,'pwsh.exe');$actualProcessPath=[Environment]::ProcessPath
  if([string]::IsNullOrEmpty($actualProcessPath)){$phase='argv-process-empty'}
  elseif($actualProcessPath -ceq $exe){$phase='argv-process-exact'}
  elseif($actualProcessPath -ceq [IO.Path]::Combine($base,'pwsh.EXE')){$phase='argv-process-upper-extension'}
  elseif([string]::Equals($actualProcessPath,$exe,[StringComparison]::OrdinalIgnoreCase)){$phase='argv-process-case-only'}
  else{$phase='argv-process-other'}
  # Classification only, not permission to accept any alternate path.
  Need ($actualProcessPath -ceq $exe)
  $phase='argv-count'
  $argv=[Environment]::GetCommandLineArgs();Need ($argv.Length -eq 6)
  $phase='argv-zero'
  $argv0Managed=$false
  if([IO.Path]::GetFullPath($argv[0]) -cne $exe){
    # .NET apphost may expose the managed entry assembly path at argv[0].
    # Keep ProcessPath exact and require the exact absolute entry DLL, not aliases.
    $entry=[Reflection.Assembly]::GetEntryAssembly();$entryPath=[IO.Path]::Combine($base,'pwsh.dll')
    Need ($null -ne $entry -and -not $entry.IsDynamic -and $entry.Location -ceq $entryPath -and $argv[0] -ceq $entryPath)
    $argv0Managed=$true
  }
  $phase='argv-flags'
  Need ($argv[1] -ceq '-NoLogo' -and $argv[2] -ceq '-NoProfile' -and $argv[3] -ceq '-NonInteractive' -and $argv[4] -ceq '-File')
  $phase='argv-wrapper'
  Need ($argv[5] -ceq $WrapperPath)
  $phase='argv-temp'
  Need ([IO.Path]::GetDirectoryName($WrapperPath) -ceq $env:RUNNER_TEMP -and [IO.Path]::GetFileName($WrapperPath) -cmatch '\A[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.ps1\z')
  $phase='wrapper'
  $bodyPath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','stock-controller-shell-body.ps1')
  $body=ReadBounded $bodyPath 65536 $true;$wrapper=ReadBounded $WrapperPath 65536 $true
  $utf=[Text.UTF8Encoding]::new($false,$true);$bodyText=$utf.GetString($body.raw)
  Need (-not $bodyText.EndsWith([char]10) -and -not $bodyText.Contains([char]13))
  # Official Runner PowerShell fixup and Windows CRLF normalization for exact
  # YAML run: |- body. Refuse any alternative encoding or wrapper shape.
  $lf=[char]10;$crlf=[string][char]13+[char]10
  $expectedText=('$ErrorActionPreference = ''stop'''+$lf+$bodyText+$lf+'if ((Test-Path -LiteralPath variable:\LASTEXITCODE)) { exit $LASTEXITCODE }').Replace([string]$lf,$crlf)
  $expected=$utf.GetBytes($expectedText)
  Need ($wrapper.bytes -eq $expected.Length -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($expected)).ToLowerInvariant() -ceq $wrapper.sha)
  $phase='host'
  $hostImage=ReadBounded $exe 268435456
  $version=$PSVersionTable.PSVersion.ToString();Need ($version -cmatch '\A[0-9]+\.[0-9]+\.[0-9]+(?:\.[0-9]+)?\z')
  Need ($PSModuleAutoLoadingPreference -ceq 'None')
  $phase='ambient'
  $default=[System.Management.Automation.Runspaces.Runspace]::DefaultRunspace
  Need ($null -ne $default -and $default.RunspaceStateInfo.State -eq [System.Management.Automation.Runspaces.RunspaceState]::Opened)
  # Only observe imported stock cmdlets; missing observations remain missing.
  $beforeModules=ModuleClosure $base;$beforeManaged=ManagedClosure $base
  $runspaces=ObserveCount 'Get-Runspace' 'Microsoft.PowerShell.Utility' $base
  $jobs=ObserveCount 'Get-Job' 'Microsoft.PowerShell.Core' $base
  $subscribers=ObserveCount 'Get-EventSubscriber' 'Microsoft.PowerShell.Utility' $base
  $events=ObserveCount 'Get-Event' 'Microsoft.PowerShell.Utility' $base
  $afterModules=ModuleClosure $base;$afterManaged=ManagedClosure $base
  $stable=($beforeModules.count -eq $afterModules.count -and $beforeModules.files -eq $afterModules.files -and $beforeModules.foreign -eq $afterModules.foreign -and $beforeModules.digest -ceq $afterModules.digest -and
    $beforeManaged.count -eq $afterManaged.count -and $beforeManaged.files -eq $afterManaged.files -and $beforeManaged.dynamic -eq $afterManaged.dynamic -and $beforeManaged.foreign -eq $afterManaged.foreign -and $beforeManaged.digest -ceq $afterManaged.digest)
  Need ($PSModuleAutoLoadingPreference -ceq 'None')
  $phase='readback'
  $finalHost=ReadBounded $exe 268435456;$finalWrapper=ReadBounded $WrapperPath 65536
  Need ($finalHost.bytes -eq $hostImage.bytes -and $finalHost.sha -ceq $hostImage.sha -and $finalWrapper.bytes -eq $wrapper.bytes -and $finalWrapper.sha -ceq $wrapper.sha)
  # Only public toolchain hash/version and bounded finite observations. No
  # paths, args, runspace IDs, user/env values or arbitrary exception text.
  [Console]::WriteLine('HUB_STOCK_CONTROLLER_READONLY_OBSERVED version='+$version+' hostBytes='+$hostImage.bytes+' hostSHA='+$hostImage.sha+' wrapperSHA='+$wrapper.sha+
    ' managedCount='+$afterManaged.count+' managedFiles='+$afterManaged.files+' managedDynamic='+$afterManaged.dynamic+' managedForeign='+$afterManaged.foreign+' managedSHA='+$afterManaged.digest+
    ' modules='+$afterModules.count+' moduleFiles='+$afterModules.files+' moduleForeign='+$afterModules.foreign+' moduleSHA='+$afterModules.digest+
    ' runspacesAvailable='+[int]$runspaces.available+' runspaces='+$runspaces.count+' jobsAvailable='+[int]$jobs.available+' jobs='+$jobs.count+
    ' subscribersAvailable='+[int]$subscribers.available+' subscribers='+$subscribers.count+' eventsAvailable='+[int]$events.available+' events='+$events.count+
    ' argv0Managed='+[int]$argv0Managed+' snapshotStable='+[int]$stable+' signedHost=false nativeClosure=false exclusive=false native=false stock=false release=false')
}catch{[Console]::WriteLine('HUB_STOCK_CONTROLLER_READONLY_REFUSED phase='+$phase);exit 1}
