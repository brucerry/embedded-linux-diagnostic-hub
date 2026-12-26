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
  $m=$null;if($keep){Need ($cap -le 2097152);$m=[IO.MemoryStream]::new()}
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
function HoldOne([string]$key,[string]$p,[long]$cap=268435456){
  Need ($cap -gt 0 -and $cap -le 268435456)
  Need ($held.Count -lt 256 -and -not $held.ContainsKey($key))
  PlainPath $p $false;$i=[IO.FileInfo]::new($p)
  Need ($i.Exists -and $i.Length -gt 0 -and $i.Length -le $cap -and $budget.total -le 536870912-$i.Length)
  $stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    $sha=HashHeld $stream $i.Length
    PlainPath $p $false;$j=[IO.FileInfo]::new($p);Need ($j.Length -eq $i.Length -and $j.LastWriteTimeUtc -eq $i.LastWriteTimeUtc)
    $held.Add($key,[pscustomobject]@{path=$p;stream=$stream;bytes=$i.Length;sha=$sha;stamp=$i.LastWriteTimeUtc;cap=$cap})
    $budget.total+=$i.Length
  }catch{$stream.Dispose();throw}
}
function RefRoster([string]$dir){
  PlainPath $dir $true
  $map=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  $folded=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach($p in [IO.Directory]::EnumerateFileSystemEntries($dir)){
    $name=[IO.Path]::GetFileName($p)
    Need ($map.Count -lt 246 -and $name -cmatch '\A[A-Za-z0-9._-]{5,128}\.dll\z' -and $folded.Add($name) -and $p -ceq [IO.Path]::Combine($dir,$name))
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
    $v=ReadBounded $x.path $x.cap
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
  Need ($v.bytes -eq 43733 -and $v.sha -ceq 'bcee25a08cd582c7b8c9904b370a740d07120bec78791f3bd120834aeeb14816' -and $v.sha -ceq $held['src/signature-helper'].sha)
  $txt=[Text.UTF8Encoding]::new($false,$true).GetString($v.raw)
  Need ([Regex]::Matches($txt,'(?m)^\s*static readonly bool NtdllNamedObservationApproved=true;$').Count -eq 1)
  $phase='sdk-entry-abi'
  $sdk='C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0\um'
  $texts=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  $original=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  foreach($name in @('winnt.h','memoryapi.h')){
    $sdkPath=[IO.Path]::Combine($sdk,$name);HoldOne ('sdk/'+$name) $sdkPath 2097152
    $sv=ReadBounded $sdkPath 2097152 $true;Need ($sv.sha -ceq $held['sdk/'+$name].sha -and $sv.bytes -eq $held['sdk/'+$name].bytes)
    $st=[Text.UTF8Encoding]::new($false,$true).GetString($sv.raw);$original.Add($name,$st)
    $texts.Add($name,([Regex]::Replace([Regex]::Replace($st,'//[^\r\n]*',''),'\s+',' ').Trim()))
  }
  # The exact public SDK declaration sequence is matched against the held actual installed header.
  # This is structural ABI evidence, not SDK package signature or loader provenance.
  Need ([Regex]::Matches($texts['winnt.h'],[Regex]::Escape('typedef struct _MEMORY_BASIC_INFORMATION { PVOID BaseAddress; PVOID AllocationBase; DWORD AllocationProtect; #if defined (_WIN64) WORD PartitionId; #endif SIZE_T RegionSize; DWORD State; DWORD Protect; DWORD Type; } MEMORY_BASIC_INFORMATION, *PMEMORY_BASIC_INFORMATION;')).Count -eq 1)
  Need ([Regex]::Matches($texts['winnt.h'],[Regex]::Escape('typedef struct _IMAGE_LOAD_CONFIG_CODE_INTEGRITY { WORD Flags; WORD Catalog; DWORD CatalogOffset; DWORD Reserved; } IMAGE_LOAD_CONFIG_CODE_INTEGRITY, *PIMAGE_LOAD_CONFIG_CODE_INTEGRITY;')).Count -eq 1)
  Need ([Regex]::Matches($texts['winnt.h'],[Regex]::Escape('typedef struct _IMAGE_LOAD_CONFIG_DIRECTORY64 { DWORD Size; DWORD TimeDateStamp; WORD MajorVersion; WORD MinorVersion; DWORD GlobalFlagsClear; DWORD GlobalFlagsSet; DWORD CriticalSectionDefaultTimeout; ULONGLONG DeCommitFreeBlockThreshold; ULONGLONG DeCommitTotalFreeThreshold; ULONGLONG LockPrefixTable; ULONGLONG MaximumAllocationSize; ULONGLONG VirtualMemoryThreshold; ULONGLONG ProcessAffinityMask; DWORD ProcessHeapFlags; WORD CSDVersion; WORD DependentLoadFlags; ULONGLONG EditList; ULONGLONG SecurityCookie; ULONGLONG SEHandlerTable; ULONGLONG SEHandlerCount; ULONGLONG GuardCFCheckFunctionPointer; ULONGLONG GuardCFDispatchFunctionPointer; ULONGLONG GuardCFFunctionTable; ULONGLONG GuardCFFunctionCount; DWORD GuardFlags; IMAGE_LOAD_CONFIG_CODE_INTEGRITY CodeIntegrity; ULONGLONG GuardAddressTakenIatEntryTable; ULONGLONG GuardAddressTakenIatEntryCount; ULONGLONG GuardLongJumpTargetTable; ULONGLONG GuardLongJumpTargetCount; ULONGLONG DynamicValueRelocTable; ULONGLONG CHPEMetadataPointer; ULONGLONG GuardRFFailureRoutine; ULONGLONG GuardRFFailureRoutineFunctionPointer; DWORD DynamicValueRelocTableOffset; WORD DynamicValueRelocTableSection; WORD Reserved2; ULONGLONG GuardRFVerifyStackPointerFunctionPointer; DWORD HotPatchTableOffset;')).Count -eq 1)
  Need ([Regex]::Matches($texts['memoryapi.h'],[Regex]::Escape('SIZE_T WINAPI VirtualQuery( _In_opt_ LPCVOID lpAddress, _Out_writes_bytes_to_(dwLength,return) PMEMORY_BASIC_INFORMATION lpBuffer, _In_ SIZE_T dwLength );')).Count -eq 1)
  Need ([Regex]::Matches($texts['memoryapi.h'],[Regex]::Escape('BOOL WINAPI ReadProcessMemory( _In_ HANDLE hProcess, _In_ LPCVOID lpBaseAddress, _Out_writes_bytes_to_(nSize,*lpNumberOfBytesRead) LPVOID lpBuffer, _In_ SIZE_T nSize, _Out_opt_ SIZE_T* lpNumberOfBytesRead );')).Count -eq 1)
  foreach($macro in @('MEM_COMMIT=00001000','MEM_IMAGE=01000000','PAGE_EXECUTE_READ=20')){
    $parts=$macro.Split('=');Need ([Regex]::Matches($original['winnt.h'],('(?m)^[ \t]*#define[ \t]+'+$parts[0]+'[ \t]+0x'+$parts[1]+'[ \t]*\r?$')).Count -eq 1)
  }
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
  Need ($row.Bytes -eq 2541760 -and $row.NamedSHA256 -ceq 'f47edd6fd2263b2d0336b4e0d37e4ff28c1186e4345befbb5dda2998884858cf' -and $row.EntryWindow32ExactTwice -and $row.EntryConfigFacts -cmatch '\A(config-absent|config-fields-unknown|config-dynamic-(zero|nonzero)-hotpatch-(zero|nonzero))\z')
  Need ($row.SignatureCategory -cin @('microsoft-chain-observed','other-publisher-or-chain','selected-signer-ambiguous','unsigned','revocation-unverified','root-untrusted','digest-invalid','other-refused','embedded-absent-skipped'))
  Need ($row.SignerSHA256 -cmatch '\A([a-f0-9]{64})?\z' -and $row.PublisherFacts -cmatch '\A[A-Za-z0-9-]{0,400}\z')
  if(-not $row.EmbeddedCertificate){Need ($row.SignatureCategory -ceq 'embedded-absent-skipped' -and -not $row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 0 -and $row.PublisherFacts.Length -eq 0)}
  else{Need ($row.SignatureCategory -cne 'embedded-absent-skipped')}
  if($row.SignatureCategory -cin @('microsoft-chain-observed','other-publisher-or-chain')){Need ($row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 64)}
  elseif($row.SignatureCategory -ceq 'selected-signer-ambiguous'){Need ($row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 0)}
  else{Need (-not $row.SelectedSignatureWindowsTrusted -and $row.SignerSHA256.Length -eq 0)}
  $phase='closure';RecheckHeld $refMap $refDir
  Need ((SetDigest $held 'HUB-NTDLL-NAMED-OBSERVATION-HELPER-V1') -ceq $compilerDigest)
  [Console]::WriteLine('::notice title=HUB_NTDLL_NAMED_OBSERVATION::bytes='+$row.Bytes.ToString([Globalization.CultureInfo]::InvariantCulture)+' sha='+$row.NamedSHA256+' amd64Native=true embedded='+[int]$row.EmbeddedCertificate+' namedPhysical=true modulePath=true exportAddress=true selectedTrust='+[int]$row.SelectedSignatureWindowsTrusted+' category='+$row.SignatureCategory+' signer='+$row.SignerSHA256+' facts='+$row.PublisherFacts+' entryWindow32ExactTwice=true entryNoStaticRelocOverlap=true entryPageNonwriteExec=true config='+$row.EntryConfigFacts+' wholeFunction=false catalog=false loadedBytes=false role=false release=false')
  [Console]::WriteLine('HUB_NTDLL_NAMED_OBSERVATION_OK entryWindow32ExactTwice=true ntCall=false catalog=false loadedBytes=false role=false release=false')
  exit 0
}catch{
  # On uncertain native owner state retain the exact provider/source streams as well; no forced release/retry.
  if($invoked){
    try{$parked=($null -eq $sigType -or $sigType::Parked)}catch{$parked=$true}
    if($parked){$global:HubNtdllNamedObservationProviderPark=$held}
  }
  $entry='not-invoked';if($invoked){try{$candidate=$sigType::EntryPhase;if($candidate -cin @('prior-custody','exact-named-pin','entry-raw','entry-reloc','entry-config','entry-page-before','entry-read','entry-page-after','entry-bytes')){$entry=$candidate}else{$entry='unknown'}}catch{$entry='unknown'}}
  [Console]::WriteLine('HUB_NTDLL_NAMED_OBSERVATION_REFUSED phase='+$phase+' entry='+$entry+' parked='+[int]$parked);exit 1
}finally{if(-not $parked){foreach($x in $held.Values){$x.stream.Dispose()}}}
