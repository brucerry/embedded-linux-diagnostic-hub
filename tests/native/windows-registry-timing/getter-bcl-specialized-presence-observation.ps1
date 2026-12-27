# Fixed loaded BCL provider metadata only. No stock file reads, type lookup, import, invocation, native or key operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterBclSpecializedPresenceApproved=$true
if(-not $ownerGetterBclSpecializedPresenceApproved){[Console]::WriteLine('HUB_GETTER_BCL_SPECIALIZED_PRESENCE_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-bcl-specialized-presence-observe-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
function FormatFixedBclReceipt([string[]]$categories,[string]$shape,[string]$provider){
  NeedBcl ($provider -cmatch '\A(?:absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc|ok)\z')
  NeedBcl ($categories.Length -eq 10 -and $shape -cin @('exact-lower','exact-upper-extension'))
  $out=[Collections.Generic.List[string]]::new();$all=$true
  for($i=0;$i -lt 10;$i++){
    NeedBcl ($categories[$i] -cmatch '\A(?:absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc|ok)\z')
    $out.Add(([string]($i+1)+':'+$categories[$i]));$all=$all -and $categories[$i] -ceq 'ok'
  }
  return ('HUB_GETTER_BCL_SPECIALIZED_PRESENCE_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' assemblies='+($out -join ',')+
    ' directRolesAll='+$all.ToString().ToLowerInvariant()+' specializedProvider='+$provider+' assemblySetStable=true fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false')
}
$phase='context'
try{
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  AssertBclObservationContext $wrapperPath $selected
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=GetFixedBclRoles;NeedBcl ($fixedAssemblies.Length -eq 10)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);$assemblyCategories=[Collections.Generic.List[string]]::new()
  foreach($name in $fixedAssemblies){
    NeedBcl ($PSModuleAutoLoadingPreference -ceq 'None')
    $fact=FixedAssemblyMetadata $before $name $base;$known.Add($name,$fact);$assemblyCategories.Add($fact.category)
  }
  $phase='specialized-presence';$provider=FixedAssemblyMetadata $before 'System.Collections.Specialized' $base
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies()
  NeedBcl ($after.Length -eq $before.Length -and $after.Length -le 512)
  foreach($one in $before){
    $count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}}
    NeedBcl ($count -eq 1)
  }
  foreach($one in $after){
    $count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}}
    NeedBcl ($count -eq 1)
  }
  for($i=0;$i -lt $fixedAssemblies.Length;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base;$first=$known[$fixedAssemblies[$i]]
    NeedBcl ($fact.category -ceq $first.category -and [object]::ReferenceEquals($fact.value,$first.value))
  }
  $phase='specialized-readback';$providerAgain=FixedAssemblyMetadata $after 'System.Collections.Specialized' $base
  NeedBcl ($provider.category -ceq $providerAgain.category -and [object]::ReferenceEquals($provider.value,$providerAgain.value))
  $final=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($final.Length -eq $before.Length -and $final.Length -le 512)
  foreach($one in $before){$count=0;foreach($two in $final){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  foreach($one in $final){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  AssertBclObservationContext $wrapperPath $selected
  $phase='receipt';[Console]::WriteLine((FormatFixedBclReceipt ($assemblyCategories.ToArray()) $shape $provider.category));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|specialized-presence|assembly-readback|specialized-readback|receipt)\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_BCL_SPECIALIZED_PRESENCE_REFUSED phase='+$phase+' fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
