# Fixed three named public stock unverified RSA public signature descriptor and prospective preimage hash only. No type discovery/import/native/compile/key or product operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterBclMapRsaDescriptorApproved=$true
if(-not $ownerGetterBclMapRsaDescriptorApproved){[Console]::WriteLine('HUB_GETTER_BCL_MAP_RSA_DESCRIPTOR_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-bcl-map-rsa-descriptor-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
function PlainFixedPath([string]$p,[bool]$dir){
  NeedBcl ($p -and $p.Length -le 512 -and [IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p)
  $root=[IO.Path]::GetPathRoot($p);NeedBcl ($root -cmatch '\A[A-Z]:\\\z')
  $ra=[IO.File]::GetAttributes($root);NeedBcl (($ra -band [IO.FileAttributes]::Directory) -and -not ($ra -band [IO.FileAttributes]::ReparsePoint))
  if($p -ceq $root){NeedBcl $dir;return}
  $parts=$p.Substring($root.Length).Split([char]92);$current=$root
  for($i=0;$i -lt $parts.Length;$i++){
    $leaf=$parts[$i];NeedBcl ($leaf -and $leaf -cnotin @('.','..') -and $leaf -notmatch '[~:*?"<>|]' -and -not $leaf.EndsWith('.') -and -not $leaf.EndsWith(' '))
    $current=[IO.Path]::Combine($current,$leaf);$a=[IO.File]::GetAttributes($current)
    NeedBcl (-not ($a -band [IO.FileAttributes]::ReparsePoint) -and (($a -band [IO.FileAttributes]::Directory) -ne 0) -eq ($i -lt $parts.Length-1 -or $dir))
  }
}
function LiveFixed{NeedBcl ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
function TrustedFixedSid([string]$sid){return ($sid -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))}
function FixedStockFacts([string]$p,[bool]$dir,[bool]$drive=$false){
  LiveFixed;PlainFixedPath $p $dir
  $i=if($dir){[IO.DirectoryInfo]::new($p)}else{[IO.FileInfo]::new($p)}
  $i.Refresh();NeedBcl ($i.Exists -and $i.FullName -ceq $p -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint))
  $acl=[IO.FileSystemAclExtensions]::GetAccessControl($i)
  NeedBcl (TrustedFixedSid ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value))
  $rights=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  if(-not $drive){$rights=$rights -bor [Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete}
  foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $rights) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){NeedBcl (TrustedFixedSid $r.IdentityReference.Value)}
  }
  $size=if($dir){0}else{$i.Length};NeedBcl ($dir -or ($size -gt 0 -and $size -le 134217728))
  return [pscustomobject]@{path=$p;dir=$dir;bytes=[long]$size;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;attrs=$i.Attributes;acl=$acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access -bor [Security.AccessControl.AccessControlSections]::Owner -bor [Security.AccessControl.AccessControlSections]::Group)}
}
function FixedFactsEqual($a,$b){return ($a.path -ceq $b.path -and $a.dir -eq $b.dir -and $a.bytes -eq $b.bytes -and $a.created -eq $b.created -and $a.written -eq $b.written -and $a.attrs -eq $b.attrs -and $a.acl -ceq $b.acl)}
function FixedRootFacts{
  $items=[Collections.Generic.List[object]]::new()
  foreach($p in @('C:\','C:\Program Files','C:\Program Files\PowerShell','C:\Program Files\PowerShell\7')){
    $items.Add((FixedStockFacts $p $true ($p -ceq 'C:\')))
  }
  return ,$items.ToArray()
}
function RecheckFixedRoots{
  $now=FixedRootFacts;NeedBcl ($now.Count -eq 4 -and $co.roots.Count -eq 4)
  for($i=0;$i -lt 4;$i++){NeedBcl (FixedFactsEqual $now[$i] $co.roots[$i])}
  NeedBcl ([Environment]::ProcessPath -ceq $selected)
}
function GetFixedNamedMapRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Collections.Specialized')
}
function SameAssemblySet($before,$after){
  NeedBcl ($before.Length -gt 0 -and $before.Length -eq $after.Length -and $after.Length -le 512)
  foreach($one in $before){$count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  foreach($one in $after){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
}
function FixedHashHeld($r){
  LiveFixed;NeedBcl ($null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and
    $r.stream.Length -eq $r.facts.bytes -and $r.facts.bytes -gt 0 -and $r.facts.bytes -le 134217728 -and -not $co.hashPending -and $null -eq $co.hash)
  $co.hashPending=$true;$r.stream.Position=0
  $co.hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $buf=[byte[]]::new(65536);$at=0L
  while($at -lt $r.facts.bytes){LiveFixed;$n=$r.stream.Read($buf,0,[int][Math]::Min($buf.Length,$r.facts.bytes-$at));NeedBcl ($n -gt 0 -and $at -le $r.facts.bytes-$n);$co.hash.AppendData($buf,0,$n);$at+=$n}
  NeedBcl ($r.stream.ReadByte() -eq -1 -and $r.stream.Length -eq $r.facts.bytes)
  $sha=[Convert]::ToHexString($co.hash.GetHashAndReset()).ToLowerInvariant();NeedBcl ($sha -cmatch '\A[a-f0-9]{64}\z')
  $co.hash.Dispose();$co.hash=$null;$co.hashPending=$false
  return $sha
}
function GetFixedPePins{
  return ,@(
    [pscustomobject]@{bytes=16033616L;sha='d13612758547cc809930abb1c3ed60e147576b9d6805d4484c9778952b778a23'},
    [pscustomobject]@{bytes=19674936L;sha='f650c1e47a91991bb2abea37f1cbd3bc73c17d28c096d91f25896f37e0c34fcf'},
    [pscustomobject]@{bytes=104232L;sha='f96241cf3a366a04abf89c841770fdc138c19040d6ebaa1365e1d56819a097bf'})
}
function ReadPeSlice($src,[long]$at,[int]$count){
  LiveFixed;NeedBcl ($src.length -is [long] -and $src.length -gt 0 -and $src.length -le 134217728L -and $at -ge 0L -and $count -ge 1 -and $count -le 4096 -and $at -le $src.length-[long]$count -and $src.read -is [long] -and $src.read -ge 0L -and $src.read -le 8984L-[long]$count)
  $buf=[byte[]]::new($count)
  if($src.kind -ceq 'synthetic'){
    NeedBcl ($src.index -eq -1 -and $null -eq $src.row -and $src.fixture -is [byte[]] -and $src.fixture.Length -eq $src.length -and $src.length -le 4096L)
    for($i=0;$i -lt $count;$i++){$buf[$i]=$src.fixture[[int]($at+[long]$i)]}
  }else{
    NeedBcl ($src.kind -ceq 'held' -and $null -eq $src.fixture -and $src.index -ge 0 -and $src.index -lt 3 -and $co.held.Count -eq 3 -and -not $co.pending -and -not $co.hashPending)
    $r=$src.row;NeedBcl ([object]::ReferenceEquals($r,$co.held[$src.index]) -and $r.facts.bytes -eq $src.length -and $r.sha -ceq $pePins[$src.index].sha -and $r.facts.bytes -eq $pePins[$src.index].bytes -and $null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length)
    $r.stream.Position=$at;$used=0
    while($used -lt $count){
      LiveFixed;NeedBcl (-not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length -and $r.stream.Position -eq $at+[long]$used)
      $n=$r.stream.Read($buf,$used,$count-$used);NeedBcl ($n -gt 0 -and $n -le $count-$used);$used+=$n
    }
    NeedBcl ($r.stream.Position -eq $at+[long]$count -and $r.stream.Length -eq $src.length -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
  }
  $src.read=[long]($src.read+[long]$count);LiveFixed;return ,$buf
}
function PeU16([byte[]]$b,[int]$i){
  NeedBcl ($i -ge 0 -and $i -le $b.Length-2)
  return [long]([long]$b[$i]+256L*[long]$b[$i+1])
}
function PeU32([byte[]]$b,[int]$i){
  NeedBcl ($i -ge 0 -and $i -le $b.Length-4)
  return [long]([long]$b[$i]+256L*[long]$b[$i+1]+65536L*[long]$b[$i+2]+16777216L*[long]$b[$i+3])
}
function GetPePresence($src){
  $length=$src.length;NeedBcl ($length -is [long] -and $length -ge 64L -and $src.read -eq 0L -and $src.records -eq 0 -and $null -eq $src.descriptor -and $null -eq $src.image)
  $dos=ReadPeSlice $src 0L 64;NeedBcl ((PeU16 $dos 0) -eq 0x5a4dL)
  $nt=PeU32 $dos 60;NeedBcl ($nt -ge 64L -and $nt -le 1048576L -and $nt -le $length-24L)
  $head=ReadPeSlice $src $nt 24;NeedBcl ((PeU32 $head 0) -eq 0x4550L)
  $sections=PeU16 $head 6;$optSize=PeU16 $head 20
  NeedBcl ($sections -ge 1L -and $sections -le 96L -and $optSize -ge 2L -and $optSize -le 4096L -and ((PeU16 $head 22) -band 2L) -eq 2L)
  $optAt=$nt+24L;NeedBcl ($optAt -le $length-$optSize)
  $opt=ReadPeSlice $src $optAt ([int]$optSize);$magic=PeU16 $opt 0
  if($magic -eq 0x10bL){$countAt=92;$dirAt=96}elseif($magic -eq 0x20bL){$countAt=108;$dirAt=112}else{NeedBcl $false}
  NeedBcl ($optSize -ge [long]$dirAt+40L)
  $dirs=PeU32 $opt $countAt;NeedBcl ($dirs -ge 5L -and $dirs -le 16L -and [long]$dirAt+8L*$dirs -le $optSize)
  $sizeHeaders=PeU32 $opt 60;$sectAt=$optAt+$optSize;$sectBytes=40L*$sections
  NeedBcl ($sectAt -le $length-$sectBytes -and $sizeHeaders -ge $sectAt+$sectBytes -and $sizeHeaders -le $length)
  $sec=ReadPeSlice $src $sectAt ([int]$sectBytes)
  $starts=[long[]]::new([int]$sections);$ends=[long[]]::new([int]$sections);$maxRaw=$sizeHeaders
  for($i=0;$i -lt $sections;$i++){
    LiveFixed;$n=PeU32 $sec (40*$i+16);$p=PeU32 $sec (40*$i+20)
    if($n -eq 0L){continue}
    NeedBcl ($p -ge $sizeHeaders -and $n -le $length -and $p -le $length-$n)
    $end=$p+$n
    for($j=0;$j -lt $i;$j++){if($ends[$j] -ne 0L){NeedBcl ($end -le $starts[$j] -or $p -ge $ends[$j])}}
    $starts[$i]=$p;$ends[$i]=$end;if($end -gt $maxRaw){$maxRaw=$end}
  }
  $certAt=PeU32 $opt ($dirAt+32);$certSize=PeU32 $opt ($dirAt+36)
  $src.image=[pscustomobject]@{length=$length;headers=$sizeHeaders;checksum=$optAt+64L;security=$optAt+[long]$dirAt+32L;starts=$starts;ends=$ends;certAt=$certAt;certSize=$certSize}
  if($certAt -eq 0L -and $certSize -eq 0L){return 'absent'}
  NeedBcl ($certAt -ge $maxRaw -and $certSize -ge 8L -and $certSize -le 4194304L -and $certSize -le $length -and $certAt -le $length-$certSize -and ($certAt -band 7L) -eq 0L -and ($certSize -band 7L) -eq 0L)
  # Only certificate record headers and outer alignment padding, never bCertificate.
  $used=0L;$records=0
  while($used -lt $certSize){
    LiveFixed;NeedBcl ($records -lt 64 -and $used -le $certSize-8L)
    $record=ReadPeSlice $src ($certAt+$used) 8
    $dw=PeU32 $record 0;$revision=PeU16 $record 4;$type=PeU16 $record 6
    NeedBcl ($dw -gt 8L -and $dw -le $certSize-$used -and $revision -in @(0x100L,0x200L) -and $type -in @(1L,2L,4L))
    $rounded=($dw+7L) -band (-8L);NeedBcl ($rounded -ge $dw -and $rounded -le $certSize-$used)
    $pad=$rounded-$dw
    if($pad -gt 0L){
      NeedBcl ($pad -le 7L);$b=ReadPeSlice $src ($certAt+$used+$dw) ([int]$pad)
      foreach($v in $b){NeedBcl ($v -eq 0)}
    }
    if($records -eq 0){$src.descriptor=[pscustomobject]@{at=$certAt+$used;dw=$dw;revision=$revision;type=$type;pad=$pad}}else{$src.descriptor=$null}
    $used+=$rounded;$records++
  }
  NeedBcl ($records -ge 1 -and $used -eq $certSize);$src.records=$records;return 'present'
}
function PutPeLE([byte[]]$b,[int]$i,[int]$width,[long]$v){
  NeedBcl ($width -in @(2,4) -and $i -ge 0 -and $i -le $b.Length-$width -and $v -ge 0L -and $v -le 4294967295L -and ($width -eq 4 -or $v -le 65535L))
  for($k=0;$k -lt $width;$k++){$b[$i+$k]=[byte](($v -shr (8*$k)) -band 255L)}
}
function NewPeFixture([bool]$plus,[int]$records){
  NeedBcl ($records -ge 0 -and $records -le 65)
  $b=[byte[]]::new(4096);$optSize=if($plus){240}else{224};$dirAt=if($plus){112}else{96}
  PutPeLE $b 0 2 0x5a4dL;PutPeLE $b 60 4 64L;PutPeLE $b 64 4 0x4550L;PutPeLE $b 70 2 1L
  PutPeLE $b 84 2 $optSize;PutPeLE $b 86 2 2L;PutPeLE $b 88 2 $(if($plus){0x20bL}else{0x10bL})
  PutPeLE $b 148 4 512L;PutPeLE $b (88+$dirAt-4) 4 16L
  $sect=88+$optSize;PutPeLE $b ($sect+16) 4 128L;PutPeLE $b ($sect+20) 4 512L
  if($records -gt 0){
    PutPeLE $b (88+$dirAt+32) 4 640L;PutPeLE $b (88+$dirAt+36) 4 (16L*$records)
    for($i=0;$i -lt $records;$i++){
      $at=640+16*$i;PutPeLE $b $at 4 $(if($i -eq 0){9L}else{16L})
      PutPeLE $b ($at+4) 2 0x200L;PutPeLE $b ($at+6) 2 2L;$b[$at+8]=0xa5
    }
  }
  return ,$b
}
function PurePePresence([byte[]]$b){
  $src=[pscustomobject]@{kind='synthetic';index=-1;row=$null;fixture=$b;length=[long]$b.Length;read=0L;records=0;descriptor=$null;image=$null}
  return (GetPePresence $src)
}
function ExpectPeRefusal([byte[]]$b){
  $caught=$false
  try{$null=PurePePresence $b}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true}
  NeedBcl $caught
}
function RunPePureControls{
  NeedBcl ((PurePePresence (NewPeFixture $false 0)) -ceq 'absent')
  NeedBcl ((PurePePresence (NewPeFixture $true 0)) -ceq 'absent')
  NeedBcl ((PurePePresence (NewPeFixture $false 2)) -ceq 'present')
  NeedBcl ((PurePePresence (NewPeFixture $true 1)) -ceq 'present')
  # Independent fixed corruptions on fresh synthetic PE32+ one-record fixture.
  foreach($c in @(@(0,2,0L),@(60,4,1048577L),@(64,4,0L),@(84,2,1L),@(88,2,0L),@(196,4,4L),@(148,4,100L),@(348,4,400L),@(232,4,0L),@(232,4,4096L),@(232,4,641L),@(232,4,512L),@(640,4,8L),@(640,4,17L),@(644,2,0L),@(646,2,3L),@(649,2,1L),@(236,4,24L))){
    $b=NewPeFixture $true 1;PutPeLE $b $c[0] $c[1] $c[2];ExpectPeRefusal $b
  }
  $b=NewPeFixture $true 1;PutPeLE $b 70 2 2L;PutPeLE $b 384 4 128L;PutPeLE $b 388 4 512L;ExpectPeRefusal $b
  ExpectPeRefusal (NewPeFixture $true 65)
}
function ReadPeRecordBody($src){
  LiveFixed;NeedBcl ($src.kind -ceq 'held' -and $src.records -eq 1 -and $null -ne $src.descriptor -and $src.descriptor.revision -eq 0x200L -and $src.descriptor.type -eq 2L -and $src.descriptor.dw -gt 8L -and $src.descriptor.dw -le 1048584L)
  $d=$src.descriptor;$at=$d.at+8L;$len=$d.dw-8L
  NeedBcl ($d.at -ge 0L -and $at -ge $d.at -and $len -gt 0L -and $at -le $src.length-$len -and $d.pad -ge 0L -and $d.pad -le 7L -and (($d.dw+$d.pad) -band 7L) -eq 0L)
  NeedBcl ($src.index -ge 0 -and $src.index -lt 3 -and $co.held.Count -eq 3 -and -not $co.pending -and -not $co.hashPending)
  $r=$src.row;NeedBcl ([object]::ReferenceEquals($r,$co.held[$src.index]) -and $r.facts.bytes -eq $src.length -and $r.sha -ceq $pePins[$src.index].sha -and $r.facts.bytes -eq $pePins[$src.index].bytes -and $null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length)
  $buf=[byte[]]::new([int]$len);$r.stream.Position=$at;$used=0
  while($used -lt $buf.Length){
    LiveFixed;NeedBcl (-not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length -and $r.stream.Position -eq $at+[long]$used)
    $want=[Math]::Min(65536,$buf.Length-$used);$n=$r.stream.Read($buf,$used,$want);NeedBcl ($n -gt 0 -and $n -le $want);$used+=$n
  }
  LiveFixed;NeedBcl ($r.stream.Position -eq $at+$len -and $r.stream.Length -eq $src.length -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
  return ,$buf
}
function DerCursor([long]$at,[long]$end){
  NeedBcl ($at -ge 0L -and $end -ge $at -and $end -le 1048576L)
  return [pscustomobject]@{at=$at;end=$end}
}
function DerNext($st,$c,[int]$expected){
  LiveFixed;NeedBcl ($st.raw -is [byte[]] -and $st.raw.Length -gt 0 -and $st.raw.Length -le 1048576 -and $st.count -ge 0 -and $st.count -lt 2048 -and $c.at -ge 0L -and $c.end -le $st.raw.Length -and $c.at -le $c.end-2L)
  $b=$st.raw;$start=[long]$c.at;$p=$start;$tag=[int]$b[[int]$p];$p++
  NeedBcl ($tag -ne 0 -and ($tag -band 31) -ne 31 -and ($expected -eq -1 -or $tag -eq $expected))
  $first=[int]$b[[int]$p];$p++;$len=0L
  if($first -lt 128){$len=[long]$first}else{
    $n=$first -band 127;NeedBcl ($n -ge 1 -and $n -le 4 -and $p -le $c.end-[long]$n -and $b[[int]$p] -ne 0)
    for($i=0;$i -lt $n;$i++){$len=$len*256L+[long]($b[[int]$p]);$p++}
    NeedBcl ($len -ge 128L)
  }
  NeedBcl ($len -ge 0L -and $len -le $c.end-$p)
  $end=$p+$len;$c.at=$end;$st.count++;return [pscustomobject]@{tag=$tag;start=$start;value=$p;end=$end;len=$len}
}
function DerChild($t){return (DerCursor $t.value $t.end)}
function DerEnd($c){NeedBcl ($c.at -eq $c.end)}
function DerTag($st,$c){NeedBcl ($c.at -lt $c.end);return [int]$st.raw[[int]$c.at]}
function DerSmallInt($st,$c,[int]$expected){
  $t=DerNext $st $c 2;NeedBcl ($t.len -eq 1L -and $st.raw[[int]$t.value] -eq $expected)
}
function DerSerial($st,$c){
  $t=DerNext $st $c 2;NeedBcl ($t.len -ge 1L -and $t.len -le 20L)
  $a=[int]$st.raw[[int]$t.value];NeedBcl (($a -band 128) -eq 0)
  if($a -eq 0){NeedBcl ($t.len -gt 1L -and ($st.raw[[int]($t.value+1L)] -band 128) -ne 0)}
  return $t
}
function DerOid($st,$c){
  $t=DerNext $st $c 6;NeedBcl ($t.len -ge 1L -and $t.len -le 64L)
  $run=0
  for($p=$t.value;$p -lt $t.end;$p++){
    $v=[int]$st.raw[[int]$p];NeedBcl ($run -lt 10 -and ($run -ne 0 -or $v -ne 128));$run++
    if(($v -band 128) -eq 0){$run=0}
  }
  NeedBcl ($run -eq 0);return $t
}
function DerOidExact($st,$c,[byte[]]$want){
  $t=DerOid $st $c;NeedBcl ($t.len -eq $want.Length)
  for($i=0;$i -lt $want.Length;$i++){NeedBcl ($st.raw[[int]($t.value+[long]$i)] -eq $want[$i])}
}
function DerAlgorithm($st,$c){
  $t=DerNext $st $c 0x30;$q=DerChild $t;$null=DerOid $st $q
  if($q.at -lt $q.end){$null=DerNext $st $q -1};DerEnd $q
}
function DerName($st,$c){
  $t=DerNext $st $c 0x30;NeedBcl ($t.len -gt 0L -and $t.end-$t.start -le 16384L);return $t
}
function DerRawEqual($st,$a,$b){
  $n=$a.end-$a.start;if($n -ne $b.end-$b.start){return $false}
  NeedBcl ($n -gt 0L -and $n -le 16384L)
  for($i=0L;$i -lt $n;$i++){
    if(($i -band 255L) -eq 0L){LiveFixed}
    if($st.raw[[int]($a.start+$i)] -ne $st.raw[[int]($b.start+$i)]){return $false}
  }
  return $true
}
function DerCert($st,$c){
  $cert=DerNext $st $c 0x30;NeedBcl ($cert.end-$cert.start -le 65536L);$q=DerChild $cert
  $tbs=DerNext $st $q 0x30;DerAlgorithm $st $q
  $sig=DerNext $st $q 3;NeedBcl ($sig.len -ge 2L -and $st.raw[[int]$sig.value] -le 7);DerEnd $q
  $t=DerChild $tbs;$version=0
  if((DerTag $st $t) -eq 0xa0){
    $v=DerChild (DerNext $st $t 0xa0);$x=DerNext $st $v 2
    NeedBcl ($x.len -eq 1L -and $st.raw[[int]$x.value] -in @(1,2));$version=[int]$st.raw[[int]$x.value];DerEnd $v
  }
  $serial=DerSerial $st $t;DerAlgorithm $st $t;$issuer=DerName $st $t
  $null=DerNext $st $t 0x30;$null=DerNext $st $t 0x30;$spki=DerNext $st $t 0x30
  foreach($k in @(0x81,0x82)){
    if($t.at -lt $t.end -and (DerTag $st $t) -eq $k){
      NeedBcl ($version -ge 1);$u=DerNext $st $t $k;NeedBcl ($u.len -ge 1L -and $st.raw[[int]$u.value] -le 7)
    }
  }
  if($t.at -lt $t.end -and (DerTag $st $t) -eq 0xa3){
    NeedBcl ($version -eq 2);$q=DerChild (DerNext $st $t 0xa3);$null=DerNext $st $q 0x30;DerEnd $q
  }
  DerEnd $t;return [pscustomobject]@{cert=$cert;issuer=$issuer;serial=$serial;tbs=$tbs;spki=$spki}
}
function GetDerCandidate([byte[]]$body,[long]$externalPad,[bool]$imageMode=$false,[bool]$attrMode=$false,[bool]$rsaMode=$false){
  NeedBcl ((-not $attrMode -or $imageMode) -and (-not $rsaMode -or $attrMode))
  NeedBcl ($null -ne $body -and $body.Length -ge 2 -and $body.Length -le 1048576 -and $externalPad -ge 0L -and $externalPad -le 7L)
  $st=[pscustomobject]@{raw=$body;count=0};$c=DerCursor 0L ([long]$body.Length)
  $root=DerNext $st $c 0x30;NeedBcl ($c.end-$c.at -le 7L-$externalPad)
  for($i=$c.at;$i -lt $c.end;$i++){NeedBcl ($body[[int]$i] -eq 0)}
  $c=DerChild $root;DerOidExact $st $c ([byte[]]@(0x2a,0x86,0x48,0x86,0xf7,0x0d,1,7,2))
  $e=DerChild (DerNext $st $c 0xa0);DerEnd $c;$s=DerChild (DerNext $st $e 0x30);DerEnd $e
  DerSmallInt $st $s 1;$algs=DerChild (DerNext $st $s 0x31);$n=0
  if($imageMode){DerSha256Algorithm $st $algs;DerEnd $algs}else{while($algs.at -lt $algs.end){NeedBcl (++$n -le 8);DerAlgorithm $st $algs};NeedBcl ($n -ge 1);DerEnd $algs}
  $ci=DerChild (DerNext $st $s 0x30);DerOidExact $st $ci ([byte[]]@(0x2b,6,1,4,1,0x82,0x37,2,1,4))
  $content=DerChild (DerNext $st $ci 0xa0);DerEnd $ci;$digestOffset=-1L;$spc=$null;$attr=$null
  if($imageMode){$spc=DerImageDigest $st $content;$digestOffset=$spc.digestOffset}else{$null=DerNext $st $content 0x30;DerEnd $content}
  $bag=DerChild (DerNext $st $s 0xa0);$certs=[Collections.Generic.List[object]]::new()
  while($bag.at -lt $bag.end){NeedBcl ($certs.Count -lt 16);$certs.Add((DerCert $st $bag))}
  NeedBcl ($certs.Count -ge 1);DerEnd $bag
  $signers=DerChild (DerNext $st $s 0x31);DerEnd $s;$si=DerChild (DerNext $st $signers 0x30);DerEnd $signers
  DerSmallInt $st $si 1;$id=DerChild (DerNext $st $si 0x30);$issuer=DerName $st $id;$serial=DerSerial $st $id;DerEnd $id
  if($imageMode){DerSha256Algorithm $st $si}else{DerAlgorithm $st $si};$attrs=DerNext $st $si 0xa0;NeedBcl ($attrs.len -gt 0L)
  if($attrMode){$attr=DerAuthenticatedAttrs $st $attrs}
  if($rsaMode){DerRsaAlgorithm $st $si}else{DerAlgorithm $st $si};$encrypted=DerNext $st $si 4;NeedBcl ($encrypted.len -gt 0L)
  if($si.at -lt $si.end){$null=DerNext $st $si 0xa1};DerEnd $si
  $match=$null;$matched=$null;$matches=0
  foreach($cert in $certs){
    if((DerRawEqual $st $cert.issuer $issuer) -and (DerRawEqual $st $cert.serial $serial)){
      $matches++;NeedBcl ($matches -eq 1);$match=$cert.cert;$matched=$cert
    }
  }
  NeedBcl ($matches -eq 1 -and $null -ne $match -and $match.end-$match.start -le 65536L)
  $rsa=$null;if($rsaMode){$rsa=DerRsaDescriptor $st $matched $encrypted}
  return [pscustomobject]@{offset=$match.start;bytes=$match.end-$match.start;digestOffset=[long]$digestOffset;spc=$spc;attr=$attr;rsa=$rsa}
}
function HashDerCandidate([byte[]]$body,$candidate){
  LiveFixed;NeedBcl (-not $co.hashPending -and $null -eq $co.hash -and $candidate.offset -ge 0L -and $candidate.bytes -gt 0L -and $candidate.bytes -le 65536L -and $candidate.offset -le $body.Length-$candidate.bytes)
  $co.hashPending=$true;$co.hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $co.hash.AppendData($body,[int]$candidate.offset,[int]$candidate.bytes);$sha=[Convert]::ToHexString($co.hash.GetHashAndReset()).ToLowerInvariant()
  NeedBcl ($sha -cmatch '\A[a-f0-9]{64}\z');$co.hash.Dispose();$co.hash=$null;$co.hashPending=$false;LiveFixed;return $sha
}
function MakeDer([int]$tag,[byte[]]$body){
  NeedBcl ($tag -gt 0 -and $tag -le 255 -and $null -ne $body -and $body.Length -le 8192)
  $n=$body.Length
  if($n -lt 128){$head=[byte[]]@([byte]$tag,[byte]$n)}
  elseif($n -lt 256){$head=[byte[]]@([byte]$tag,0x81,[byte]$n)}
  else{$head=[byte[]]@([byte]$tag,0x82,[byte](($n -shr 8) -band 255),[byte]($n -band 255))}
  return ,([byte[]]($head+$body))
}
function NewDerFixture([int]$mode){
  NeedBcl ($mode -ge 0 -and $mode -le 7)
  $alg=MakeDer 0x30 ([byte[]]@(6,3,0x2b,0x65,0x70))
  $name=MakeDer 0x30 ([byte[]]@(0x31,10,0x30,8,6,3,0x55,4,3,0x0c,1,0x78))
  $other=MakeDer 0x30 ([byte[]]@(0x31,10,0x30,8,6,3,0x55,4,3,0x0c,1,0x79))
  $serial=[byte[]]@(2,1,1);$one=[byte[]]@(2,1,1);$emptySeq=[byte[]]@(0x30,0)
  $tbs=MakeDer 0x30 ([byte[]](@(0xa0,3,2,1,2)+$serial+$alg+$name+$emptySeq+$name+$emptySeq))
  $cert=MakeDer 0x30 ([byte[]]($tbs+$alg+@(3,2,0,1)))
  $iss=if($mode -eq 1){$other}else{$name};$sid=if($mode -eq 2){[byte[]]@(0x80,1,1)}else{MakeDer 0x30 ([byte[]]($iss+$serial))}
  if($mode -eq 3){$sid=MakeDer 0x30 ([byte[]]($name+@(2,2,0,1)))}
  $attrs=MakeDer 0xa0 ([byte[]]@(0x30,0));$tail=MakeDer 0xa1 ([byte[]]@(0x30,0))
  $si=MakeDer 0x30 ([byte[]]($one+$sid+$alg+$attrs+$alg+@(4,1,1)+$tail))
  $bag=if($mode -eq 4){MakeDer 0xa0 ([byte[]]($cert+$cert))}else{MakeDer 0xa0 $cert}
  $signers=if($mode -eq 5){MakeDer 0x31 ([byte[]]($si+$si))}else{MakeDer 0x31 $si}
  $oid=[byte[]]@(6,10,0x2b,6,1,4,1,0x82,0x37,2,1,4);if($mode -eq 6){$oid[11]=5}
  $ci=MakeDer 0x30 ([byte[]]($oid+@(0xa0,2,0x30,0)))
  $algs=MakeDer 0x31 $alg;$crl=[byte[]]::new(0);if($mode -eq 7){$crl=[byte[]]@(0xa1,0)}
  $sd=MakeDer 0x30 ([byte[]]($one+$algs+$ci+$bag+$crl+$signers))
  $body=MakeDer 0x30 ([byte[]](@(6,9,0x2a,0x86,0x48,0x86,0xf7,0x0d,1,7,2)+(MakeDer 0xa0 $sd)))
  return [pscustomobject]@{body=$body;cert=$cert}
}
function ExpectDerRefusal([byte[]]$b,[long]$pad){
  $caught=$false;try{$null=GetDerCandidate $b $pad}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
}
function RunDerPureControls{
  $f=NewDerFixture 0;$c=GetDerCandidate $f.body 0L;NeedBcl ($c.bytes -eq $f.cert.Length)
  for($i=0;$i -lt $f.cert.Length;$i++){NeedBcl ($f.body[[int]($c.offset+[long]$i)] -eq $f.cert[$i])}
  $b=[byte[]]($f.body+@(0,0));$c2=GetDerCandidate $b 5L;NeedBcl ($c2.offset -eq $c.offset -and $c2.bytes -eq $c.bytes);ExpectDerRefusal $b 6L
  for($i=1;$i -le 7;$i++){$bad=NewDerFixture $i;ExpectDerRefusal $bad.body 0L}
  $f=NewDerFixture 0;$f.body[1]=0x80;ExpectDerRefusal $f.body 0L
  $f=NewDerFixture 0;$f.body[0]=0x3f;ExpectDerRefusal $f.body 0L
  $f=NewDerFixture 0;$b=[byte[]]($f.body+@(1));ExpectDerRefusal $b 0L
  ExpectDerRefusal ([byte[]]@(0x30,0x81,0x01,0)) 0L
  ExpectDerRefusal ([byte[]]@(0x30,0x84,0xff,0xff,0xff,0xff)) 0L
}
function GetFixedCandidatePins{
  return ,@('b89f8f6bf4f50250528995fd16e228f1b24ee0017d8f87b0c756c1b85b82f58c','d33927e4dda9b91def9f8ed282549a49217ed8cacf54577a690963cbc5eff3ed','35e68cd82f647085ef7da13ce37929fa2d298fae6cb1d41c66a00709d00c8eae')
}
function GetPeImageRanges($image){
  LiveFixed;NeedBcl ($null -ne $image -and $image.length -is [long] -and $image.length -gt 0L -and $image.length -le 134217728L -and $image.headers -is [long] -and $image.checksum -is [long] -and $image.security -is [long] -and $image.certAt -is [long] -and $image.certSize -is [long])
  $fileLength=$image.length;$head=$image.headers;$check=$image.checksum;$security=$image.security;$certAt=$image.certAt;$certSize=$image.certSize
  NeedBcl ($check -gt 0L -and $security -gt $check+4L -and $head -gt $security+8L -and $head -lt $certAt -and $certSize -ge 8L -and $certSize -le 4194304L -and $certSize -le $fileLength -and $certAt -eq $fileLength-$certSize)
  $starts=$image.starts;$ends=$image.ends
  NeedBcl ($starts -is [long[]] -and $ends -is [long[]] -and $starts.Length -eq $ends.Length -and $starts.Length -ge 1 -and $starts.Length -le 96)
  $n=0;$seen=[bool[]]::new($starts.Length)
  for($i=0;$i -lt $starts.Length;$i++){
    if($ends[$i] -eq 0L){NeedBcl ($starts[$i] -eq 0L);continue}
    NeedBcl ($starts[$i] -ge $head -and $ends[$i] -gt $starts[$i] -and $ends[$i] -le $certAt);$n++
  }
  NeedBcl ($n -ge 1);$cursor=$head
  for($i=0;$i -lt $n;$i++){
    LiveFixed;$best=-1
    for($j=0;$j -lt $starts.Length;$j++){
      if(-not $seen[$j] -and $ends[$j] -gt 0L){
        if($best -lt 0 -or $starts[$j] -lt $starts[$best]){$best=$j}
      }
    }
    NeedBcl ($best -ge 0 -and $starts[$best] -eq $cursor)
    $seen[$best]=$true;$cursor=$ends[$best]
  }
  NeedBcl ($cursor -eq $certAt)
  $r=@([pscustomobject]@{at=0L;bytes=$check},[pscustomobject]@{at=$check+4L;bytes=$security-($check+4L)},[pscustomobject]@{at=$security+8L;bytes=$certAt-($security+8L)})
  $sum=0L
  foreach($one in $r){NeedBcl ($one.at -ge 0L -and $one.bytes -gt 0L -and $one.at -le $certAt-$one.bytes -and $sum -le $certAt-12L-$one.bytes);$sum+=$one.bytes}
  NeedBcl ($sum -eq $certAt-12L);return ,$r
}
function DerSha256Algorithm($st,$c){
  $q=DerChild (DerNext $st $c 0x30)
  DerOidExact $st $q ([byte[]]@(0x60,0x86,0x48,1,0x65,3,4,2,1))
  if($q.at -lt $q.end){$p=DerNext $st $q 5;NeedBcl ($p.len -eq 0L)}
  DerEnd $q
}
function DerImageDigest($st,$content){
  $inner=DerNext $st $content 0x30;$q=DerChild $inner;DerEnd $content
  $data=DerChild (DerNext $st $q 0x30)
  DerOidExact $st $data ([byte[]]@(0x2b,6,1,4,1,0x82,0x37,2,1,15))
  $null=DerNext $st $data -1;DerEnd $data
  $info=DerChild (DerNext $st $q 0x30);DerEnd $q
  DerSha256Algorithm $st $info;$octets=DerNext $st $info 4;NeedBcl ($octets.len -eq 32L);DerEnd $info
  return [pscustomobject]@{digestOffset=[long]$octets.value;contentOffset=[long]$inner.value;contentBytes=[long]$inner.len}
}
function DerPaddedOrder($st,$a,$b){
  LiveFixed;$n=$a.end-$a.start;$m=$b.end-$b.start
  NeedBcl ($a.start -ge 0L -and $b.start -ge 0L -and $a.end -le $st.raw.Length -and $b.end -le $st.raw.Length -and $n -gt 0L -and $m -gt 0L -and $n -le 65536L -and $m -le 65536L)
  $max=[Math]::Max($n,$m)
  for($i=0L;$i -lt $max;$i++){
    if(($i -band 255L) -eq 0L){LiveFixed}
    $x=0;$y=0;if($i -lt $n){$x=[int]$st.raw[[int]($a.start+$i)]};if($i -lt $m){$y=[int]$st.raw[[int]($b.start+$i)]}
    if($x -lt $y){return -1};if($x -gt $y){return 1}
  }
  return 0
}
function DerAuthenticatedAttrs($st,$attrs){
  LiveFixed;NeedBcl ($attrs.tag -eq 0xa0 -and $attrs.start -ge 0L -and $attrs.end -le $st.raw.Length -and $attrs.end-$attrs.start -le 65536L -and $attrs.len -gt 0L)
  $q=DerChild $attrs;$oids=[object[]]::new(32);$n=0;$prev=$null;$ct=0;$md=0;$digest=-1L
  while($q.at -lt $q.end){
    LiveFixed;NeedBcl ($n -lt 32);$a=DerNext $st $q 0x30
    if($null -ne $prev){NeedBcl ((DerPaddedOrder $st $prev $a) -eq -1)};$prev=$a
    $c=DerChild $a;$oid=DerOid $st $c
    for($i=0;$i -lt $n;$i++){LiveFixed;NeedBcl (-not (DerRawEqual $st $oids[$i] $oid))}
    $oids[$n]=$oid;$n++
    $isCt=$false;$isMd=$false
    if($oid.len -eq 9L){
      $common=[byte[]]@(0x2a,0x86,0x48,0x86,0xf7,0x0d,1,9);$same=$true
      for($i=0;$i -lt 8;$i++){if($st.raw[[int]($oid.value+[long]$i)] -ne $common[$i]){$same=$false}}
      $isCt=$same -and $st.raw[[int]($oid.value+8L)] -eq 3;$isMd=$same -and $st.raw[[int]($oid.value+8L)] -eq 4
    }
    $v=DerChild (DerNext $st $c 0x31);DerEnd $c;$vn=0;$pv=$null
    while($v.at -lt $v.end){
      LiveFixed;NeedBcl ($vn -lt 16);$t=DerNext $st $v -1;$vn++
      if($null -ne $pv){NeedBcl ((DerPaddedOrder $st $pv $t) -eq -1)};$pv=$t
      if($isCt){NeedBcl ($vn -eq 1 -and $t.tag -eq 6);$o=DerCursor $t.start $t.end;DerOidExact $st $o ([byte[]]@(0x2b,6,1,4,1,0x82,0x37,2,1,4));DerEnd $o}
      if($isMd){NeedBcl ($vn -eq 1 -and $t.tag -eq 4 -and $t.len -eq 32L);$digest=[long]$t.value}
    }
    NeedBcl ($vn -ge 1);DerEnd $v
    if($isCt){$ct++;NeedBcl ($vn -eq 1 -and $ct -eq 1)}
    if($isMd){$md++;NeedBcl ($vn -eq 1 -and $md -eq 1)}
  }
  DerEnd $q;NeedBcl ($n -ge 2 -and $ct -eq 1 -and $md -eq 1 -and $digest -ge 0L)
  # Prospective SET OF preimage descriptor only; original length and contents unchanged.
  return [pscustomobject]@{digestOffset=$digest;start=[long]$attrs.start;bytes=[long]($attrs.end-$attrs.start);retag=0x31}
}
function DerRsaAlgorithm($st,$c){
  LiveFixed;$q=DerChild (DerNext $st $c 0x30)
  DerOidExact $st $q ([byte[]]@(0x2a,0x86,0x48,0x86,0xf7,0x0d,1,1,1))
  $param=DerNext $st $q 5;NeedBcl ($param.len -eq 0L);DerEnd $q
}
function DerRsaDescriptor($st,$matched,$encrypted){
  LiveFixed;NeedBcl ($null -ne $matched -and $null -ne $matched.cert -and $null -ne $matched.tbs -and $null -ne $matched.spki -and $matched.cert.start -ge 0L -and $matched.cert.end -le $st.raw.Length -and $matched.tbs.start -ge $matched.cert.value -and $matched.tbs.end -le $matched.cert.end -and $matched.spki.start -ge $matched.tbs.value -and $matched.spki.end -le $matched.tbs.end -and $encrypted.tag -eq 4 -and $encrypted.value -ge 0L -and $encrypted.end -le $st.raw.Length)
  $q=DerChild $matched.spki;DerRsaAlgorithm $st $q
  $bits=DerNext $st $q 3;DerEnd $q;NeedBcl ($bits.len -ge 2L -and $st.raw[[int]$bits.value] -eq 0)
  $b=DerCursor ($bits.value+1L) $bits.end;$k=DerChild (DerNext $st $b 0x30);DerEnd $b
  $mod=DerNext $st $k 2;$exp=DerNext $st $k 2;DerEnd $k
  # Exact unsigned whole-byte bit widths require the mandatory single DER sign pad and high-bit-set first magnitude byte.
  NeedBcl ($mod.len -in @(257L,385L,513L) -and $st.raw[[int]$mod.value] -eq 0 -and ($st.raw[[int]($mod.value+1L)] -band 128) -ne 0 -and ($st.raw[[int]($mod.end-1L)] -band 1) -eq 1)
  NeedBcl ($exp.len -eq 3L -and $st.raw[[int]$exp.value] -eq 1 -and $st.raw[[int]($exp.value+1L)] -eq 0 -and $st.raw[[int]($exp.value+2L)] -eq 1)
  $n=$mod.len-1L;NeedBcl ($encrypted.len -eq $n)
  $nonzero=$false;$order=0
  for($i=0L;$i -lt $n;$i++){
    if(($i -band 127L) -eq 0L){LiveFixed}
    $x=[int]$st.raw[[int]($encrypted.value+$i)];$y=[int]$st.raw[[int]($mod.value+1L+$i)]
    if($x -ne 0){$nonzero=$true}
    if($order -eq 0){if($x -lt $y){$order=-1}elseif($x -gt $y){$order=1}}
  }
  NeedBcl ($nonzero -and $order -eq -1);LiveFixed
  return [pscustomobject]@{modulusOffset=[long]($mod.value+1L);modulusBytes=[long]$n;exponentOffset=[long]$exp.value;signatureOffset=[long]$encrypted.value;signatureBytes=[long]$encrypted.len}
}
function GetRetagPreimage([byte[]]$body,$attr){
  LiveFixed;NeedBcl ($null -ne $body -and $body.Length -gt 0 -and $body.Length -le 1048576 -and $null -ne $attr -and $attr.start -is [long] -and $attr.bytes -is [long] -and $attr.start -ge 0L -and $attr.bytes -gt 2L -and $attr.bytes -le 65536L -and $attr.start -le $body.Length-$attr.bytes -and $attr.retag -eq 0x31 -and $body[[int]$attr.start] -eq 0xa0)
  $st=[pscustomobject]@{raw=$body;count=0};$q=DerCursor $attr.start ($attr.start+$attr.bytes);$t=DerNext $st $q 0xa0;DerEnd $q
  NeedBcl ($t.start -eq $attr.start -and $t.end-$t.start -eq $attr.bytes -and $t.len -gt 0L)
  return [pscustomobject]@{tag=[byte]0x31;tailOffset=[long]($t.start+1L);tailBytes=[long]($attr.bytes-1L);totalBytes=[long]$attr.bytes}
}
function HashRetagPreimage($src,[byte[]]$body,$candidate){
  LiveFixed;NeedBcl ($src.kind -ceq 'held' -and $src.index -ge 0 -and $src.index -lt 3 -and $co.held.Count -eq 3 -and -not $co.pending -and -not $co.hashPending -and $null -eq $co.hash -and $src.records -eq 1 -and $null -ne $src.descriptor -and $body.Length -eq $src.descriptor.dw-8L -and $null -ne $candidate.rsa)
  $r=$src.row;NeedBcl ([object]::ReferenceEquals($r,$co.held[$src.index]) -and $r.sha -ceq $pePins[$src.index].sha -and $r.facts.bytes -eq $pePins[$src.index].bytes -and $r.facts.bytes -eq $src.length -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length)
  $pre=GetRetagPreimage $body $candidate.attr
  $co.hashPending=$true;$co.hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $tag=[byte[]]@($pre.tag);$co.hash.AppendData($tag,0,1);$total=1L;LiveFixed
  while($total -lt $pre.totalBytes){
    LiveFixed;$n=[int][Math]::Min(65536L,$pre.totalBytes-$total)
    NeedBcl ($n -gt 0 -and $total -le $pre.totalBytes-[long]$n -and $total-1L -le $pre.tailBytes-[long]$n)
    $co.hash.AppendData($body,[int]($pre.tailOffset+$total-1L),$n);$total+=[long]$n
  }
  NeedBcl ($total -eq $pre.totalBytes);LiveFixed;$digest=$co.hash.GetHashAndReset();NeedBcl ($digest -is [byte[]] -and $digest.Length -eq 32)
  $co.hash.Dispose();$co.hash=$null;$co.hashPending=$false;$digest=$null;LiveFixed;return $true
}
function MatchSpcContentDigest($src,[byte[]]$body,$candidate){
  LiveFixed;NeedBcl ($src.kind -ceq 'held' -and $src.index -ge 0 -and $src.index -lt 3 -and $co.held.Count -eq 3 -and -not $co.pending -and -not $co.hashPending -and $null -eq $co.hash -and $src.records -eq 1 -and $null -ne $src.descriptor -and $body.Length -eq $src.descriptor.dw-8L)
  $r=$src.row;NeedBcl ([object]::ReferenceEquals($r,$co.held[$src.index]) -and $r.sha -ceq $pePins[$src.index].sha -and $r.facts.bytes -eq $pePins[$src.index].bytes -and $r.facts.bytes -eq $src.length -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length)
  $s=$candidate.spc;$a=$candidate.attr
  NeedBcl ($null -ne $s -and $null -ne $a -and $s.contentOffset -is [long] -and $s.contentBytes -is [long] -and $s.contentOffset -ge 0L -and $s.contentBytes -gt 0L -and $s.contentBytes -le 1048576L -and $s.contentOffset -le $body.Length-$s.contentBytes -and $a.digestOffset -is [long] -and $a.digestOffset -ge 0L -and $a.digestOffset -le $body.Length-32L -and $a.start -ge 0L -and $a.bytes -gt 0L -and $a.bytes -le 65536L -and $a.start -le $body.Length-$a.bytes -and $a.retag -eq 0x31 -and $body[[int]$a.start] -eq 0xa0)
  $co.hashPending=$true;$co.hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $total=0L
  while($total -lt $s.contentBytes){
    LiveFixed;$n=[int][Math]::Min(65536L,$s.contentBytes-$total)
    NeedBcl ($n -gt 0 -and $total -le $s.contentBytes-[long]$n)
    $co.hash.AppendData($body,[int]($s.contentOffset+$total),$n);$total+=[long]$n
  }
  NeedBcl ($total -eq $s.contentBytes);LiveFixed;$digest=$co.hash.GetHashAndReset();NeedBcl ($digest -is [byte[]] -and $digest.Length -eq 32)
  $equal=$true;for($i=0;$i -lt 32;$i++){if($digest[$i] -ne $body[[int]($a.digestOffset+[long]$i)]){$equal=$false}}
  NeedBcl $equal;$co.hash.Dispose();$co.hash=$null;$co.hashPending=$false;LiveFixed;return $true
}
function MatchHeldImageDigest($src,[byte[]]$body,$candidate){
  LiveFixed;NeedBcl ($src.kind -ceq 'held' -and $src.records -eq 1 -and $null -ne $src.descriptor -and $src.descriptor.revision -eq 0x200L -and $src.descriptor.type -eq 2L -and $candidate.digestOffset -is [long] -and $candidate.digestOffset -ge 0L -and $candidate.digestOffset -le $body.Length-32L -and $src.index -ge 0 -and $src.index -lt 3 -and $co.held.Count -eq 3 -and -not $co.pending -and -not $co.hashPending -and $null -eq $co.hash)
  $r=$src.row;NeedBcl ([object]::ReferenceEquals($r,$co.held[$src.index]) -and $r.facts.bytes -eq $src.length -and $r.sha -ceq $pePins[$src.index].sha -and $r.facts.bytes -eq $pePins[$src.index].bytes -and $null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length -and $src.image.length -eq $src.length -and $body.Length -eq $src.descriptor.dw-8L)
  $ranges=GetPeImageRanges $src.image;NeedBcl ($ranges.Length -eq 3)
  $co.hashPending=$true;$co.hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  $buf=[byte[]]::new(65536);$total=0L
  foreach($range in $ranges){
    LiveFixed;NeedBcl ($range.at -ge 0L -and $range.bytes -gt 0L -and $range.at -le $src.image.certAt-$range.bytes)
    $at=$range.at;$left=$range.bytes;$r.stream.Position=$at
    while($left -gt 0L){
      LiveFixed;NeedBcl (-not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length -and $r.stream.Position -eq $at -and $at -le $src.image.certAt-$left)
      $want=[int][Math]::Min(65536L,$left);$n=$r.stream.Read($buf,0,$want)
      NeedBcl ($n -gt 0 -and $n -le $want -and $total -le $src.image.certAt-12L-[long]$n)
      $co.hash.AppendData($buf,0,$n);$total+=[long]$n;$at+=[long]$n;$left-=[long]$n;LiveFixed
    }
    NeedBcl ($r.stream.Position -eq $range.at+$range.bytes -and $r.stream.Length -eq $src.length -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
  }
  NeedBcl ($total -eq $src.image.certAt-12L)
  $digest=$co.hash.GetHashAndReset();NeedBcl ($digest -is [byte[]] -and $digest.Length -eq 32)
  $equal=$true;for($i=0;$i -lt 32;$i++){if($digest[$i] -ne $body[[int]($candidate.digestOffset+[long]$i)]){$equal=$false}}
  NeedBcl $equal;$co.hash.Dispose();$co.hash=$null;$co.hashPending=$false;LiveFixed;return $true
}
function PureImageSource([byte[]]$b){
  $src=[pscustomobject]@{kind='synthetic';index=-1;row=$null;fixture=$b;length=[long]$b.Length;read=0L;records=0;descriptor=$null;image=$null}
  NeedBcl ((GetPePresence $src) -ceq 'present');return $src.image
}
function NewPeImageFixture([bool]$plus){
  $old=NewPeFixture $plus 1;$b=[byte[]]::new(656)
  for($i=0;$i -lt $b.Length;$i++){$b[$i]=$old[$i]}
  return ,$b
}
function ExpectImageRefusal($image){
  $caught=$false;try{$null=GetPeImageRanges $image}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
}
function RunImageRangeControls{
  foreach($plus in @($false,$true)){
    $im=PureImageSource (NewPeImageFixture $plus);$r=GetPeImageRanges $im;$sec=if($plus){232L}else{216L}
    NeedBcl ($r.Length -eq 3 -and $r[0].at -eq 0L -and $r[0].bytes -eq 152L -and $r[1].at -eq 156L -and $r[1].bytes -eq $sec-156L -and $r[2].at -eq $sec+8L -and $r[2].bytes -eq 640L-$sec-8L)
  }
  $im=PureImageSource (NewPeImageFixture $true);$im.starts[0]=513L;ExpectImageRefusal $im
  $im=PureImageSource (NewPeImageFixture $true);$im.ends[0]=639L;ExpectImageRefusal $im
  $im=PureImageSource (NewPeFixture $true 1);ExpectImageRefusal $im
  $im=PureImageSource (NewPeImageFixture $true);$im.security=154L;ExpectImageRefusal $im
  $im=PureImageSource (NewPeImageFixture $true);$im.certAt=648L;$im.length=664L;ExpectImageRefusal $im
}
function NewImageDerFixture([int]$mode,[int]$attrMode=-1,[int]$rsaMode=-1){
  NeedBcl ($rsaMode -ge -1 -and $rsaMode -le 17 -and ($rsaMode -lt 0 -or $attrMode -ge 0))
  NeedBcl ($attrMode -ge -1 -and $attrMode -le 18)
  NeedBcl ($mode -ge 0 -and $mode -le 7)
  $oid=[byte[]]@(6,9,0x60,0x86,0x48,1,0x65,3,4,2,1)
  $alg=MakeDer 0x30 ([byte[]]($oid+@(5,0)));$noParam=MakeDer 0x30 $oid
  $badOid=[byte[]]::new($oid.Length);for($i=0;$i -lt $oid.Length;$i++){$badOid[$i]=$oid[$i]};$badOid[10]=2
  $badAlg=MakeDer 0x30 $badOid;$badParam=MakeDer 0x30 ([byte[]]($oid+@(4,0)))
  $name=MakeDer 0x30 ([byte[]]@(0x31,10,0x30,8,6,3,0x55,4,3,0x0c,1,0x78))
  $serial=[byte[]]@(2,1,1);$one=[byte[]]@(2,1,1);$emptySeq=[byte[]]@(0x30,0)
  $spki=$emptySeq;$rsaAlg=$alg;$encrypted=MakeDer 4 ([byte[]]@(1));$rsa=$null
  if($rsaMode -ge 0){$rsa=NewRsaDescriptorFixture $rsaMode;$spki=$rsa.spki;$rsaAlg=$rsa.signerAlg;$encrypted=$rsa.encrypted}
  $tbs=MakeDer 0x30 ([byte[]](@(0xa0,3,2,1,2)+$serial+$alg+$name+$emptySeq+$name+$spki))
  $cert=MakeDer 0x30 ([byte[]]($tbs+$alg+@(3,2,0,1)));$bag=MakeDer 0xa0 $cert
  $sid=MakeDer 0x30 ([byte[]]($name+$serial));$attrs=MakeDer 0xa0 ([byte[]]@(0x30,0));if($attrMode -ge 0){$attrs=NewAuthenticatedAttrsFixture $attrMode};$siAlg=$alg;if($mode -eq 5){$siAlg=$badAlg}
  $tail=[byte[]]::new(0);if($attrMode -eq 17){$complete=NewAuthenticatedAttrsFixture 0;$tail=[byte[]]::new($complete.Length);for($i=0;$i -lt $complete.Length;$i++){$tail[$i]=$complete[$i]};$tail[0]=0xa1}
  $si=MakeDer 0x30 ([byte[]]($one+$sid+$siAlg+$attrs+$rsaAlg+$encrypted+$tail));$signers=MakeDer 0x31 $si
  $peOid=[byte[]]@(6,10,0x2b,6,1,4,1,0x82,0x37,2,1,15);if($mode -eq 1){$peOid[11]=14}
  $dataValue=[byte[]]@(0x30,0);if($mode -eq 6){$dataValue=[byte[]]::new(0)}
  $data=MakeDer 0x30 ([byte[]]($peOid+$dataValue))
  $digest=[byte[]]::new(32);for($i=0;$i -lt $digest.Length;$i++){$digest[$i]=[byte]$i}
  if($mode -eq 3){$digest=[byte[]]::new(31)}
  $diAlg=$noParam;if($mode -eq 2){$diAlg=$badAlg};if($mode -eq 4){$diAlg=$badParam}
  $di=MakeDer 0x30 ([byte[]]($diAlg+(MakeDer 4 $digest)))
  $indirect=MakeDer 0x30 ([byte[]]($data+$di))
  $spcOid=[byte[]]@(6,10,0x2b,6,1,4,1,0x82,0x37,2,1,4)
  $ci=MakeDer 0x30 ([byte[]]($spcOid+(MakeDer 0xa0 $indirect)))
  $set=$alg;if($mode -eq 7){$set=[byte[]]($alg+$alg)};$algs=MakeDer 0x31 $set
  $sd=MakeDer 0x30 ([byte[]]($one+$algs+$ci+$bag+$signers))
  $body=MakeDer 0x30 ([byte[]](@(6,9,0x2a,0x86,0x48,0x86,0xf7,0x0d,1,7,2)+(MakeDer 0xa0 $sd)))
  return [pscustomobject]@{body=$body;cert=$cert;digest=$digest;spcContent=[byte[]]($data+$di);attrs=$attrs;rsa=$rsa}
}
function NewAuthenticatedAttrsFixture([int]$mode){
  NeedBcl ($mode -ge 0 -and $mode -le 18)
  $ctOid=[byte[]]@(6,9,0x2a,0x86,0x48,0x86,0xf7,0x0d,1,9,3)
  $mdOid=[byte[]]@(6,9,0x2a,0x86,0x48,0x86,0xf7,0x0d,1,9,4)
  $spc=[byte[]]@(6,10,0x2b,6,1,4,1,0x82,0x37,2,1,4)
  if($mode -eq 3){$spc[11]=5}
  if($mode -eq 5){$spc=[byte[]]($spc+$spc)}
  if($mode -eq 6){$spc=[byte[]]::new(0)}
  $digest=[byte[]]::new(32);for($i=0;$i -lt 32;$i++){$digest[$i]=[byte](255-$i)}
  if($mode -eq 4){$digest=[byte[]]::new(31)}
  if($mode -eq 10){$digest=[byte[]]::new(33)}
  $tag=4;if($mode -eq 7){$tag=3}
  $ct=MakeDer 0x30 ([byte[]]($ctOid+(MakeDer 0x31 $spc)))
  $md=MakeDer 0x30 ([byte[]]($mdOid+(MakeDer 0x31 (MakeDer $tag $digest))))
  $rows=[byte[]]($ct+$md)
  if($mode -eq 1){$rows=[byte[]]($md+$ct)}
  if($mode -eq 2){$rows=[byte[]]($ct+$ct+$md)}
  if($mode -eq 8){$rows=$md}
  if($mode -eq 9){$rows=$ct}
  if($mode -eq 11){$ctOid[2]=0x80;$ct=MakeDer 0x30 ([byte[]]($ctOid+(MakeDer 0x31 $spc)));$rows=[byte[]]($ct+$md)}
  if($mode -ge 12){
    # Optional opaque attribute, two complete TLV values ordered by encoded octets. Its short SEQUENCE precedes both mandatory attributes.
    $optOid=[byte[]]@(6,2,0x2b,1);$values=[byte[]]@(4,1,1,4,1,2)
    if($mode -eq 13){$values=[byte[]]@(4,1,2,4,1,1)}
    if($mode -eq 14){$values=[byte[]]@(4,1,1,4,1,1)}
    if($mode -eq 15){$values=[byte[]]::new(51);for($i=0;$i -lt 17;$i++){$at=$i*3;$values[$at]=4;$values[$at+1]=1;$values[$at+2]=[byte]$i}}
    $opt=MakeDer 0x30 ([byte[]]($optOid+(MakeDer 0x31 $values)))
    $rows=[byte[]]($opt+$ct+$md)
    if($mode -eq 15){$rows=[byte[]]($ct+$md+$opt)}
    if($mode -eq 16){
      $prefix=[byte[]]::new(0)
      for($i=1;$i -le 31;$i++){$o=MakeDer 0x30 ([byte[]](@(6,2,0x2b,[byte]$i)+(MakeDer 0x31 ([byte[]]@(4,1,1)))));$prefix=[byte[]]($prefix+$o)}
      $rows=[byte[]]($prefix+$ct+$md)
    }
    if($mode -eq 17){$rows=[byte[]]($opt+$ct)}
    if($mode -eq 18){$other=MakeDer 0x30 ([byte[]]($optOid+(MakeDer 0x31 ([byte[]]@(4,1,1,4,1,3)))));$rows=[byte[]]($opt+$other+$ct+$md)}
  }
  return ,(MakeDer 0xa0 $rows)
}
function RunAuthenticatedAttrsControls{
  $f=NewImageDerFixture 0 0;$c=GetDerCandidate $f.body 0L $true $true
  NeedBcl ($c.attr.retag -eq 0x31 -and $c.attr.bytes -eq $f.attrs.Length -and $c.spc.contentBytes -eq $f.spcContent.Length -and $f.body[[int]$c.attr.start] -eq 0xa0)
  for($i=0;$i -lt 32;$i++){NeedBcl ($f.body[[int]($c.attr.digestOffset+[long]$i)] -eq 255-$i)}
  for($i=0;$i -lt $f.spcContent.Length;$i++){NeedBcl ($f.body[[int]($c.spc.contentOffset+[long]$i)] -eq $f.spcContent[$i])}
  for($i=0;$i -lt $f.attrs.Length;$i++){NeedBcl ($f.body[[int]($c.attr.start+[long]$i)] -eq $f.attrs[$i])}
  $optional=NewImageDerFixture 0 12;$o=GetDerCandidate $optional.body 0L $true $true
  NeedBcl ($o.attr.bytes -eq $optional.attrs.Length -and $o.attr.retag -eq 0x31)
  for($i=0;$i -lt 32;$i++){NeedBcl ($optional.body[[int]($o.attr.digestOffset+[long]$i)] -eq 255-$i)}
  foreach($i in @(1,2,3,4,5,6,7,8,9,10,11,13,14,15,16,17,18)){
    $bad=NewImageDerFixture 0 $i;$caught=$false
    try{$null=GetDerCandidate $bad.body 0L $true $true}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
  }
  $st=[pscustomobject]@{raw=[byte[]]@(4,1,1,0,0);count=0}
  $a=[pscustomobject]@{start=0L;end=3L};$b=[pscustomobject]@{start=0L;end=5L}
  NeedBcl ((DerPaddedOrder $st $a $b) -eq 0)
  # Exact complete TLV length 65537: reject aggregate cap before reading any children.
  $big=[byte[]]::new(65537);$big[0]=0xa0;$big[1]=0x82;$big[2]=0xff;$big[3]=0xfd
  $st=[pscustomobject]@{raw=$big;count=0};$q=DerCursor 0L ([long]$big.Length);$t=DerNext $st $q 0xa0;DerEnd $q
  NeedBcl ($t.end-$t.start -eq 65537L);$caught=$false
  try{$null=DerAuthenticatedAttrs $st $t}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
}
function NewRsaDescriptorFixture([int]$mode){
  NeedBcl ($mode -ge 0 -and $mode -le 17)
  $oid=[byte[]]@(6,9,0x2a,0x86,0x48,0x86,0xf7,0x0d,1,1,1)
  $alg=MakeDer 0x30 ([byte[]]($oid+@(5,0)));$keyAlg=$alg;$signerAlg=$alg
  if($mode -eq 1){$bad=[byte[]]::new($oid.Length);for($i=0;$i -lt $oid.Length;$i++){$bad[$i]=$oid[$i]};$bad[10]=11;$keyAlg=MakeDer 0x30 ([byte[]]($bad+@(5,0)))}
  if($mode -eq 2){$keyAlg=MakeDer 0x30 $oid}
  if($mode -eq 3){$signerAlg=MakeDer 0x30 $oid}
  if($mode -eq 15){$signerAlg=MakeDer 0x30 ([byte[]]($oid+@(5,1,0)))}
  $n=256;if($mode -eq 4){$n=255};if($mode -eq 13){$n=384};if($mode -eq 14){$n=512}
  $mag=[byte[]]::new($n);$mag[0]=0x80;$mag[$n-1]=1
  if($mode -eq 5){$mag[$n-1]=2}
  $mod=[byte[]](@(0)+$mag)
  if($mode -eq 6){$mod=$mag}
  if($mode -eq 7){$mod=[byte[]](@(0,0)+$mag)}
  $exp=[byte[]]@(1,0,1);if($mode -eq 8){$exp=[byte[]]@(3)};if($mode -eq 16){$exp=[byte[]]@(0,1,0,1)}
  $k=MakeDer 0x30 ([byte[]]((MakeDer 2 $mod)+(MakeDer 2 $exp)))
  $unused=0;if($mode -eq 9){$unused=1}
  $spki=MakeDer 0x30 ([byte[]]($keyAlg+(MakeDer 3 ([byte[]](@($unused)+$k)))))
  $signature=[byte[]]::new($n);$signature[$n-1]=1
  if($mode -eq 10){$signature=[byte[]]::new($n-1);$signature[$n-2]=1}
  if($mode -eq 11){$signature=[byte[]]::new($n)}
  if($mode -eq 12){$signature=$mag}
  if($mode -eq 17){$signature[0]=0x81}
  return [pscustomobject]@{spki=$spki;signerAlg=$signerAlg;encrypted=(MakeDer 4 $signature);magnitude=$mag;signature=$signature}
}
function RunRsaDescriptorControls{
  foreach($mode in @(0,13,14)){
    $f=NewImageDerFixture 0 12 $mode;$c=GetDerCandidate $f.body 0L $true $true $true
    NeedBcl ($c.rsa.modulusBytes -eq $f.rsa.magnitude.Length -and $c.rsa.signatureBytes -eq $f.rsa.signature.Length)
    for($i=0;$i -lt $c.rsa.modulusBytes;$i++){NeedBcl ($f.body[[int]($c.rsa.modulusOffset+[long]$i)] -eq $f.rsa.magnitude[$i] -and $f.body[[int]($c.rsa.signatureOffset+[long]$i)] -eq $f.rsa.signature[$i])}
    $pre=GetRetagPreimage $f.body $c.attr
    NeedBcl ($pre.tag -eq 0x31 -and $pre.totalBytes -eq $f.attrs.Length -and $pre.tailBytes -eq $f.attrs.Length-1L -and $pre.tailOffset -eq $c.attr.start+1L)
    for($i=0;$i -lt $pre.tailBytes;$i++){NeedBcl ($f.body[[int]($pre.tailOffset+[long]$i)] -eq $f.attrs[$i+1])}
  }
  foreach($mode in @(1,2,3,4,5,6,7,8,9,10,11,12,15,16,17)){
    $bad=NewImageDerFixture 0 12 $mode;$caught=$false
    try{$null=GetDerCandidate $bad.body 0L $true $true $true}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
  }
  $f=NewImageDerFixture 0 12 0;$c=GetDerCandidate $f.body 0L $true $true $true;$c.attr.bytes--
  $caught=$false;try{$null=GetRetagPreimage $f.body $c.attr}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
}
function RunImageDerControls{
  $f=NewImageDerFixture 0;$c=GetDerCandidate $f.body 0L $true;NeedBcl ($c.bytes -eq $f.cert.Length -and $c.digestOffset -ge 0L -and $c.digestOffset -le $f.body.Length-32L)
  for($i=0;$i -lt 32;$i++){NeedBcl ($f.body[[int]($c.digestOffset+[long]$i)] -eq $f.digest[$i])}
  for($i=0;$i -lt $f.cert.Length;$i++){NeedBcl ($f.body[[int]($c.offset+[long]$i)] -eq $f.cert[$i])}
  for($i=1;$i -le 7;$i++){
    $bad=NewImageDerFixture $i;$caught=$false
    try{$null=GetDerCandidate $bad.body 0L $true}catch{NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$caught=$true};NeedBcl $caught
  }
}
function HoldFixedMapRole([int]$index){
  RecheckFixedRoots;NeedBcl (-not $co.pending -and -not $co.hashPending -and $co.held.Count -eq $index -and $index -ge 0 -and $index -lt 3)
  $p=$base+'\'+$mapNames[$index]+'.dll';$facts=FixedStockFacts $p $false
  NeedBcl ($facts.bytes -eq $pePins[$index].bytes -and $co.total -le 35812784L-$facts.bytes -and $co.total -le 402653184-$facts.bytes)
  $r=[pscustomobject]@{facts=$facts;stream=$null;handle=$null;sha=$null}
  $co.pending=$true;$co.held.Add($r);RecheckFixedRoots
  $r.stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$r.handle=$r.stream.SafeFileHandle
  $r.sha=FixedHashHeld $r;NeedBcl ($r.sha -ceq $pePins[$index].sha -and (FixedFactsEqual $facts (FixedStockFacts $p $false)));RecheckFixedRoots
  $co.total+=$facts.bytes;$co.pending=$false
}
function RecheckFixedMapRole([int]$index){
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.temp -and $co.held.Count -eq 3 -and $index -ge 0 -and $index -lt 3)
  $r=$co.held[$index];NeedBcl ($r.facts.path -ceq ($base+'\'+$mapNames[$index]+'.dll'))
  LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  NeedBcl ((FixedHashHeld $r) -ceq $r.sha)
  $co.pending=$true;$co.temp=[pscustomobject]@{facts=$r.facts;stream=$null;handle=$null;sha=$null};RecheckFixedRoots
  $co.temp.stream=[IO.File]::Open($r.facts.path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$co.temp.handle=$co.temp.stream.SafeFileHandle
  NeedBcl ((FixedHashHeld $co.temp) -ceq $r.sha)
  NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
  $co.temp.stream.Dispose();NeedBcl ($co.temp.handle.IsClosed);$co.temp=$null
  RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));$co.pending=$false
}
function CloseFixedMapRole([int]$index){
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.temp -and $co.held.Count -eq ($index+1) -and $index -ge 0 -and $index -lt 3)
  $r=$co.held[$index];NeedBcl ($r.facts.path -ceq ($base+'\'+$mapNames[$index]+'.dll') -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
  $co.pending=$true;LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  RecheckFixedRoots;$r.stream.Dispose();NeedBcl ($r.handle.IsClosed)
  LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
  $co.held.RemoveAt($index);$co.pending=$false
}
function FormatFixedMapRsaDescriptorReceipt([object[]]$rows,[string]$shape){
  NeedBcl ($rows.Length -eq 3 -and $shape -cin @('exact-lower','exact-upper-extension'))
  $pins=GetFixedPePins;$candidatePins=GetFixedCandidatePins;$out=[Collections.Generic.List[string]]::new();$total=0L
  for($i=0;$i -lt 3;$i++){
    $r=$rows[$i];NeedBcl ($r.bytes -is [long] -and $r.bytes -eq $pins[$i].bytes -and $r.sha -ceq $pins[$i].sha -and $r.candidate -ceq $candidatePins[$i] -and $r.imageMatch -is [bool] -and $r.imageMatch -and $r.contentMatch -is [bool] -and $r.contentMatch -and $r.rsaDescriptor -is [bool] -and $r.rsaDescriptor -and $r.preimageComputed -is [bool] -and $r.preimageComputed -and $total -le 35812784L-$r.bytes)
    $total+=$r.bytes;$out.Add(([string]($i+1)+':match'))
  }
  NeedBcl ($total -eq 35812784L)
  return ('HUB_GETTER_BCL_MAP_RSA_DESCRIPTOR_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' roles='+($out -join ',')+
    ' historicalNamedBytesEqual=true candidateParity=true imageDigestMatch=true contentDigestMatch=true attrTopLevelFraming=true attrOrder=true rsaPublicDescriptor=true signatureRepresentativeRange=true preimageHashComputed=true signatureVerified=false topLevelOnly=true subjectNotInterpreted=true directRolesAll=true specializedProvider=ok assemblySetStable=true namedRead=true namedAcl=true heldFreshHash=true managedRetired=true physicalId=false loadedImage=false signature=false signer=false catalog=false typeLookup=false import=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false')
}
$phase='context';$co=[pscustomobject]@{pending=$false;hashPending=$false;hash=$null;temp=$null;held=[Collections.Generic.List[object]]::new();total=0L;roots=$null}
try{
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  AssertBclObservationContext $wrapperPath $selected
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=GetFixedBclRoles;NeedBcl ($fixedAssemblies.Length -eq 10)
  $mapNames=GetFixedNamedMapRoles;$pePins=GetFixedPePins;$candidatePins=GetFixedCandidatePins;NeedBcl ($mapNames.Length -eq 3 -and $pePins.Length -eq 3 -and $candidatePins.Length -eq 3)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($name in $fixedAssemblies){
    $fact=FixedAssemblyMetadata $before $name $base;NeedBcl ($fact.category -ceq 'ok');$known.Add($fact.value)
  }
  $provider=FixedAssemblyMetadata $before 'System.Collections.Specialized' $base;NeedBcl ($provider.category -ceq 'ok')
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*90)
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='stock-roots';$co.roots=FixedRootFacts;RecheckFixedRoots
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  for($i=0;$i -lt 3;$i++){
    $phase='hold-'+($i+1);HoldFixedMapRole $i
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  NeedBcl ($co.total -eq 35812784L)
  $out=[Collections.Generic.List[object]]::new()
  for($i=0;$i -lt 3;$i++){
    $phase='pe-format-'+($i+1);$r=$co.held[$i];RecheckFixedRoots
    NeedBcl ($r.facts.bytes -eq $pePins[$i].bytes -and $r.sha -ceq $pePins[$i].sha -and (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false)))
    $src=[pscustomobject]@{kind='held';index=$i;row=$r;fixture=$null;length=[long]$r.facts.bytes;read=0L;records=0;descriptor=$null;image=$null}
    $presence=GetPePresence $src;NeedBcl ($presence -ceq 'present')
    $phase='pkcs7-format-'+($i+1);$body=ReadPeRecordBody $src;$candidate=GetDerCandidate $body $src.descriptor.pad $true $true $true
    $candidateSha=HashDerCandidate $body $candidate;NeedBcl ($candidateSha -ceq $candidatePins[$i])
    $phase='image-digest-'+($i+1);$imageMatch=MatchHeldImageDigest $src $body $candidate;NeedBcl ($imageMatch -is [bool] -and $imageMatch)
    $phase='content-digest-'+($i+1);$contentMatch=MatchSpcContentDigest $src $body $candidate;NeedBcl ($contentMatch -is [bool] -and $contentMatch)
    $phase='rsa-preimage-'+($i+1);NeedBcl ($null -ne $candidate.rsa);$preimageComputed=HashRetagPreimage $src $body $candidate;NeedBcl ($preimageComputed -is [bool] -and $preimageComputed)
    $body=$null;$candidate=$null;$src=$null
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
    $phase='recheck-'+($i+1);RecheckFixedMapRole $i
    $out.Add([pscustomobject]@{bytes=$co.held[$i].facts.bytes;sha=$co.held[$i].sha;candidate=$candidateSha;imageMatch=$imageMatch;contentMatch=$contentMatch;rsaDescriptor=$true;preimageComputed=$preimageComputed})
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies();SameAssemblySet $before $after
  for($i=0;$i -lt 10;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base
    NeedBcl ($fact.category -ceq 'ok' -and [object]::ReferenceEquals($fact.value,$known[$i]))
  }
  $again=FixedAssemblyMetadata $after 'System.Collections.Specialized' $base
  NeedBcl ($again.category -ceq 'ok' -and [object]::ReferenceEquals($again.value,$provider.value))
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  for($i=2;$i -ge 0;$i--){
    $phase='retire-'+($i+1);CloseFixedMapRole $i
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.hash -and $null -eq $co.temp -and $co.held.Count -eq 0)
  RecheckFixedRoots;AssertBclObservationContext $wrapperPath $selected
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='receipt';[Console]::WriteLine((FormatFixedMapRsaDescriptorReceipt ($out.ToArray()) $shape));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|stock-roots|hold-[1-3]|pe-format-[1-3]|pkcs7-format-[1-3]|image-digest-[1-3]|content-digest-[1-3]|rsa-preimage-[1-3]|recheck-[1-3]|assembly-readback|retire-[1-3]|receipt)\z'){$phase='context'}
  # Never force cleanup or attest retirement on uncertain acquisition/closure. Owner remains rooted until natural host exit.
  $parked=($co.pending -or $co.hashPending -or $null -ne $co.hash -or $null -ne $co.temp -or $co.held.Count -gt 0)
  [Console]::WriteLine('HUB_GETTER_BCL_MAP_RSA_DESCRIPTOR_REFUSED phase='+$phase+' parked='+$parked.ToString().ToLowerInvariant()+' qualification=false typeLookup=false import=false native=false compile=false key=false kat=false network=false node=false npm=false upload=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
