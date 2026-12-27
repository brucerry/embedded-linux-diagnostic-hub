# Fixed original 2048 pre-math snapshot diagnostic only. No mathematics, vector decode, named-stock dispatch, provider repair or file operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterRsaMathSnapshotApproved=$true
$ownerGetterRsaPublicMathKatApproved=$false
$ownerGetterNamedVerificationApproved=$false
if(-not $ownerGetterRsaMathSnapshotApproved -or $ownerGetterRsaPublicMathKatApproved -or $ownerGetterNamedVerificationApproved){[Console]::WriteLine('HUB_GETTER_RSA_MATH_SNAPSHOT_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-rsa-public-math-snapshot-diagnostic-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
function SameAssemblySet($before,$after){
  NeedBcl ($before.Length -gt 0 -and $before.Length -eq $after.Length -and $after.Length -le 512)
  foreach($one in $before){$count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  foreach($one in $after){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
}
$phase='context'
try{
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  AssertBclObservationContext $wrapperPath $selected
  NeedBcl ($env:HUB_RSA_KAT_WIDTH -cin @('2048','3072','4096'));$bits=[int]$env:HUB_RSA_KAT_WIDTH
  NeedBcl ($bits -eq 2048)
  $phase='snapshot-acquire';$before=[AppDomain]::CurrentDomain.GetAssemblies()
  $phase='snapshot-shape';NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $phase='snapshot-roster-call';$fixed=GetFixedBclRoles
  $phase='snapshot-slot-allocate';$known=[object[]]::new(10)
  $phase='snapshot-roster-shape';NeedBcl ($fixed.Length -eq 10)
  for($i=0;$i -lt 10;$i++){
    $prefix='snapshot-role-'+($i+1);$phase=$prefix+'-call';$f=FixedAssemblyMetadata $before $fixed[$i] $base
    $phase=$prefix+'-category'
    if($f.category -cne 'ok'){
      if($f.category -cin @('absent','ambiguous','wrong-name','wrong-kind','wrong-path','wrong-alc')){$phase=$prefix+'-'+$f.category}else{$phase=$prefix+'-unknown-category'}
    }
    NeedBcl ($f.category -ceq 'ok')
    $phase=$prefix+'-store';$known[$i]=$f.value
  }
  $phase='snapshot-specialized-call';$provider=FixedAssemblyMetadata $before 'System.Collections.Specialized' $base
  $phase='snapshot-specialized-category'
  if($provider.category -cne 'ok'){
    if($provider.category -cin @('absent','ambiguous','wrong-name','wrong-kind','wrong-path','wrong-alc')){$phase='snapshot-specialized-'+$provider.category}else{$phase='snapshot-specialized-unknown-category'}
  }
  NeedBcl ($provider.category -ceq 'ok')
  $phase='snapshot-set-parity';SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='snapshot-deadline';$until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*90)
  $phase='receipt';[Console]::WriteLine('HUB_GETTER_RSA_MATH_SNAPSHOT_COMPLETE metadataPreconditionsPassed=true width=2048 assemblySetStable=true mathExecuted=false actualNamedRead=false providerAdmitted=false signatureTrust=false keyImport=false typeLookup=false import=false native=false compile=false network=false node=false npm=false upload=false codeAdmission=false release=false');exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|snapshot-(?:acquire|shape|roster-call|slot-allocate|roster-shape|set-parity|deadline)|snapshot-role-(?:[1-9]|10)-(?:call|category|store|absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc|unknown-category)|snapshot-specialized-(?:call|category|absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc|unknown-category)|receipt)\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_RSA_MATH_SNAPSHOT_REFUSED phase='+$phase+' qualification=false mathExecuted=false actualNamedRead=false providerAdmitted=false signatureTrust=false keyImport=false typeLookup=false import=false native=false compile=false network=false node=false npm=false upload=false codeAdmission=false release=false');exit 1
}
