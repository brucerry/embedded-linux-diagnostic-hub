# Dormant named System32 ntdll stock observation only; no NtCreateFile invocation, catalog lookup or provider admission.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
$ownerNtdllNamedObservationApproved=$true
function Need([bool]$ok){if(-not $ok){throw 'ntdll-named-observation-refused'}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[Diagnostics.Stopwatch]::Frequency*180L
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$phase='context';$held=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);$budget=[pscustomobject]@{total=[long]0};$sigType=$null;$invoked=$false;$parked=$false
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

try{
  Need ($ownerNtdllNamedObservationApproved -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64)
  $phase='signature-helper-source'
  $base=[IO.Path]::Combine($env:ProgramFiles,'PowerShell','7');Need ($PSHOME -ceq $base)
  $sourcePath=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-ordinary-ntdll-named-observe','HubNtdllNamedStockObservation.cs')
  HoldOne 'src/signature-helper' $sourcePath
  $v=ReadBounded $sourcePath 65536 $true
  Need ($v.bytes -eq 43165 -and $v.sha -ceq 'be4865589191a843a6489e439d451aff8613b71237a4dc1cf81bd9fd38b6d8fb' -and $v.sha -ceq $held['src/signature-helper'].sha)
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool NtdllNamedObservationApproved=true;$').Count -eq 1)
  $phase='signature-provider'
  foreach($name in @('Microsoft.PowerShell.Commands.Utility.dll','System.Management.Automation.dll','Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll','pwsh.dll','System.Private.CoreLib.dll')){HoldOne $name ([IO.Path]::Combine($base,$name))}
  $refDir=[IO.Path]::Combine($base,'ref');$refMap=RefRoster $refDir
  foreach($name in $refMap.Keys){HoldOne ('ref/'+$name) $refMap[$name]}
  $compilerDigest=SetDigest $held 'HUB-NTDLL-NAMED-OBSERVATION-HELPER-V1'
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
  foreach($a in $before){Need ($null -eq $a.GetType('HubNtdllNamedStockObservation',$false,$false))}
  RecheckHeld $refMap $refDir
  $phase='signature-helper-compile'
  $types=@(& ($cmd[0]) -Path $sourcePath -PassThru -ErrorAction Stop -WarningAction Stop 2>$null 3>$null 4>$null 5>$null 6>$null)
  Need ($types.Count -ge 1 -and $types.Count -le 16)
  $sigType=$null
  foreach($t in $types){Need ($t -is [Type]);if($t.FullName -ceq 'HubNtdllNamedStockObservation'){Need ($null -eq $sigType);$sigType=$t}}
  Need ($null -ne $sigType -and $sigType.IsPublic -and $sigType.IsSealed -and -not $sigType.Assembly.IsDynamic -and -not $sigType.Assembly.Location -and [object]::ReferenceEquals([Runtime.Loader.AssemblyLoadContext]::GetLoadContext($sigType.Assembly),[Runtime.Loader.AssemblyLoadContext]::Default))
  foreach($a in $before){Need (-not [object]::ReferenceEquals($a,$sigType.Assembly))}
  foreach($t in $types){Need ([object]::ReferenceEquals($t.Assembly,$sigType.Assembly))}
  $null=LoadedName 'Microsoft.CodeAnalysis' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.dll'))
  $null=LoadedName 'Microsoft.CodeAnalysis.CSharp' ([IO.Path]::Combine($base,'Microsoft.CodeAnalysis.CSharp.dll'))
  RecheckHeld $refMap $refDir
  $phase='named-file-module-export-observe'
  $invoked=$true;$row=$sigType::ObserveDormant()
  Need ($null -ne $row -and $row.NamedSHA256 -cmatch '\A[a-f0-9]{64}\z' -and $row.Bytes -gt 0 -and $row.Bytes -le 67108864 -and $row.Amd64Native -and $row.NamedPhysicalEquivalent -and $row.ModulePathCorrespondence -and $row.ExportAddressCorrespondence -and -not $row.CatalogProved -and -not $row.LoadedBytesProved -and -not $row.RoleAdmitted)
  Need ($row.SignatureCategory -cin @('microsoft-chain-observed','other-publisher-or-chain','selected-signer-ambiguous','unsigned','revocation-unverified','root-untrusted','digest-invalid','other-refused','embedded-absent-skipped'))
  Need ($row.SignerSHA256 -cmatch '\A([a-f0-9]{64})?\z' -and $row.PublisherFacts -cmatch '\A[A-Za-z0-9-]{0,400}\z')
  if(-not $row.EmbeddedCertificate){Need ($row.SignatureCategory -ceq 'embedded-absent-skipped' -and -not $row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 0 -and $row.PublisherFacts.Length -eq 0)}
  else{Need ($row.SignatureCategory -cne 'embedded-absent-skipped')}
  if($row.SignatureCategory -cin @('microsoft-chain-observed','other-publisher-or-chain')){Need ($row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 64)}
  elseif($row.SignatureCategory -ceq 'selected-signer-ambiguous'){Need ($row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 0)}
  else{Need (-not $row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 0)}
  Need ($row.Bytes -eq 2541760 -and $row.NamedSHA256 -ceq 'f47edd6fd2263b2d0336b4e0d37e4ff28c1186e4345befbb5dda2998884858cf' -and $row.EmbeddedCertificate -and $row.SelectedSignatureWindowsTrusted -and $row.SignatureCategory -ceq 'other-publisher-or-chain' -and $row.SignerSHA256 -ceq 'f9f79c63129cea9dbdcbba3502a11ba7665922ecf9124c9e2fe301ce6367ecd5')
  Need ($row.PublisherFacts -ceq 'cn1-cm0-cw1-nd0-org1-om1-eku1-cs1-wc1-n3-self1-chain0-leaff9f79c63129cea9dbdcbba3502a11ba7665922ecf9124c9e2fe301ce6367ecd5-issuer3727f477eff0fde6c1707eaec91575888ccd9f429f9810e44db39552c8c7e78d-termdf545bf919a2439c36983b54cdfc903dfa4f37d3996d8d84b4c31eec6f3c163e')
  Need ($row.TbsFacts -cmatch '\AleafTbs=[a-f0-9]{64} issuerTbs=([a-f0-9]{64}) terminalTbs=[a-f0-9]{64} adjacent=true leafCA=false issuerCA=true terminalCA=true issuerLabel=(?:production2026|production2026-rsa2048-sha256|other) issuerOrgMicrosoft=true terminalName2010=true officialProduction2026TbsMatch=([01])\z')
  Need ($Matches[2] -ceq ([int]($Matches[1] -ceq 'c51500334cf6b4ae7e47fff840d846f6724f7b8cc3d11facbdf0b30fc56c41cf')).ToString([Globalization.CultureInfo]::InvariantCulture))
  $phase='closure';RecheckHeld $refMap $refDir
  Need ((SetDigest $held 'HUB-NTDLL-NAMED-OBSERVATION-HELPER-V1') -ceq $compilerDigest)
  [Console]::WriteLine('::notice title=HUB_NTDLL_NAMED_OBSERVATION::bytes='+$row.Bytes.ToString([Globalization.CultureInfo]::InvariantCulture)+' sha='+$row.NamedSHA256+' amd64Native=true embedded='+[int]$row.EmbeddedCertificate+' namedPhysical=true modulePath=true exportAddress=true selectedTrust='+[int]$row.SelectedSignatureWindowsTrusted+' category='+$row.SignatureCategory+' signer='+$row.SignerSHA256+' facts='+$row.PublisherFacts+' catalog=false loadedBytes=false role=false release=false')
  [Console]::WriteLine('::notice title=HUB_NTDLL_SELECTED_CHAIN_TBS::'+$row.TbsFacts+' samePriorNamedAndDER=true selectedTrust=true catalog=false loadedBytes=false role=false release=false')
  [Console]::WriteLine('HUB_NTDLL_NAMED_OBSERVATION_OK ntCall=false catalog=false loadedBytes=false role=false release=false')
  exit 0
}catch{
  # On uncertain native owner state retain the exact provider/source streams as well; no forced release/retry.
  if($invoked){
    try{$parked=($null -eq $sigType -or $sigType::Parked)}catch{$parked=$true}
    if($parked){$global:HubNtdllNamedObservationProviderPark=$held}
  }
  [Console]::WriteLine('HUB_NTDLL_NAMED_OBSERVATION_REFUSED phase='+$phase+' parked='+[int]$parked);exit 1
}finally{if(-not $parked){foreach($x in $held.Values){$x.stream.Dispose()}}}
