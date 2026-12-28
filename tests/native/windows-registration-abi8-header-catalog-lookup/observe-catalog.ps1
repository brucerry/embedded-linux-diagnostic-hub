# Dormant fixed four-role stock catalog lookup diagnostic; no provider or product qualification.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerHelperCompileApproved=$true
$ownerHeaderCatalogLookupApproved=$true
$ownerStockLookupDiagnosticApproved=$true
function Need([bool]$ok){if(-not $ok){throw 'header-catalog-helper-compile-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*180L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context';$retireAttempted=$false;$retired=$false;$completed=$false;$nativeCompleted=$false;$nativePhase='not-started';$phaseField=$null;$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);$budget=[pscustomobject]@{total=[long]0}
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
    while($at -lt $before.Length){Live;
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
    while($at -lt $n){Live;$k=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$n-$at));Need ($k -gt 0);$h.AppendData($buf,0,$k);$at+=$k}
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

function ExistingPlainDir([string]$p){
  if(-not [IO.Directory]::Exists($p)){Need (-not [IO.File]::Exists($p));return $false}
  PlainPath $p $true;return $true
}
function HoldSmall([string]$key,[string]$p,[long]$cap){
  Live;PlainPath $p $false;$i=[IO.FileInfo]::new($p)
  Need ($i.Exists -and $i.Length -gt 0 -and $i.Length -le $cap)
  HoldOne $key $p
  Need ($held[$key].bytes -eq $i.Length -and $held[$key].stamp -eq $i.LastWriteTimeUtc)
}
function RetireAll {
  Need (-not $script:retireAttempted);$script:retireAttempted=$true
  foreach($x in $held.Values){
    $handle=$x.stream.SafeFileHandle
    Need ($null -ne $handle -and -not $handle.IsClosed -and -not $handle.IsInvalid)
    $x.stream.Dispose()
    Need ($handle.IsClosed)
  }
  $script:retired=$true
}
function FixedStockRoles {
  $pf=[Environment]::GetEnvironmentVariable('ProgramFiles');$pf86=[Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  PlainPath $pf $true;PlainPath $pf86 $true;Need (-not [string]::Equals($pf,$pf86,[StringComparison]::OrdinalIgnoreCase))
  $candidate=[Collections.Generic.List[string]]::new()
  foreach($p in @($pf,$pf86)){foreach($y in @('2022','2026','18')){
    Live;$r=[IO.Path]::Combine($p,'Microsoft Visual Studio',$y)
    if(-not (ExistingPlainDir $r)){continue}
    foreach($edition in @('Enterprise','Professional','Community','BuildTools')){
      Live;$v=[IO.Path]::Combine($r,$edition)
      if(ExistingPlainDir $v){$candidate.Add($v)}
    }
  }}
  Need ($candidate.Count -eq 1)
  $default=[IO.Path]::Combine($candidate[0],'VC','Auxiliary','Build','Microsoft.VCToolsVersion.default.txt')
  HoldSmall 'stock/vc-default' $default 256
  $r=ReadBounded $default 256 $true;Need ($r.sha -ceq $held['stock/vc-default'].sha)
  $vc=[Text.UTF8Encoding]::new($false,$true).GetString($r.raw).Trim()
  Need ($vc -ceq '14.52.37025')
  $vcinc=[IO.Path]::Combine($candidate[0],'VC','Tools','MSVC',$vc,'include');PlainPath $vcinc $true
  $sdk=[IO.Path]::Combine($pf86,'Windows Kits','10','Include','10.0.26100.0');PlainPath $sdk $true
  foreach($d in @('ucrt','shared','um')){PlainPath ([IO.Path]::Combine($sdk,$d)) $true}
  HoldSmall 'header/0' ([IO.Path]::Combine($vcinc,'vcruntime.h')) 4194304
  HoldSmall 'header/1' ([IO.Path]::Combine($sdk,'ucrt','corecrt.h')) 4194304
  HoldSmall 'header/2' ([IO.Path]::Combine($sdk,'shared','sdkddkver.h')) 4194304
  HoldSmall 'header/3' ([IO.Path]::Combine($sdk,'um','Windows.h')) 4194304
  $sr=[Environment]::GetEnvironmentVariable('SystemRoot');PlainPath $sr $true
  Need ($sr -ceq ([IO.Path]::GetFullPath($sr)) -and $sr.Length -le 128)
  $sys=[IO.Path]::Combine($sr,'System32');PlainPath $sys $true
  HoldSmall 'native/0' ([IO.Path]::Combine($sys,'kernel32.dll')) 4194304
  HoldSmall 'native/1' ([IO.Path]::Combine($sys,'wintrust.dll')) 4194304
  return $sr
}

try{
  Need ($ownerHelperCompileApproved -and $ownerHeaderCatalogLookupApproved -and $ownerStockLookupDiagnosticApproved -and $env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registration-abi8-header-catalog-lookup-20261228' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64)
  $phase='signature-helper-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $sourcePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registration-abi8-header-catalog-lookup','HubMsvcHeaderCatalogLookup.cs')
  HoldOne 'src/signature-helper' $sourcePath
  $v=ReadBounded $sourcePath 65536 $true
  Need ($v.bytes -eq 23764 -and $v.sha -ceq '325719d0d7d103aa16a36dd9a86ef5270f521efe612be1eab182ed014d7f4fc8' -and $v.sha -ceq $held['src/signature-helper'].sha)
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool HeaderCatalogLookupApproved=true;$').Count -eq 1)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool StockLookupDiagnosticApproved=true;$').Count -eq 1)
  $phase='signature-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-MSVC-HEADER-CATALOG-COMPILE-V1'
  $PSModuleAutoLoadingPreference='None'
  $utilityPath=[IO.Path]::Combine($base,'Microsoft.PowerShell.Commands.Utility.dll')
  $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  if($cmd.Count -eq 0){
    $mod=@(Microsoft.PowerShell.Core\Import-Module -Name $utilityPath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
    Need ($mod.Count -eq 1 -and $mod[0].Path -ceq $utilityPath)
    $cmd=@(Microsoft.PowerShell.Core\Get-Command -Name Add-Type -CommandType Cmdlet -ListImported -ErrorAction SilentlyContinue)
  }
  Need ($cmd.Count -eq 1 -and $cmd[0].ModuleName -cin @('Microsoft.PowerShell.Utility','Microsoft.PowerShell.Commands.Utility') -and $cmd[0].ImplementingType.FullName -ceq 'Microsoft.PowerShell.Commands.AddTypeCommand' -and $cmd[0].ImplementingType.Assembly.Location -ceq $utilityPath)
  $provider=LoadedName 'Microsoft.PowerShell.Commands.Utility' $utilityPath
  Need ([object]::ReferenceEquals($provider,$cmd[0].ImplementingType.Assembly))
  $before=[AppDomain]::CurrentDomain.GetAssemblies();Need ($before.Length -le 512)
  foreach($a in $before){Need ($null -eq $a.GetType('HubMsvcHeaderCatalogLookup',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='signature-helper-compile'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 1 -and $types.Count -le 16)
  $sigType=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubMsvcHeaderCatalogLookup'){Need ($null -eq $sigType);$sigType=$t}}
  Need ($null -ne $sigType -and $sigType.IsPublic -and $sigType.IsSealed -and -not $sigType.Assembly.IsDynamic -and -not $sigType.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($sigType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$sigType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$sigType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='pure-metadata'
  # Exact fixed compiled method/DTO metadata before diagnostic dispatch.
  $flags=[Reflection.BindingFlags]::NonPublic -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly
  $gate=$sigType.GetField('HeaderCatalogLookupApproved',$flags)
  Need ($null -ne $gate -and $gate.IsPrivate -and $gate.IsStatic -and $gate.IsInitOnly -and $gate.FieldType -eq [bool])
  $stockGate=$sigType.GetField('StockLookupDiagnosticApproved',$flags)
  Need ($null -ne $stockGate -and $stockGate.IsPrivate -and $stockGate.IsStatic -and $stockGate.IsInitOnly -and $stockGate.FieldType -eq [bool])
  $phaseField=$sigType.GetField('LastPhase',$flags)
  Need ($null -ne $phaseField -and $phaseField.IsPrivate -and $phaseField.IsStatic -and -not $phaseField.IsInitOnly -and $phaseField.FieldType -eq [string])
  $method=$sigType.GetMethod('ObserveDormant',[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Static -bor [Reflection.BindingFlags]::DeclaredOnly)
  Need ($null -ne $method -and $method.IsStatic -and $method.IsPublic -and $method.ReturnType.IsArray -and $method.ReturnType.GetArrayRank() -eq 1 -and $method.ReturnType.GetElementType().FullName -ceq 'HubMsvcHeaderCatalogLookup+Row')
  $params=$method.GetParameters()
  Need ($params.Length -eq 5 -and $params[0].ParameterType -eq [IO.FileStream[]] -and $params[0].Name -ceq 'held' -and $params[1].ParameterType -eq [string[]] -and $params[1].Name -ceq 'digests' -and $params[2].ParameterType -eq [IO.FileStream[]] -and $params[2].Name -ceq 'nativeHeld' -and $params[3].ParameterType -eq [string[]] -and $params[3].Name -ceq 'nativeDigests' -and $params[4].ParameterType -eq [string] -and $params[4].Name -ceq 'systemRoot')
  $dto=$method.ReturnType.GetElementType()
  foreach($name in @('RawSipEqual','FoundFirst','StockCatalogPathShape','Qualified')){
    $f=$dto.GetField($name,[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Instance -bor [Reflection.BindingFlags]::DeclaredOnly)
    Need ($null -ne $f -and $f.IsInitOnly -and $f.FieldType -eq [bool])
  }
  foreach($name in @('Category','HeaderSHA256')){
    $f=$dto.GetField($name,[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Instance -bor [Reflection.BindingFlags]::DeclaredOnly)
    Need ($null -ne $f -and $f.IsInitOnly -and $f.FieldType -eq [string])
  }
  $f=$dto.GetField('Role',[Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Instance -bor [Reflection.BindingFlags]::DeclaredOnly)
  Need ($null -ne $f -and $f.IsInitOnly -and $f.FieldType -eq [int])
  $phase='compiler-retained'
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-MSVC-HEADER-CATALOG-COMPILE-V1') -ceq $compilerDigest)
  $phase='stock-fixed-roles'
  $systemRoot=FixedStockRoles
  $combined=SetDigest $held 'HUB-MSVC-HEADER-CATALOG-DIAGNOSTIC-V1'
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-MSVC-HEADER-CATALOG-DIAGNOSTIC-V1') -ceq $combined)
  $hs=[IO.FileStream[]]::new(4);$hd=[string[]]::new(4);$ns=[IO.FileStream[]]::new(2);$nd=[string[]]::new(2)
  for($i=0;$i -lt 4;$i++){$row=$held['header/'+$i];$hs[$i]=$row.stream;$hd[$i]=$row.sha}
  for($i=0;$i -lt 2;$i++){$row=$held['native/'+$i];$ns[$i]=$row.stream;$nd[$i]=$row.sha}
  $argVec=[object[]]::new(5);$argVec[0]=$hs;$argVec[1]=$hd;$argVec[2]=$ns;$argVec[3]=$nd;$argVec[4]=$systemRoot
  $phase='native-diagnostic'
  try{$result=$method.Invoke($null,$argVec)}
  catch{
    $p=$phaseField.GetValue($null)
    if($p -is [string] -and $p -cin @('not-started','controls','held-identity','preloaded-kernel32','preloaded-wintrust','named-direct-exports','direct-export-binding','catalog-admin','catalog-role-0','catalog-role-1','catalog-role-2','catalog-role-3','catalog-admin-retirement','post-custody','module-retirement')){$nativePhase=$p}
    throw 'native diagnostic refused'
  }
  Need ($result -is [array] -and $result.GetType().GetElementType() -eq $dto -and $result.Length -eq 4 -and $phaseField.GetValue($null) -ceq 'module-retirement')
  $nativeCompleted=$true;$nativePhase='complete'
  $phase='finite-output'
  $cats=[string[]]::new(4)
  for($i=0;$i -lt 4;$i++){
    $p=$result[$i];Need ($p.GetType() -eq $dto -and $p.Role -eq $i -and $p.HeaderSHA256 -ceq $hd[$i] -and -not $p.Qualified)
    $c=$p.Category;Need ($c -cin @('sip-not-raw','catalog-null-zero','catalog-null-notfound','catalog-null-other','catalog-first-stock-shape','catalog-first-other-shape'))
    if($c -ceq 'sip-not-raw'){Need (-not $p.RawSipEqual -and -not $p.FoundFirst -and -not $p.StockCatalogPathShape)}
    elseif($c -clike 'catalog-null-*'){Need ($p.RawSipEqual -and -not $p.FoundFirst -and -not $p.StockCatalogPathShape)}
    elseif($c -ceq 'catalog-first-stock-shape'){Need ($p.RawSipEqual -and $p.FoundFirst -and $p.StockCatalogPathShape)}
    else{Need ($p.RawSipEqual -and $p.FoundFirst -and -not $p.StockCatalogPathShape)}
    $cats[$i]=$c
  }
  $phase='post-custody'
  RecheckHeld $refMap $refDir;Need ((SetDigest $held 'HUB-MSVC-HEADER-CATALOG-DIAGNOSTIC-V1') -ceq $combined)
  $phase='held-retirement';RetireAll
  Need ($retired -and $nativeCompleted);$completed=$true
}catch{
  $completed=$false
}finally{
  if(-not $retireAttempted){try{RetireAll}catch{$completed=$false}}
}
if($completed -and $retired -and $nativeCompleted){
  [Console]::WriteLine('HUB_MSVC_HEADER_CATALOG_DIAGNOSTIC_OK roles='+[string]::Join(',',$cats)+' namedPhysicalCustody=true directNamedExportPointerParity=true nativeRetirement=true heldRetirement=true helperCompiled=true msvcExecuted=false firstCatalogOnly=true explicitCatalogFileOpen=false providerAdmitted=false loadedImage=false catalogMembershipVerified=false signatureVerified=false product=false release=false')
  exit 0
}
[Console]::WriteLine('HUB_MSVC_HEADER_CATALOG_DIAGNOSTIC_REFUSED phase='+$phase+' nativePhase='+$nativePhase+' nativeRetirement='+$nativeCompleted.ToString().ToLowerInvariant()+' heldRetirement='+$retired.ToString().ToLowerInvariant()+' temporaryRetirementKnown=false providerAdmitted=false loadedImage=false catalogMembershipVerified=false signatureVerified=false product=false release=false')
exit 1
