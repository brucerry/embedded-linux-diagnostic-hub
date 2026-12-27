# Fixed loaded BCL declared-reference metadata only. No stock file reads, type lookup, import, invocation, native or key operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterBclDeclaredRefsApproved=$true
if(-not $ownerGetterBclDeclaredRefsApproved){[Console]::WriteLine('HUB_GETTER_BCL_DECLARED_REFS_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-bcl-declared-refs-observe-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
# Only compare loaded AssemblyName metadata. No resolution/load APIs, no type lookup.
function SameToken([byte[]]$a,[byte[]]$b){
  if($null -eq $a -or $null -eq $b){return ($null -eq $a -and $null -eq $b)}
  if($a.Length -ne $b.Length -or $a.Length -gt 8){return $false}
  for($i=0;$i -lt $a.Length;$i++){if($a[$i] -ne $b[$i]){return $false}}
  return $true
}
function SameIdentity([Reflection.AssemblyName]$a,[Reflection.AssemblyName]$b){
  return ($a.Name -ceq $b.Name -and [object]::Equals($a.Version,$b.Version) -and
    [string]::Equals($a.CultureName,$b.CultureName,[StringComparison]::Ordinal) -and
    $a.Flags -eq $b.Flags -and (SameToken ($a.GetPublicKeyToken()) ($b.GetPublicKeyToken())))
}
function CompareLoadedRef($assemblies,[Reflection.AssemblyName]$r,[string]$base){
  NeedBcl ($null -ne $r -and $r.Name -cmatch '\A[A-Za-z0-9][A-Za-z0-9._-]{0,127}\z' -and $null -ne $r.Version)
  $f=FixedAssemblyMetadata $assemblies $r.Name $base
  if($f.category -cne 'ok'){return $f.category}
  if(-not (SameIdentity $r ($f.value.GetName()))){return 'identity-mismatch'}
  return 'ok'
}
function FormatFixedRefReceipt([object[]]$rows,[string]$shape){
  NeedBcl ($rows.Length -eq 10 -and $shape -cin @('exact-lower','exact-upper-extension'))
  $out=[Collections.Generic.List[string]]::new();$all=$true;$edges=0;$extra=0
  for($i=0;$i -lt 10;$i++){
    $r=$rows[$i]
    NeedBcl ($r.Count -eq 9)
    foreach($n in $r){NeedBcl ($n -is [int] -and $n -ge 0 -and $n -le 128)}
    $sum=0;for($j=1;$j -lt 8;$j++){$sum+=$r[$j]}
    NeedBcl ($r[0] -eq $sum -and $r[8] -le $sum -and $edges -le 1024-$sum)
    $edges+=$sum;$extra+=$r[8];$all=$all -and $r[1] -eq $r[0]
    $out.Add(([string]($i+1)+':'+($r -join '/')))
  }
  return ('HUB_GETTER_BCL_DECLARED_REFS_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' directRolesAll=true refs=total/ok/absent/ambiguous/wrong-name/wrong-kind/wrong-path-or-alc/identity-mismatch/extra '+($out -join ',')+
    ' edges='+$edges+' extraEdges='+$extra+' declaredIdentityAll='+$all.ToString().ToLowerInvariant()+' assemblySetStable=true tokenMetadata=true explicitCrypto=false fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false')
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
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=GetFixedBclRoles;NeedBcl ($fixedAssemblies.Length -eq 10)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($name in $fixedAssemblies){
    $fact=FixedAssemblyMetadata $before $name $base;NeedBcl ($fact.category -ceq 'ok');$known.Add($fact.value)
  }
  $phase='declared-refs';$saved=[Collections.Generic.List[object]]::new();$rows=[Collections.Generic.List[object]]::new();$edges=0
  for($i=0;$i -lt 10;$i++){
    NeedBcl ($PSModuleAutoLoadingPreference -ceq 'None')
    $refs=$known[$i].GetReferencedAssemblies()
    NeedBcl ($refs.Length -le 128 -and $edges -le 1024-$refs.Length);$edges+=$refs.Length
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $r=[int[]]::new(9);$r[0]=$refs.Length;$classes=[Collections.Generic.List[string]]::new()
    foreach($ref in $refs){
      NeedBcl ($null -ne $ref -and $seen.Add($ref.Name))
      if($ref.Name -cnotin $fixedAssemblies){$r[8]++}
      $category=CompareLoadedRef $before $ref $base;$classes.Add($category)
      $index=switch -CaseSensitive ($category){'ok'{1};'absent'{2};'ambiguous'{3};'wrong-name'{4};'wrong-kind'{5};'wrong-path'{6};'wrong-alc'{6};'identity-mismatch'{7};default{throw 'bcl-ref-category'}}
      $r[$index]++
    }
    $saved.Add([pscustomobject]@{refs=$refs;classes=$classes.ToArray()});$rows.Add($r)
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies();SameAssemblySet $before $after
  for($i=0;$i -lt 10;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base
    NeedBcl ($fact.category -ceq 'ok' -and [object]::ReferenceEquals($fact.value,$known[$i]))
    $again=$fact.value.GetReferencedAssemblies();$first=$saved[$i]
    NeedBcl ($again.Length -eq $first.refs.Length)
    for($j=0;$j -lt $again.Length;$j++){
      NeedBcl ((SameIdentity $again[$j] $first.refs[$j]) -and (CompareLoadedRef $after $again[$j] $base) -ceq $first.classes[$j])
    }
  }
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  AssertBclObservationContext $wrapperPath $selected
  $phase='receipt';[Console]::WriteLine((FormatFixedRefReceipt ($rows.ToArray()) $shape));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|declared-refs|assembly-readback|receipt)\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_BCL_DECLARED_REFS_REFUSED phase='+$phase+' fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
