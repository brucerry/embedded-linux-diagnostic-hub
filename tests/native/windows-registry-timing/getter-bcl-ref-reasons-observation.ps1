# Fixed loaded BCL declared-reference metadata only. No stock file reads, type lookup, import, invocation, native or key operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterBclRefReasonsApproved=$true
if(-not $ownerGetterBclRefReasonsApproved){[Console]::WriteLine('HUB_GETTER_BCL_REF_REASONS_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-bcl-ref-reasons-observe-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
# Exact original SameIdentity remains unchanged; reason classification only for strict mismatches.
function GetMismatchReason($assemblies,[Reflection.AssemblyName]$a,[string]$base){
  $f=FixedAssemblyMetadata $assemblies $a.Name $base;NeedBcl ($f.category -ceq 'ok')
  $b=$f.value.GetName();NeedBcl ($a.Name -ceq $b.Name -and -not (SameIdentity $a $b))
  $q=[int[]]::new(5)
  if(-not [object]::Equals($a.Version,$b.Version)){
    $q[0]=$q[0] -bor 1;$av=$a.Version;$bv=$b.Version
    if($null -eq $av -or $null -eq $bv -or $av.Build -lt 0 -or $av.Revision -lt 0 -or $bv.Build -lt 0 -or $bv.Revision -lt 0){$q[1]=3}
    elseif($bv.CompareTo($av) -lt 0){$q[1]=1}
    elseif($bv.CompareTo($av) -gt 0){$q[1]=2}
    else{throw 'bcl-ref-version-reason'}
  }
  $ac=$a.CultureName;$bc=$b.CultureName
  if(-not [string]::Equals($ac,$bc,[StringComparison]::Ordinal)){
    $q[0]=$q[0] -bor 2
    if(($null -eq $ac -and $null -ne $bc -and $bc.Length -eq 0) -or ($null -eq $bc -and $null -ne $ac -and $ac.Length -eq 0)){$q[2]=1}else{$q[2]=2}
  }
  if($a.Flags -ne $b.Flags){
    $q[0]=$q[0] -bor 4;$af=[int]$a.Flags;$bf=[int]$b.Flags
    if(($af -bxor $bf) -eq 1){if(($bf -band 1) -ne 0){$q[3]=1}else{$q[3]=2}}else{$q[3]=3}
  }
  $at=$a.GetPublicKeyToken();$bt=$b.GetPublicKeyToken()
  if(-not (SameToken $at $bt)){
    $q[0]=$q[0] -bor 8
    if(($null -eq $at -and $null -ne $bt -and $bt.Length -eq 0) -or ($null -eq $bt -and $null -ne $at -and $at.Length -eq 0)){$q[4]=1}else{$q[4]=2}
  }
  NeedBcl ($q[0] -gt 0 -and $q[0] -le 15)
  return ,$q
}
function CheckReason([int[]]$q){
  NeedBcl ($q.Length -eq 5 -and $q[0] -ge 1 -and $q[0] -le 15)
  $limits=@(3,2,3,2)
  for($i=1;$i -le 4;$i++){
    if(($q[0] -band (1 -shl ($i-1))) -ne 0){NeedBcl ($q[$i] -ge 1 -and $q[$i] -le $limits[$i-1])}
    else{NeedBcl ($q[$i] -eq 0)}
  }
}
function FormatReasonReceipt([object[]]$rows,[object[]]$reasons){
  NeedBcl ($rows.Length -eq 10 -and $reasons.Length -eq 10)
  $mask=[int[]]::new(15);$v=[int[]]::new(3);$c=[int[]]::new(2);$f=[int[]]::new(3);$t=[int[]]::new(2);$total=0
  for($i=0;$i -lt 10;$i++){
    NeedBcl ($rows[$i].Count -eq 9 -and $reasons[$i].Count -eq $rows[$i][7] -and $reasons[$i].Count -le 128 -and $total -le 1024-$reasons[$i].Count)
    $total+=$reasons[$i].Count
    foreach($q in $reasons[$i]){
      NeedBcl ($q -is [int[]]);CheckReason $q
      $mask[$q[0]-1]++
      if($q[1]){$v[$q[1]-1]++};if($q[2]){$c[$q[2]-1]++};if($q[3]){$f[$q[3]-1]++};if($q[4]){$t[$q[4]-1]++}
    }
  }
  $sum=0;$dims=[int[]]::new(4)
  for($j=1;$j -le 15;$j++){
    $sum+=$mask[$j-1]
    for($k=0;$k -lt 4;$k++){if(($j -band (1 -shl $k)) -ne 0){$dims[$k]+=$mask[$j-1]}}
  }
  NeedBcl ($sum -eq $total -and $dims[0] -eq ($v[0]+$v[1]+$v[2]) -and $dims[1] -eq ($c[0]+$c[1]) -and $dims[2] -eq ($f[0]+$f[1]+$f[2]) -and $dims[3] -eq ($t[0]+$t[1]))
  return (' mismatchReasons='+$total+' masks1to15='+($mask -join '/')+' versionFoundLowerHigherUnspecified='+($v -join '/')+' cultureNullEmptyOther='+($c -join '/')+' flagsXor1DefSetRefSetOther='+($f -join '/')+' tokenNullEmptyOther='+($t -join '/')+' reasonOnly=true')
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
  return ('HUB_GETTER_BCL_REF_REASONS_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' directRolesAll=true refs=total/ok/absent/ambiguous/wrong-name/wrong-kind/wrong-path-or-alc/identity-mismatch/extra '+($out -join ',')+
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
  $phase='declared-refs';$saved=[Collections.Generic.List[object]]::new();$rows=[Collections.Generic.List[object]]::new();$reasonRows=[Collections.Generic.List[object]]::new();$edges=0
  for($i=0;$i -lt 10;$i++){
    NeedBcl ($PSModuleAutoLoadingPreference -ceq 'None')
    $refs=$known[$i].GetReferencedAssemblies()
    NeedBcl ($refs.Length -le 128 -and $edges -le 1024-$refs.Length);$edges+=$refs.Length
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $r=[int[]]::new(9);$r[0]=$refs.Length;$classes=[Collections.Generic.List[string]]::new();$reasons=[Collections.Generic.List[object]]::new();$perRef=[Collections.Generic.List[object]]::new()
    foreach($ref in $refs){
      NeedBcl ($null -ne $ref -and $seen.Add($ref.Name))
      if($ref.Name -cnotin $fixedAssemblies){$r[8]++}
      $category=CompareLoadedRef $before $ref $base;$classes.Add($category)
      $index=switch -CaseSensitive ($category){'ok'{1};'absent'{2};'ambiguous'{3};'wrong-name'{4};'wrong-kind'{5};'wrong-path'{6};'wrong-alc'{6};'identity-mismatch'{7};default{throw 'bcl-ref-category'}}
      $r[$index]++
      if($category -ceq 'identity-mismatch'){$q=GetMismatchReason $before $ref $base;CheckReason $q;$reasons.Add($q);$perRef.Add($q)}else{$perRef.Add($null)}
    }
    $saved.Add([pscustomobject]@{refs=$refs;classes=$classes.ToArray();reason=$perRef.ToArray()});$rows.Add($r);$reasonRows.Add($reasons.ToArray())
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
      if($first.classes[$j] -ceq 'identity-mismatch'){
        $q=GetMismatchReason $after $again[$j] $base;CheckReason $q;NeedBcl ($null -ne $first.reason[$j] -and ($q -join '/') -ceq ($first.reason[$j] -join '/'))
      }else{NeedBcl ($null -eq $first.reason[$j])}
    }
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  AssertBclObservationContext $wrapperPath $selected
  $phase='receipt';[Console]::WriteLine(((FormatFixedRefReceipt ($rows.ToArray()) $shape)+(FormatReasonReceipt ($rows.ToArray()) ($reasonRows.ToArray()))));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|declared-refs|assembly-readback|receipt)\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_BCL_REF_REASONS_REFUSED phase='+$phase+' fileRead=false rootAcl=false typeLookup=false import=false invoked=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
