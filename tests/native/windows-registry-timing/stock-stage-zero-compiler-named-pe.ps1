# Fixed four compiler named byte custody and inert PE/CLI envelope only. No type/ref discovery/import/native/compile/key or product operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerStageZeroCompilerNamedPeApproved=$true
if(-not $ownerStageZeroCompilerNamedPeApproved){[Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_NAMED_PE_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl','System.Security.AccessControl','System.Security.Principal.Windows')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-stock-stage-zero-compiler-named-pe-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-stock-stage-zero-compiler-named-pe.yml@'+$env:GITHUB_REF))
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
function LiveFixed{NeedBcl ([Diagnostics.Stopwatch]::GetTimestamp() -lt $(if($co.retiring){$retireUntil}else{$workUntil}))}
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
  return ,@('Microsoft.CodeAnalysis','Microsoft.CodeAnalysis.CSharp','System.Reflection.Metadata','System.Collections.Immutable')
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
function ReadPeSlice($src,[long]$at,[int]$count){
  LiveFixed;NeedBcl ($src.length -is [long] -and $src.length -gt 0 -and $src.length -le 134217728L -and $at -ge 0L -and $count -ge 1 -and $count -le 4096 -and $at -le $src.length-[long]$count -and $src.read -is [long] -and $src.read -ge 0L -and $src.read -le 32768L-[long]$count)
  $buf=[byte[]]::new($count)
  if($src.kind -ceq 'synthetic'){
    NeedBcl ($src.index -eq -1 -and $null -eq $src.row -and $src.fixture -is [byte[]] -and $src.fixture.Length -eq $src.length -and $src.length -le 4096L)
    for($i=0;$i -lt $count;$i++){$buf[$i]=$src.fixture[[int]($at+[long]$i)]}
  }else{
    NeedBcl ($src.kind -ceq 'held' -and $null -eq $src.fixture -and $src.index -ge 0 -and $src.index -lt 4 -and $co.held.Count -eq 4 -and -not $co.pending -and -not $co.hashPending)
    $r=$src.row;NeedBcl ([object]::ReferenceEquals($r,$co.held[$src.index]) -and $r.facts.bytes -eq $src.length -and $r.sha -cmatch '\A[a-f0-9]{64}\z' -and $r.facts.path -ceq ($base+'\'+$mapNames[$src.index]+'.dll') -and $null -ne $r.stream -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $src.length)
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
function MapCliRange($rows,[long]$rva,[long]$count,[long]$length){
  NeedBcl ($rva -gt 0L -and $count -gt 0L -and $rva -le 4294967296L-$count)
  $end=$rva+$count;$found=0;$at=0L
  foreach($r in $rows){
    LiveFixed
    if($r.extent -gt 0L -and $rva -lt $r.va+$r.extent -and $end -gt $r.va){
      NeedBcl ($rva -ge $r.va -and $count -le $r.fileExtent -and $rva-$r.va -le $r.fileExtent-$count)
      $at=$r.raw+$rva-$r.va;NeedBcl ($at -ge 0L -and $at -le $length-$count);$found++
    }
  }
  NeedBcl ($found -eq 1);return $at
}
function DisjointCli([long]$a,[long]$an,[long]$b,[long]$bn){
  return ($a+$an -le $b -or $b+$bn -le $a)
}
function GetCompilerPeEnvelope($src){
  $length=$src.length;NeedBcl ($length -is [long] -and $length -ge 64L -and $src.read -eq 0L)
  $dos=ReadPeSlice $src 0L 64;NeedBcl ((PeU16 $dos 0) -eq 0x5a4dL)
  $nt=PeU32 $dos 60;NeedBcl ($nt -ge 64L -and $nt -le 1048576L -and $nt -le $length-24L)
  $head=ReadPeSlice $src $nt 24;NeedBcl ((PeU32 $head 0) -eq 0x4550L)
  $machine=PeU16 $head 4;$sections=PeU16 $head 6;$optSize=PeU16 $head 20
  NeedBcl ($sections -ge 1L -and $sections -le 96L -and $optSize -ge 2L -and $optSize -le 4096L -and ((PeU16 $head 22) -band 0x2002L) -eq 0x2002L)
  $optAt=$nt+24L;NeedBcl ($optAt -le $length-$optSize)
  $opt=ReadPeSlice $src $optAt ([int]$optSize);$magic=PeU16 $opt 0
  if($magic -eq 0x10bL -and $machine -eq 0x14cL){$countAt=92;$dirAt=96;$form='pe32'}
  elseif($magic -eq 0x20bL -and $machine -eq 0x8664L){$countAt=108;$dirAt=112;$form='pe32plus'}
  else{NeedBcl $false}
  NeedBcl ($optSize -ge [long]$dirAt+120L)
  $dirs=PeU32 $opt $countAt;NeedBcl ($dirs -ge 15L -and $dirs -le 16L -and [long]$dirAt+8L*$dirs -le $optSize)
  $sizeHeaders=PeU32 $opt 60;$sectAt=$optAt+$optSize;$sectBytes=40L*$sections
  NeedBcl ($sectAt -le $length-$sectBytes -and $sizeHeaders -ge $sectAt+$sectBytes -and $sizeHeaders -le $length)
  $sec=ReadPeSlice $src $sectAt ([int]$sectBytes);$rows=[Collections.Generic.List[object]]::new()
  for($i=0;$i -lt $sections;$i++){
    LiveFixed;$v=PeU32 $sec (40*$i+8);$va=PeU32 $sec (40*$i+12);$n=PeU32 $sec (40*$i+16);$p=PeU32 $sec (40*$i+20)
    $extent=[Math]::Max($v,$n);$fileExtent=[Math]::Min($v,$n)
    NeedBcl ($extent -eq 0L -or ($va -ge $sizeHeaders -and $va -le 4294967296L-$extent))
    if($n -gt 0L){NeedBcl ($p -ge $sizeHeaders -and $p -le $length-$n)}
    foreach($old in $rows){
      if($extent -gt 0L -and $old.extent -gt 0L){NeedBcl (DisjointCli $va $extent $old.va $old.extent)}
      if($n -gt 0L -and $old.rawSize -gt 0L){NeedBcl (DisjointCli $p $n $old.raw $old.rawSize)}
    }
    $rows.Add([pscustomobject]@{va=$va;extent=$extent;fileExtent=$fileExtent;raw=$p;rawSize=$n})
  }
  $cliRva=PeU32 $opt ($dirAt+112);$cliSize=PeU32 $opt ($dirAt+116);NeedBcl ($cliSize -eq 72L)
  $cliAt=MapCliRange $rows $cliRva $cliSize $length;$cli=ReadPeSlice $src $cliAt 72
  NeedBcl ((PeU32 $cli 0) -eq 72L)
  $mdRva=PeU32 $cli 8;$mdSize=PeU32 $cli 12;$flags=PeU32 $cli 16
  NeedBcl ($mdSize -ge 32L -and $mdSize -le 33554432L -and ($flags -band (-1L -bxor 0x3001fL)) -eq 0L -and ($flags -band 0x10L) -eq 0L)
  $mdAt=MapCliRange $rows $mdRva $mdSize $length
  NeedBcl ((DisjointCli $cliRva $cliSize $mdRva $mdSize) -and (DisjointCli $cliAt $cliSize $mdAt $mdSize))
  $nativeRva=PeU32 $cli 64;$nativeSize=PeU32 $cli 68;$native='absent'
  if($nativeRva -ne 0L -or $nativeSize -ne 0L){
    NeedBcl ($nativeRva -gt 0L -and $nativeSize -gt 0L -and $nativeSize -le 33554432L)
    $nativeAt=MapCliRange $rows $nativeRva $nativeSize $length
    NeedBcl ((DisjointCli $nativeRva $nativeSize $cliRva $cliSize) -and (DisjointCli $nativeRva $nativeSize $mdRva $mdSize) -and (DisjointCli $nativeAt $nativeSize $cliAt $cliSize) -and (DisjointCli $nativeAt $nativeSize $mdAt $mdSize))
    $native='present'
  }
  $root=ReadPeSlice $src $mdAt 16;NeedBcl ((PeU32 $root 0) -eq 0x424a5342L -and (PeU32 $root 8) -eq 0L)
  $versionLen=PeU32 $root 12;NeedBcl ($versionLen -ge 4L -and $versionLen -le 128L -and ($versionLen -band 3L) -eq 0L -and $versionLen -le $mdSize-20L)
  $version=ReadPeSlice $src ($mdAt+16L) ([int]$versionLen);$nul=-1
  for($i=0;$i -lt $version.Length;$i++){
    $v=$version[$i]
    if($nul -ge 0){NeedBcl ($v -eq 0)}elseif($v -eq 0){$nul=$i}else{NeedBcl ($v -ge 32 -and $v -le 126)}
  }
  NeedBcl ($nul -gt 0 -and $versionLen-$nul -le 4L)
  $cursor=16L+$versionLen;$aux=ReadPeSlice $src ($mdAt+$cursor) 4;$cursor+=4L
  $streamCount=PeU16 $aux 2;NeedBcl ((PeU16 $aux 0) -eq 0L -and $streamCount -ge 1L -and $streamCount -le 8L)
  $streams=[Collections.Generic.List[object]]::new();$names=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  for($i=0;$i -lt $streamCount;$i++){
    LiveFixed;NeedBcl ($cursor -le $mdSize-12L)
    $sh=ReadPeSlice $src ($mdAt+$cursor) 8;$cursor+=8L;$off=PeU32 $sh 0;$size=PeU32 $sh 4
    $name='';$done=$false
    for($j=0;$j -lt 8 -and -not $done;$j++){
      NeedBcl ($cursor -le $mdSize-4L);$word=ReadPeSlice $src ($mdAt+$cursor) 4;$cursor+=4L
      foreach($v in $word){
        if($done){NeedBcl ($v -eq 0)}elseif($v -eq 0){$done=$true}else{NeedBcl ($v -ge 33 -and $v -le 126);$name+=[char]$v}
      }
    }
    NeedBcl ($done -and $name -cin @('#~','#-','#Strings','#Blob','#GUID','#US') -and $names.Add($name) -and ($off -band 3L) -eq 0L -and $off -le $mdSize-$size)
    $streams.Add([pscustomobject]@{off=$off;size=$size;name=$name})
  }
  NeedBcl ($names.Contains('#~') -xor $names.Contains('#-'))
  for($i=0;$i -lt $streams.Count;$i++){
    $st=$streams[$i];NeedBcl ($st.off -ge $cursor -and ($st.name -cnotin @('#~','#-') -or $st.size -gt 0L))
    for($j=0;$j -lt $i;$j++){
      $other=$streams[$j];if($st.size -gt 0L -and $other.size -gt 0L){NeedBcl (DisjointCli $st.off $st.size $other.off $other.size)}
    }
  }
  return [pscustomobject]@{form=$form;ilOnly=(($flags -band 1L) -eq 1L);nativeHeader=$native}
}
function PutPeLE([byte[]]$b,[int]$i,[int]$width,[long]$v){
  NeedBcl ($width -in @(2,4) -and $i -ge 0 -and $i -le $b.Length-$width -and $v -ge 0L -and $v -le 4294967295L -and ($width -eq 4 -or $v -le 65535L))
  for($k=0;$k -lt $width;$k++){$b[$i+$k]=[byte](($v -shr (8*$k)) -band 255L)}
}
function NewCompilerPeFixture([bool]$plus=$false){
  $b=[byte[]]::new(2048)
  PutPeLE $b 0 2 0x5a4d;PutPeLE $b 60 4 128;PutPeLE $b 128 4 0x4550
  PutPeLE $b 134 2 1;PutPeLE $b 150 2 0x2002;PutPeLE $b 212 4 512
  if($plus){PutPeLE $b 132 2 0x8664;PutPeLE $b 148 2 240;PutPeLE $b 152 2 0x20b;PutPeLE $b 260 4 16;PutPeLE $b 376 4 4096;PutPeLE $b 380 4 72;$sec=392}
  else{PutPeLE $b 132 2 0x14c;PutPeLE $b 148 2 224;PutPeLE $b 152 2 0x10b;PutPeLE $b 244 4 16;PutPeLE $b 360 4 4096;PutPeLE $b 364 4 72;$sec=376}
  PutPeLE $b ($sec+8) 4 1536;PutPeLE $b ($sec+12) 4 4096;PutPeLE $b ($sec+16) 4 1536;PutPeLE $b ($sec+20) 4 512
  PutPeLE $b 512 4 72;PutPeLE $b 520 4 4224;PutPeLE $b 524 4 256;PutPeLE $b 528 4 1
  PutPeLE $b 640 4 0x424a5342;PutPeLE $b 652 4 12
  $v=[byte[]]@(118,52,46,48,46,51,48,51,49,57);[Array]::Copy($v,0,$b,656,$v.Length)
  PutPeLE $b 670 2 2;PutPeLE $b 672 4 64;PutPeLE $b 676 4 8;$b[680]=35;$b[681]=126
  PutPeLE $b 684 4 72;PutPeLE $b 688 4 8;$n=[byte[]]@(35,83,116,114,105,110,103,115);[Array]::Copy($n,0,$b,692,$n.Length)
  return ,$b
}
function PureCompilerPe([byte[]]$b){
  $src=[pscustomobject]@{kind='synthetic';index=-1;row=$null;fixture=$b;length=[long]$b.Length;read=0L}
  return GetCompilerPeEnvelope $src
}
function ExpectCompilerPeRefusal([byte[]]$b){
  $refused=$false
  try{$null=PureCompilerPe $b}catch{LiveFixed;NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$refused=$true}
  NeedBcl $refused
}
function RunCompilerPePure{
  $r=PureCompilerPe (NewCompilerPeFixture);NeedBcl ($r.form -ceq 'pe32' -and $r.ilOnly -and $r.nativeHeader -ceq 'absent')
  $r=PureCompilerPe (NewCompilerPeFixture $true);NeedBcl ($r.form -ceq 'pe32plus' -and $r.ilOnly -and $r.nativeHeader -ceq 'absent')
  $b=NewCompilerPeFixture;PutPeLE $b 576 4 4608;PutPeLE $b 580 4 16
  $r=PureCompilerPe $b;NeedBcl ($r.nativeHeader -ceq 'present')
  $b=NewCompilerPeFixture;PutPeLE $b 576 4 4608;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 576 4 4224;PutPeLE $b 580 4 16;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 360 4 4294967280L;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 388 4 4294967280L;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 384 4 64;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 134 2 2;PutPeLE $b 424 4 32;PutPeLE $b 428 4 4150;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 524 4 33554433;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 684 4 64;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;[Array]::Clear($b,692,12);$b[692]=35;$b[693]=126;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;$b[683]=1;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 670 2 9;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;$b[667]=1;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;PutPeLE $b 684 4 32;ExpectCompilerPeRefusal $b
  $b=NewCompilerPeFixture;$short=[byte[]]::new(700);[Array]::Copy($b,$short,700);ExpectCompilerPeRefusal $short
}
function HoldFixedMapRole([int]$index){
  RecheckFixedRoots;NeedBcl (-not $co.pending -and -not $co.hashPending -and $co.held.Count -eq $index -and $index -ge 0 -and $index -lt 4)
  $p=$base+'\'+$mapNames[$index]+'.dll';$facts=FixedStockFacts $p $false
  NeedBcl ($facts.bytes -gt 0L -and $facts.bytes -le 134217728L -and $co.total -le 536870912L-$facts.bytes)
  $r=[pscustomobject]@{facts=$facts;stream=$null;handle=$null;sha=$null}
  $co.pending=$true;$co.held.Add($r);RecheckFixedRoots;NeedBcl (FixedFactsEqual $facts (FixedStockFacts $p $false))
  $r.stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$r.handle=$r.stream.SafeFileHandle
  $r.sha=FixedHashHeld $r;NeedBcl ($r.sha -cmatch '\A[a-f0-9]{64}\z' -and (FixedFactsEqual $facts (FixedStockFacts $p $false)));RecheckFixedRoots
  $co.total+=$facts.bytes;$co.pending=$false
}
function RecheckFixedMapRole([int]$index){
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.temp -and $co.held.Count -eq 4 -and $index -ge 0 -and $index -lt 4)
  $r=$co.held[$index];NeedBcl ($r.facts.path -ceq ($base+'\'+$mapNames[$index]+'.dll'))
  LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  NeedBcl ((FixedHashHeld $r) -ceq $r.sha)
  $co.pending=$true;$co.temp=[pscustomobject]@{facts=$r.facts;stream=$null;handle=$null;sha=$null};RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  $co.temp.stream=[IO.File]::Open($r.facts.path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$co.temp.handle=$co.temp.stream.SafeFileHandle
  NeedBcl ((FixedHashHeld $co.temp) -ceq $r.sha)
  NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
  $co.temp.stream.Dispose();NeedBcl ($co.temp.handle.IsClosed);$co.temp=$null
  RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));$co.pending=$false
}
function CloseFixedMapRole([int]$index){
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.temp -and $co.held.Count -eq ($index+1) -and $index -ge 0 -and $index -lt 4)
  $r=$co.held[$index];NeedBcl ($r.facts.path -ceq ($base+'\'+$mapNames[$index]+'.dll') -and $null -ne $r.handle -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid)
  $co.pending=$true;LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false))
  RecheckFixedRoots;$r.stream.Dispose();NeedBcl ($r.handle.IsClosed)
  LiveFixed;RecheckFixedRoots;NeedBcl (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false));RecheckFixedRoots
  $co.held.RemoveAt($index);$co.pending=$false
}
function FormatCompilerNamedPe([object[]]$rows,[string]$shape){
  NeedBcl ($rows.Length -eq 4 -and $shape -cin @('exact-lower','exact-upper-extension'))
  $out=[Collections.Generic.List[string]]::new()
  for($i=0;$i -lt 4;$i++){
    $r=$rows[$i];NeedBcl ($r.form -cin @('pe32','pe32plus') -and $r.ilOnly -is [bool] -and $r.nativeHeader -cin @('absent','present'))
    $out.Add(([string]($i+1)+':'+$r.form+':'+$r.ilOnly.ToString().ToLowerInvariant()+':'+$r.nativeHeader))
  }
  return ('HUB_STAGE_ZERO_COMPILER_NAMED_PE_COMPLETE runtime=major10 ps=7.6.11 shape='+$shape+' roles='+($out -join ',')+
    ' compilerAbsent=true assemblySetStable=true namedRead=true namedAcl=true heldFreshHash=true managedRetired=true envelope=true publisher=false assemblyIdentity=false references=false loadedImage=false typeLookup=false import=false load=false native=false compile=false providerAdmitted=false codeAdmission=false release=false')
}
$phase='context';$co=[pscustomobject]@{pending=$false;hashPending=$false;hash=$null;temp=$null;held=[Collections.Generic.List[object]]::new();total=0L;roots=$null;retiring=$false}
try{
  $origin=[Diagnostics.Stopwatch]::GetTimestamp();$workUntil=$origin+[long]([Diagnostics.Stopwatch]::Frequency*120);$retireUntil=$origin+[long]([Diagnostics.Stopwatch]::Frequency*150)
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  LiveFixed;AssertBclObservationContext $wrapperPath $selected
  $shape=if($selected -ceq ($base+'\pwsh.exe')){'exact-lower'}else{'exact-upper-extension'}
  $fixedAssemblies=GetFixedBclRoles;NeedBcl ($fixedAssemblies.Length -eq 6)
  $mapNames=GetFixedNamedMapRoles;NeedBcl ($mapNames.Length -eq 4)
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512)
  $known=[Collections.Generic.List[Reflection.Assembly]]::new()
  foreach($name in $fixedAssemblies){
    $fact=FixedAssemblyMetadata $before $name $base;NeedBcl ($fact.category -ceq 'ok');$known.Add($fact.value)
  }
  foreach($name in $mapNames){NeedBcl ((FixedAssemblyMetadata $before $name $base).category -ceq 'absent')}
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='pure';RunCompilerPePure;SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $phase='stock-roots';$co.roots=FixedRootFacts;RecheckFixedRoots
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  for($i=0;$i -lt 4;$i++){
    $phase='hold-'+($i+1);HoldFixedMapRole $i
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  $out=[Collections.Generic.List[object]]::new()
  for($i=0;$i -lt 4;$i++){
    $phase='pe-format-'+($i+1);$r=$co.held[$i];RecheckFixedRoots
    NeedBcl ($r.sha -cmatch '\A[a-f0-9]{64}\z' -and (FixedFactsEqual $r.facts (FixedStockFacts $r.facts.path $false)))
    $src=[pscustomobject]@{kind='held';index=$i;row=$r;fixture=$null;length=[long]$r.facts.bytes;read=0L}
    $envShape=GetCompilerPeEnvelope $src;$src=$null
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
    $phase='recheck-'+($i+1);RecheckFixedMapRole $i
    $out.Add($envShape)
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies();SameAssemblySet $before $after
  for($i=0;$i -lt 6;$i++){
    $fact=FixedAssemblyMetadata $after $fixedAssemblies[$i] $base
    NeedBcl ($fact.category -ceq 'ok' -and [object]::ReferenceEquals($fact.value,$known[$i]))
  }
  foreach($name in $mapNames){NeedBcl ((FixedAssemblyMetadata $after $name $base).category -ceq 'absent')}
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  LiveFixed;$co.retiring=$true
  for($i=3;$i -ge 0;$i--){
    $phase='retire-'+($i+1);CloseFixedMapRole $i
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  }
  NeedBcl (-not $co.pending -and -not $co.hashPending -and $null -eq $co.hash -and $null -eq $co.temp -and $co.held.Count -eq 0)
  RecheckFixedRoots;AssertBclObservationContext $wrapperPath $selected
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies());LiveFixed
  $phase='receipt';[Console]::WriteLine((FormatCompilerNamedPe ($out.ToArray()) $shape));exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|pure|stock-roots|hold-[1-4]|pe-format-[1-4]|recheck-[1-4]|assembly-readback|retire-[1-4]|receipt)\z'){$phase='context'}
  $parked=($co.pending -or $co.hashPending -or $null -ne $co.hash -or $null -ne $co.temp -or $co.held.Count -gt 0)
  [Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_NAMED_PE_REFUSED phase='+$phase+' parked='+$parked.ToString().ToLowerInvariant()+' qualification=false publisher=false assemblyIdentity=false references=false typeLookup=false import=false load=false native=false compile=false providerAdmitted=false codeAdmission=false release=false')
  if($parked){while($true){[Threading.Thread]::Sleep(1000)}}
  exit 1
}
