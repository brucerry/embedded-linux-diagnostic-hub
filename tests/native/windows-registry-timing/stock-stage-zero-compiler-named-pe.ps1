# Pure-only compiler PE/CLI envelope finite diagnostic. Named file dispatch permanently disabled; no type/ref discovery/import/native/compile/key or product operations.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerStageZeroCompilerNamedPeApproved=$false
$ownerStageZeroCompilerPePureApproved=$true
if($ownerStageZeroCompilerNamedPeApproved -or -not $ownerStageZeroCompilerPePureApproved){[Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_PE_PURE_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl','System.Security.AccessControl','System.Security.Principal.Windows')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  if($script:postPure){$script:pureCheckpoint='post-context-repo'}
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-stock-stage-zero-compiler-named-pe-pure-postguard-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-stock-stage-zero-compiler-named-pe.yml@'+$env:GITHUB_REF))
  if($script:postPure){$script:pureCheckpoint='post-context-shell'}
  NeedBcl ($selected -cin @($lower,$upper) -and [Environment]::ProcessPath -ceq $selected -and $env:SystemDrive -ceq 'C:' -and
    $env:ProgramFiles -ceq 'C:\Program Files' -and $PSHOME -ceq $base -and $PSVersionTable.PSEdition -ceq 'Core' -and
    $PSVersionTable.PSVersion.ToString() -ceq '7.6.11' -and [Environment]::Version.Major -eq 10 -and
    [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -and
    [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and
    [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8 -and
    $PSModuleAutoLoadingPreference -ceq 'None')
  if($script:postPure){$script:pureCheckpoint='post-context-entry'}
  $entry=[Reflection.Assembly]::GetEntryAssembly()
  NeedBcl ($null -ne $entry -and -not $entry.IsDynamic -and $entry.Location -ceq $entryPath -and
    [object].Assembly.Location -ceq ($base+'\System.Private.CoreLib.dll') -and [object].Assembly.GetName().Version.Major -eq 10 -and
    [psobject].Assembly.Location -ceq ($base+'\System.Management.Automation.dll'))
  if($script:postPure){$script:pureCheckpoint='post-context-argv'}
  $argv=[Environment]::GetCommandLineArgs()
  NeedBcl ($argv.Length -eq 6 -and $argv[0] -cin @($entryPath,$lower,$upper) -and
    $argv[1] -ceq '-NoLogo' -and $argv[2] -ceq '-NoProfile' -and $argv[3] -ceq '-NonInteractive' -and $argv[4] -ceq '-File' -and $argv[5] -ceq $wrapperPath)
  if($script:postPure){$script:pureCheckpoint='post-context-wrapper'}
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
function LiveFixed{NeedBcl ([Diagnostics.Stopwatch]::GetTimestamp() -lt $(if($co.retiring){$retireUntil}else{$workUntil}))}
function GetFixedNamedMapRoles{
  return ,@('Microsoft.CodeAnalysis','Microsoft.CodeAnalysis.CSharp','System.Reflection.Metadata','System.Collections.Immutable')
}
function SameAssemblySet($before,$after){
  NeedBcl ($before.Length -gt 0 -and $before.Length -eq $after.Length -and $after.Length -le 512)
  foreach($one in $before){$count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  foreach($one in $after){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
}
function SamePostPureAssemblySet($before,$after){
  $script:pureCheckpoint='post-set-before';NeedBcl ($before.Length -gt 0)
  $script:pureCheckpoint='post-set-count'
  if($after.Length -gt 512){$script:postCountDirection='overcap'}
  elseif($after.Length -gt $before.Length){$script:postCountDirection='expanded'}
  elseif($after.Length -lt $before.Length){$script:postCountDirection='contracted'}
  NeedBcl ($before.Length -eq $after.Length)
  $script:pureCheckpoint='post-set-cap';NeedBcl ($after.Length -le 512)
  $script:pureCheckpoint='post-set-before-reference'
  foreach($one in $before){$count=0;foreach($two in $after){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
  $script:pureCheckpoint='post-set-after-reference'
  foreach($one in $after){$count=0;foreach($two in $before){if([object]::ReferenceEquals($one,$two)){$count++}};NeedBcl ($count -eq 1)}
}
function ReadPeSlice($src,[long]$at,[int]$count){
  LiveFixed;NeedBcl ($src.length -is [long] -and $src.length -gt 0 -and $src.length -le 134217728L -and $at -ge 0L -and $count -ge 1 -and $count -le 4096 -and $at -le $src.length-[long]$count -and $src.read -is [long] -and $src.read -ge 0L -and $src.read -le 32768L-[long]$count)
  $buf=[byte[]]::new($count)
  NeedBcl ($src.kind -ceq 'synthetic')
    NeedBcl ($src.index -eq -1 -and $null -eq $src.row -and $src.fixture -is [byte[]] -and $src.fixture.Length -eq $src.length -and $src.length -le 4096L)
    for($i=0;$i -lt $count;$i++){$buf[$i]=$src.fixture[[int]($at+[long]$i)]}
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
  $script:pureCheckpoint='pure-entry';$length=$src.length;NeedBcl ($length -is [long] -and $length -ge 64L -and $src.read -eq 0L)
  $script:pureCheckpoint='dos';$dos=ReadPeSlice $src 0L 64;NeedBcl ((PeU16 $dos 0) -eq 0x5a4dL)
  $nt=PeU32 $dos 60;NeedBcl ($nt -ge 64L -and $nt -le 1048576L -and $nt -le $length-24L)
  $script:pureCheckpoint='pe';$head=ReadPeSlice $src $nt 24;NeedBcl ((PeU32 $head 0) -eq 0x4550L)
  $machine=PeU16 $head 4;$sections=PeU16 $head 6;$optSize=PeU16 $head 20
  NeedBcl ($sections -ge 1L -and $sections -le 96L -and $optSize -ge 2L -and $optSize -le 4096L -and ((PeU16 $head 22) -band 0x2002L) -eq 0x2002L)
  $script:pureCheckpoint='optional';$optAt=$nt+24L;NeedBcl ($optAt -le $length-$optSize)
  $opt=ReadPeSlice $src $optAt ([int]$optSize);$magic=PeU16 $opt 0
  if($magic -eq 0x10bL -and $machine -eq 0x14cL){$countAt=92;$dirAt=96;$form='pe32'}
  elseif($magic -eq 0x20bL -and $machine -eq 0x8664L){$countAt=108;$dirAt=112;$form='pe32plus'}
  else{NeedBcl $false}
  NeedBcl ($optSize -ge [long]$dirAt+120L)
  $dirs=PeU32 $opt $countAt;NeedBcl ($dirs -ge 15L -and $dirs -le 16L -and [long]$dirAt+8L*$dirs -le $optSize)
  $sizeHeaders=PeU32 $opt 60;$sectAt=$optAt+$optSize;$sectBytes=40L*$sections
  NeedBcl ($sectAt -le $length-$sectBytes -and $sizeHeaders -ge $sectAt+$sectBytes -and $sizeHeaders -le $length)
  $script:pureCheckpoint='sections';$sec=ReadPeSlice $src $sectAt ([int]$sectBytes);$rows=[Collections.Generic.List[object]]::new()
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
  $script:pureCheckpoint='cli-map';$cliRva=PeU32 $opt ($dirAt+112);$cliSize=PeU32 $opt ($dirAt+116);NeedBcl ($cliSize -eq 72L)
  $cliAt=MapCliRange $rows $cliRva $cliSize $length;$cli=ReadPeSlice $src $cliAt 72
  $script:pureCheckpoint='cli-header';NeedBcl ((PeU32 $cli 0) -eq 72L)
  $script:pureCheckpoint='metadata-map';$mdRva=PeU32 $cli 8;$mdSize=PeU32 $cli 12;$flags=PeU32 $cli 16
  NeedBcl ($mdSize -ge 32L -and $mdSize -le 33554432L -and ($flags -band (-1L -bxor 0x3001fL)) -eq 0L -and ($flags -band 0x10L) -eq 0L)
  $mdAt=MapCliRange $rows $mdRva $mdSize $length
  NeedBcl ((DisjointCli $cliRva $cliSize $mdRva $mdSize) -and (DisjointCli $cliAt $cliSize $mdAt $mdSize))
  $script:pureCheckpoint='native-map';$nativeRva=PeU32 $cli 64;$nativeSize=PeU32 $cli 68;$native='absent'
  if($nativeRva -ne 0L -or $nativeSize -ne 0L){
    NeedBcl ($nativeRva -gt 0L -and $nativeSize -gt 0L -and $nativeSize -le 33554432L)
    $nativeAt=MapCliRange $rows $nativeRva $nativeSize $length
    NeedBcl ((DisjointCli $nativeRva $nativeSize $cliRva $cliSize) -and (DisjointCli $nativeRva $nativeSize $mdRva $mdSize) -and (DisjointCli $nativeAt $nativeSize $cliAt $cliSize) -and (DisjointCli $nativeAt $nativeSize $mdAt $mdSize))
    $native='present'
  }
  $script:pureCheckpoint='metadata-root';$root=ReadPeSlice $src $mdAt 16;NeedBcl ((PeU32 $root 0) -eq 0x424a5342L -and (PeU32 $root 8) -eq 0L)
  $script:pureCheckpoint='version';$versionLen=PeU32 $root 12;NeedBcl ($versionLen -ge 4L -and $versionLen -le 128L -and ($versionLen -band 3L) -eq 0L -and $versionLen -le $mdSize-20L)
  $version=ReadPeSlice $src ($mdAt+16L) ([int]$versionLen);$nul=-1
  for($i=0;$i -lt $version.Length;$i++){
    $v=$version[$i]
    if($nul -ge 0){NeedBcl ($v -eq 0)}elseif($v -eq 0){$nul=$i}else{NeedBcl ($v -ge 32 -and $v -le 126)}
  }
  NeedBcl ($nul -gt 0 -and $versionLen-$nul -le 4L)
  $script:pureCheckpoint='stream-count';$cursor=16L+$versionLen;$aux=ReadPeSlice $src ($mdAt+$cursor) 4;$cursor+=4L
  $streamCount=PeU16 $aux 2;NeedBcl ((PeU16 $aux 0) -eq 0L -and $streamCount -ge 1L -and $streamCount -le 8L)
  $streams=[Collections.Generic.List[object]]::new();$names=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $script:pureCheckpoint='stream-header'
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
  $script:pureCheckpoint='stream-range';NeedBcl ($names.Contains('#~') -xor $names.Contains('#-'))
  for($i=0;$i -lt $streams.Count;$i++){
    $st=$streams[$i];NeedBcl ($st.off -ge $cursor -and ($st.name -cnotin @('#~','#-') -or $st.size -gt 0L))
    for($j=0;$j -lt $i;$j++){
      $other=$streams[$j];if($st.size -gt 0L -and $other.size -gt 0L){NeedBcl (DisjointCli $st.off $st.size $other.off $other.size)}
    }
  }
  $script:pureCheckpoint='result';return [pscustomobject]@{form=$form;ilOnly=(($flags -band 1L) -eq 1L);nativeHeader=$native}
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
  try{$null=PureCompilerPe $b}catch{
    LiveFixed
    $script:pureOriginalCategory=if($_.Exception.Message -ceq 'bcl-loaded-observation-refused'){'need'}else{'other'}
    if($script:pureOriginalCategory -cne 'need'){$script:pureCheckpoint='negative-wrong-error'}
    NeedBcl ($_.Exception.Message -ceq 'bcl-loaded-observation-refused');$refused=$true
    $script:pureOriginalCategory='none'
  }
  if(-not $refused){$script:pureCheckpoint='negative-unexpected-pass'}
  NeedBcl $refused
}
function RunCompilerPePure{
  $script:pureOrdinal=1;$script:pureCheckpoint='fixture-construct'
  $r=PureCompilerPe (NewCompilerPeFixture);$script:pureCheckpoint='positive-assert';NeedBcl ($r.form -ceq 'pe32' -and $r.ilOnly -and $r.nativeHeader -ceq 'absent')
  $script:pureOrdinal=2;$script:pureCheckpoint='fixture-construct'
  $r=PureCompilerPe (NewCompilerPeFixture $true);$script:pureCheckpoint='positive-assert';NeedBcl ($r.form -ceq 'pe32plus' -and $r.ilOnly -and $r.nativeHeader -ceq 'absent')
  $script:pureOrdinal=3;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 576 4 4608;PutPeLE $b 580 4 16
  $r=PureCompilerPe $b;$script:pureCheckpoint='positive-assert';NeedBcl ($r.nativeHeader -ceq 'present')
  $script:pureOrdinal=4;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 576 4 4608;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=5;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 576 4 4224;PutPeLE $b 580 4 16;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=6;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 360 4 4294967280L;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=7;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 388 4 4294967280L;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=8;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 384 4 64;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=9;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 134 2 2;PutPeLE $b 424 4 32;PutPeLE $b 428 4 4150;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=10;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 524 4 33554433;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=11;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 684 4 64;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=12;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';[Array]::Clear($b,692,12);$b[692]=35;$b[693]=126;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=13;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';$b[683]=1;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=14;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 670 2 9;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=15;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';$b[667]=1;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=16;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';PutPeLE $b 684 4 32;ExpectCompilerPeRefusal $b
  $script:pureOrdinal=17;$script:pureCheckpoint='fixture-construct'
  $b=NewCompilerPeFixture;$script:pureCheckpoint='fixture-mutate';$short=[byte[]]::new(700);[Array]::Copy($b,$short,700);ExpectCompilerPeRefusal $short
}
$script:pureOrdinal=0;$script:pureCheckpoint='context';$script:pureOriginalCategory='none';$script:postPure=$false;$script:postCountDirection='none'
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
  $phase='pure';RunCompilerPePure;$script:postPure=$true;$script:pureCheckpoint='post-set-snapshot'
  $after=[AppDomain]::CurrentDomain.GetAssemblies();SamePostPureAssemblySet $before $after
  $script:pureCheckpoint='post-context';AssertBclObservationContext $wrapperPath $selected
  $script:pureCheckpoint='post-deadline';LiveFixed
  $script:pureCheckpoint='post-ordinal';NeedBcl ($script:pureOrdinal -eq 17)
  $script:pureCheckpoint='post-category';NeedBcl ($script:pureOriginalCategory -ceq 'none')
  $script:pureCheckpoint='post-named-owner';NeedBcl (-not $ownerStageZeroCompilerNamedPeApproved)
  $script:pureCheckpoint='post-held-count';NeedBcl ($co.held.Count -eq 0)
  $script:pureCheckpoint='post-pending';NeedBcl (-not $co.pending)
  $script:pureCheckpoint='post-hash-pending';NeedBcl (-not $co.hashPending)
  [Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_PE_PURE_COMPLETE controls=17 assemblySetStable=true namedRead=false qualification=false typeLookup=false import=false load=false native=false compile=false providerAdmitted=false codeAdmission=false release=false');exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|pure)\z'){$phase='context'}
  $ordinal=$script:pureOrdinal;if($ordinal -lt 0 -or $ordinal -gt 17){$ordinal=0}
  $cp=$script:pureCheckpoint;if($cp -cnotmatch '\A(?:context|fixture-construct|fixture-mutate|pure-entry|dos|pe|optional|sections|cli-map|cli-header|metadata-map|native-map|metadata-root|version|stream-count|stream-header|stream-range|result|positive-assert|negative-wrong-error|negative-unexpected-pass|post-set-snapshot|post-set-before|post-set-count|post-set-cap|post-set-before-reference|post-set-after-reference|post-context|post-context-repo|post-context-shell|post-context-entry|post-context-argv|post-context-wrapper|post-deadline|post-ordinal|post-category|post-named-owner|post-held-count|post-pending|post-hash-pending)\z'){$cp='context'}
  $category=if($script:pureOriginalCategory -ceq 'other'){'other'}elseif($_.Exception.Message -ceq 'bcl-loaded-observation-refused'){'need'}else{'other'}
  $direction=$script:postCountDirection;if($direction -cnotin @('none','expanded','contracted','overcap')){$direction='none'}
  [Console]::WriteLine('HUB_STAGE_ZERO_COMPILER_PE_PURE_REFUSED phase='+$phase+' ordinal='+$ordinal+' checkpoint='+$cp+' category='+$category+' countDirection='+$direction+' namedRead=false qualification=false typeLookup=false import=false load=false native=false compile=false providerAdmitted=false codeAdmission=false release=false');exit 1
}
