# Fixed preloaded cmdlet visibility only. No stock file reads, import, invocation, native or key operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterPreloadedCmdletObservationApproved=$true
if(-not $ownerGetterPreloadedCmdletObservationApproved){[Console]::WriteLine('HUB_GETTER_PRELOADED_CMDLETS_DISABLED');exit 1}
function NeedCmdlets([bool]$ok){if(-not $ok){throw 'preloaded-cmdlet-refused'}}
function GetFixedCmdletRoles{
  return ,@(
    @('Get-Item','Microsoft.PowerShell.Commands.GetItemCommand','Microsoft.PowerShell.Commands.Management','[G]et-Item'),
    @('New-Item','Microsoft.PowerShell.Commands.NewItemCommand','Microsoft.PowerShell.Commands.Management','[N]ew-Item'),
    @('Test-Path','Microsoft.PowerShell.Commands.TestPathCommand','Microsoft.PowerShell.Commands.Management','[T]est-Path'),
    @('Join-Path','Microsoft.PowerShell.Commands.JoinPathCommand','Microsoft.PowerShell.Commands.Management','[J]oin-Path'),
    @('Get-Location','Microsoft.PowerShell.Commands.GetLocationCommand','Microsoft.PowerShell.Commands.Management','[G]et-Location'),
    @('Get-Acl','Microsoft.PowerShell.Commands.GetAclCommand','Microsoft.PowerShell.Security','[G]et-Acl'),
    @('Set-Acl','Microsoft.PowerShell.Commands.SetAclCommand','Microsoft.PowerShell.Security','[S]et-Acl'),
    @('Get-FileHash','Microsoft.PowerShell.Commands.GetFileHashCommand','Microsoft.PowerShell.Commands.Utility','[G]et-FileHash'),
    @('ConvertFrom-Json','Microsoft.PowerShell.Commands.ConvertFromJsonCommand','Microsoft.PowerShell.Commands.Utility','[C]onvertFrom-Json'),
    @('Sort-Object','Microsoft.PowerShell.Commands.SortObjectCommand','Microsoft.PowerShell.Commands.Utility','[S]ort-Object'),
    @('Start-Sleep','Microsoft.PowerShell.Commands.StartSleepCommand','Microsoft.PowerShell.Commands.Utility','[S]tart-Sleep'),
    @('Where-Object','Microsoft.PowerShell.Commands.WhereObjectCommand','System.Management.Automation','[W]here-Object'),
    @('Add-Type','Microsoft.PowerShell.Commands.AddTypeCommand','Microsoft.PowerShell.Commands.Utility','[A]dd-Type')
  )
}
function AssertCmdletObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedCmdlets ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-preloaded-cmdlets-observe-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-registry-timing-provenance.yml@'+$env:GITHUB_REF))
  NeedCmdlets ($selected -cin @($lower,$upper) -and [Environment]::ProcessPath -ceq $selected -and $env:SystemDrive -ceq 'C:' -and
    $env:ProgramFiles -ceq 'C:\Program Files' -and $PSHOME -ceq $base -and $PSVersionTable.PSEdition -ceq 'Core' -and
    $PSVersionTable.PSVersion.ToString() -ceq '7.6.11' -and [Environment]::Version.Major -eq 10 -and
    [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -and
    [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and
    [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8 -and
    $PSModuleAutoLoadingPreference -ceq 'None')
  $entry=[Reflection.Assembly]::GetEntryAssembly()
  NeedCmdlets ($null -ne $entry -and -not $entry.IsDynamic -and $entry.Location -ceq $entryPath -and
    [object].Assembly.Location -ceq ($base+'\System.Private.CoreLib.dll') -and [object].Assembly.GetName().Version.Major -eq 10 -and
    [psobject].Assembly.Location -ceq ($base+'\System.Management.Automation.dll'))
  $argv=[Environment]::GetCommandLineArgs()
  NeedCmdlets ($argv.Length -eq 6 -and $argv[0] -cin @($entryPath,$lower,$upper) -and
    $argv[1] -ceq '-NoLogo' -and $argv[2] -ceq '-NoProfile' -and $argv[3] -ceq '-NonInteractive' -and $argv[4] -ceq '-File' -and $argv[5] -ceq $wrapperPath)
  NeedCmdlets ([IO.Path]::GetDirectoryName($wrapperPath) -ceq $env:RUNNER_TEMP -and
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
function FixedRoleCategory($commands,$role,$known,[string]$base){
  if($commands.Count -eq 0){return 'absent'}
  if($commands.Count -ne 1){return 'ambiguous'}
  $q=$commands[0]
  if($q.Name -cne $role[0]){return 'wrong-name'}
  if($q.CommandType -ne [System.Management.Automation.CommandTypes]::Cmdlet -or $q -isnot [System.Management.Automation.CmdletInfo]){return 'wrong-kind'}
  if($null -eq $q.ImplementingType -or $q.ImplementingType.FullName -cne $role[1]){return 'wrong-type'}
  $assembly=$q.ImplementingType.Assembly
  if($assembly.IsDynamic -or $assembly.GetName().Name -cne $role[2]){return 'wrong-type'}
  if($assembly.Location -cne ($base+'\'+$role[2]+'.dll')){return 'wrong-path'}
  $alc=[Runtime.Loader.AssemblyLoadContext]::GetLoadContext($assembly)
  if($null -eq $alc -or $alc.IsCollectible -or -not [object]::ReferenceEquals($alc,[Runtime.Loader.AssemblyLoadContext]::Default)){return 'wrong-alc'}
  if($known.category -cne 'ok' -or -not [object]::ReferenceEquals($known.value,$assembly)){return 'assembly-missing-or-ambiguous'}
  return 'ok'
}
function FormatFixedCmdletReceipt([string[]]$assemblies,[string[]]$roles,[string]$shape){
  NeedCmdlets ($assemblies.Length -eq 4 -and $roles.Length -eq 13 -and $shape -cin @('exact-lower','exact-upper-extension'))
  $aout=[Collections.Generic.List[string]]::new();$rout=[Collections.Generic.List[string]]::new()
  $pre=$true;$utility=$true
  for($i=0;$i -lt 4;$i++){
    NeedCmdlets ($assemblies[$i] -cmatch '\A(?:absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc|ok)\z')
    $aout.Add(([string]($i+1)+':'+$assemblies[$i]))
  }
  for($i=0;$i -lt 13;$i++){
    NeedCmdlets ($roles[$i] -cmatch '\A(?:absent|ambiguous|wrong-kind|wrong-name|wrong-type|wrong-path|wrong-alc|assembly-missing-or-ambiguous|ok)\z')
    $rout.Add(([string]($i+1)+':'+$roles[$i]))
    if($i -lt 7 -or $i -eq 11){$pre=$pre -and $roles[$i] -ceq 'ok'}
    if($i -ge 7 -and $i -le 10){$utility=$utility -and $roles[$i] -ceq 'ok'}
  }
  return ('HUB_GETTER_PRELOADED_CMDLETS_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' assemblies='+($aout -join ',')+' roles='+($rout -join ',')+
    ' preUtilityAll='+$pre.ToString().ToLowerInvariant()+' utilityAll='+$utility.ToString().ToLowerInvariant()+' addType='+($roles[12] -ceq 'ok').ToString().ToLowerInvariant()+
    ' assemblySetStable=true fileRead=false import=false invoked=false native=false key=false kat=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false')
}
$phase='context'
try{
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  AssertCmdletObservationContext $wrapperPath $selected
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=@('Microsoft.PowerShell.Commands.Management','Microsoft.PowerShell.Security','Microsoft.PowerShell.Commands.Utility','System.Management.Automation')
  $roleTable=GetFixedCmdletRoles;NeedCmdlets ($roleTable.Length -eq 13)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedCmdlets ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);$assemblyCategories=[Collections.Generic.List[string]]::new()
  foreach($name in $fixedAssemblies){$fact=FixedAssemblyMetadata $before $name $base;$known.Add($name,$fact);$assemblyCategories.Add($fact.category)}
  $phase='role-metadata';$roleCategories=[Collections.Generic.List[string]]::new()
  foreach($role in $roleTable){
    NeedCmdlets ($PSModuleAutoLoadingPreference -ceq 'None' -and $known.ContainsKey($role[2]))
    $commands=@(Microsoft.PowerShell.Core\Get-Command -Name $role[3] -ListImported -All -CommandType Alias,Function,Filter,Configuration,Cmdlet -TotalCount 2 -ErrorAction Stop)
    NeedCmdlets ($commands.Count -le 2 -and $PSModuleAutoLoadingPreference -ceq 'None')
    $roleCategories.Add((FixedRoleCategory $commands $role $known[$role[2]] $base))
  }
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies()
  NeedCmdlets ($after.Length -eq $before.Length -and $after.Length -le 512)
  foreach($one in $before){
    $count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}}
    NeedCmdlets ($count -eq 1)
  }
  foreach($one in $after){
    $count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}}
    NeedCmdlets ($count -eq 1)
  }
  for($i=0;$i -lt $fixedAssemblies.Length;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base;$first=$known[$fixedAssemblies[$i]]
    NeedCmdlets ($fact.category -ceq $first.category -and [object]::ReferenceEquals($fact.value,$first.value))
  }
  AssertCmdletObservationContext $wrapperPath $selected
  $phase='receipt';[Console]::WriteLine((FormatFixedCmdletReceipt ($assemblyCategories.ToArray()) ($roleCategories.ToArray()) $shape));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|role-metadata|assembly-readback|receipt)\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_PRELOADED_CMDLETS_REFUSED phase='+$phase+' import=false invoked=false native=false key=false kat=false node=false npm=false upload=false providerAdmitted=false release=false');exit 1
}
