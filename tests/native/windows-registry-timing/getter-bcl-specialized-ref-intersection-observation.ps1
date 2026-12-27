# Fixed Specialized provider declared-reference intersection metadata only. No stock file reads, type lookup, import, invocation, native or key operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterBclSpecializedRefIntersectionApproved=$true
if(-not $ownerGetterBclSpecializedRefIntersectionApproved){[Console]::WriteLine('HUB_GETTER_BCL_SPECIALIZED_REF_INTERSECTION_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-bcl-specialized-ref-intersection-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
function GetFixedSpecializedCandidates{
  return ,@('System.ComponentModel.Primitives','System.Memory','System.Runtime','System.Private.CoreLib','System.Runtime.Serialization.Primitives')
}
function FixedSpecializedCategory($assemblies,[Reflection.AssemblyName]$a,[string]$name,[string]$base,[string]$stage,[int]$index){
  $script:phase='specialized-'+$stage+'-category-'+$index+'-metadata'
  NeedBcl ($null -ne $a -and $a.Name -ceq $name -and $null -ne $a.Version)
  $f=FixedAssemblyMetadata $assemblies $name $base
  if($f.category -cne 'ok'){return $f.category}
  $script:phase='specialized-'+$stage+'-category-'+$index+'-identity'
  $b=$f.value.GetName()
  if(SameIdentity $a $b){return 'strict-exact'}
  $script:phase='specialized-'+$stage+'-category-'+$index+'-representation'
  if($a.Name -ceq $b.Name -and [object]::Equals($a.Version,$b.Version) -and
    [string]::Equals($a.CultureName,$b.CultureName,[StringComparison]::Ordinal) -and
    (([int]$a.Flags -bxor [int]$b.Flags) -eq 1) -and (([int]$a.Flags -band 1) -eq 0) -and (([int]$b.Flags -band 1) -eq 1) -and
    (SameToken ($a.GetPublicKeyToken()) ($b.GetPublicKeyToken()))){return 'repr-equivalent'}
  return 'other-mismatch'
}
function GetFixedSpecializedRefRows($refs,[string[]]$candidates,$assemblies,[string]$base,[string]$stage){
  $script:phase='specialized-'+$stage+'-slots-init'
  NeedBcl ($refs.Length -le 128 -and $candidates.Length -eq 5)
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  $slots=[int[]]::new(5);$unknown=0;$matched=0
  for($j=0;$j -lt $refs.Length;$j++){
    $r=$refs[$j];$script:phase='specialized-'+$stage+'-reference-shape'
    NeedBcl ($null -ne $r -and $r.Name -cmatch '\A[A-Za-z0-9][A-Za-z0-9._-]{0,127}\z' -and $null -ne $r.Version -and $seen.Add($r.Name))
    $idx=-1
    for($k=0;$k -lt 5;$k++){
      if([string]::Equals($candidates[$k],$r.Name,[StringComparison]::Ordinal)){NeedBcl ($idx -eq -1);$idx=$k}
    }
    if($idx -ge 0){
      $script:phase='specialized-'+$stage+'-slot-add';NeedBcl ($idx -lt 5 -and $slots[$idx] -eq 0 -and $j -lt 128)
      $slots[$idx]=$j+1;$matched++
    }else{
      $script:phase='specialized-'+$stage+'-reference-fold'
      foreach($name in $candidates){NeedBcl (-not [string]::Equals($name,$r.Name,[StringComparison]::OrdinalIgnoreCase))}
      $unknown++
    }
  }
  $script:phase='specialized-'+$stage+'-reference-parity'
  NeedBcl ($matched -ge 0 -and $matched -le 5 -and $matched+$unknown -eq $refs.Length)
  $categories=[Collections.Generic.List[string]]::new()
  $index=0
  foreach($name in $candidates){
    $index++;$script:phase='specialized-'+$stage+'-category-'+$index+'-lookup'
    $slot=$slots[$index-1]
    if($slot -ne 0){
      NeedBcl ($slot -ge 1 -and $slot -le $refs.Length -and $slot -le 128)
      $categories.Add((FixedSpecializedCategory $assemblies $refs[$slot-1] $name $base $stage $index))
    }else{$categories.Add('not-declared')}
  }
  return [pscustomobject]@{categories=$categories.ToArray();total=$refs.Length;unknown=$unknown;matched=$matched}
}
function FormatSpecializedRefReceipt([string]$provider,[string[]]$categories,[int]$total,[int]$matched,[int]$unknown,[string]$shape){
  NeedBcl ($provider -cmatch '\A(?:ok|absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc)\z' -and $categories.Length -eq 5 -and
    $shape -cin @('exact-lower','exact-upper-extension') -and $total -ge 0 -and $total -le 128 -and
    $matched -ge 0 -and $matched -le 5 -and $unknown -ge 0 -and $unknown -le 128 -and $matched+$unknown -eq $total)
  $out=[Collections.Generic.List[string]]::new();$present=0;$strict=0;$repr=0;$absent=0;$other=0
  for($i=0;$i -lt 5;$i++){
    $c=$categories[$i]
    if($provider -cne 'ok'){NeedBcl ($c -ceq 'not-observed' -and $total -eq 0 -and $matched -eq 0 -and $unknown -eq 0)}
    else{
      NeedBcl ($c -cmatch '\A(?:not-declared|absent|ambiguous|wrong-name|wrong-kind|wrong-path|wrong-alc|strict-exact|repr-equivalent|other-mismatch)\z')
      if($c -cne 'not-declared'){$present++}
      if($c -ceq 'strict-exact'){$strict++}elseif($c -ceq 'repr-equivalent'){$repr++}elseif($c -ceq 'absent'){$absent++}elseif($c -cne 'not-declared'){$other++}
    }
    $out.Add(([string]($i+1)+':'+$c))
  }
  NeedBcl ($present -eq $matched -and $strict+$repr+$absent+$other -eq $matched)
  return ('HUB_GETTER_BCL_SPECIALIZED_REF_INTERSECTION_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' directRolesAll=true provider='+$provider+' total='+$total+
    ' matched='+$matched+' unknown='+$unknown+' strict='+$strict+' reprMetadata='+$repr+' loadedAbsent='+$absent+' other='+$other+' roles='+($out -join ',')+
    ' assemblySetStable=true tokenMetadata=true explicitCrypto=false fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false')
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
  $phase='specialized-candidates-list';$candidates=GetFixedSpecializedCandidates;NeedBcl ($candidates.Length -eq 5)
  $phase='specialized-candidates-unique';$unique=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach($name in $candidates){NeedBcl ($name -cmatch '\A[A-Za-z0-9][A-Za-z0-9._-]{0,127}\z' -and $unique.Add($name))}
  $phase='specialized-provider';$provider=FixedAssemblyMetadata $before 'System.Collections.Specialized' $base
  $first=$null;$refs=$null
  if($provider.category -ceq 'ok'){
    $phase='specialized-provider-refs';$refs=$provider.value.GetReferencedAssemblies();NeedBcl ($refs.Length -le 128)
    $first=GetFixedSpecializedRefRows $refs $candidates $before $base 'pre'
  }else{$first=[pscustomobject]@{categories=@('not-observed')*5;total=0;unknown=0;matched=0}}
  $phase='specialized-pre-snapshot';SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies();SameAssemblySet $before $after
  for($i=0;$i -lt 10;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base
    NeedBcl ($fact.category -ceq 'ok' -and [object]::ReferenceEquals($fact.value,$known[$i]))
  }
  $phase='specialized-post-provider';$againProvider=FixedAssemblyMetadata $after 'System.Collections.Specialized' $base
  NeedBcl ($againProvider.category -ceq $provider.category -and [object]::ReferenceEquals($againProvider.value,$provider.value))
  if($provider.category -ceq 'ok'){
    $phase='specialized-post-refs';$again=$provider.value.GetReferencedAssemblies();NeedBcl ($again.Length -eq $refs.Length)
    for($j=0;$j -lt $again.Length;$j++){NeedBcl (SameIdentity $again[$j] $refs[$j])}
    $second=GetFixedSpecializedRefRows $again $candidates $after $base 'post'
    $phase='specialized-post-parity'
    NeedBcl ($second.total -eq $first.total -and $second.unknown -eq $first.unknown -and $second.matched -eq $first.matched -and
      ($second.categories -join ',') -ceq ($first.categories -join ','))
  }
  $phase='specialized-post-snapshot';SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  AssertBclObservationContext $wrapperPath $selected
  $phase='receipt';[Console]::WriteLine((FormatSpecializedRefReceipt $provider.category $first.categories $first.total $first.matched $first.unknown $shape));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|assembly-readback|receipt|specialized-candidates-list|specialized-candidates-unique|specialized-provider|specialized-provider-refs|specialized-post-provider|specialized-post-refs|specialized-post-parity|specialized-(?:pre|post)-(?:slots-init|reference-shape|slot-add|reference-fold|reference-parity|snapshot|category-[1-5]-(?:lookup|metadata|identity|representation)))\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_BCL_SPECIALIZED_REF_INTERSECTION_REFUSED phase='+$phase+' fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
