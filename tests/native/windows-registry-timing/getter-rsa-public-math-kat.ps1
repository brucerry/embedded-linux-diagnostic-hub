# Fixed published public-only RSA mathematical KAT. No named-stock dispatch, RSA provider, key import, native, compiler, file, signature trust, or release authority.
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSModuleAutoLoadingPreference='None'
$ownerGetterRsaPublicMathKatApproved=$true
$ownerGetterNamedVerificationApproved=$false
if(-not $ownerGetterRsaPublicMathKatApproved -or $ownerGetterNamedVerificationApproved){[Console]::WriteLine('HUB_GETTER_RSA_PUBLIC_MATH_KAT_DISABLED');exit 1}
function NeedBcl([bool]$ok){if(-not $ok){throw 'bcl-loaded-observation-refused'}}
function GetFixedBclRoles{
  return ,@('System.Private.CoreLib','System.Management.Automation','System.Security.Cryptography','System.IO.FileSystem.AccessControl',
    'System.Security.AccessControl','System.Security.Principal.Windows','System.Text.Json','System.Net.Http','System.Diagnostics.Process','System.IO.Compression')
}
function AssertBclObservationContext([string]$wrapperPath,[string]$selected){
  $base='C:\Program Files\PowerShell\7';$lower=$base+'\pwsh.exe';$upper=$base+'\pwsh.EXE';$entryPath=$base+'\pwsh.dll'
  NeedBcl ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-getter-rsa-public-math-kat-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
function LiveFixed{NeedBcl ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
# Work units are exact charged limb/byte loop iterations. Charge complete fixed loops before entering; no early success or uncharged variable loop.
function ChargeKat([long[]]$work,[long]$n){
  LiveFixed;NeedBcl ($work.Length -eq 2 -and $n -gt 0L -and $work[0] -ge 0L -and $work[1] -ge 0L -and $work[0] -le 8000000L-$n -and $work[1] -le 24000000L-$n)
  $work[0]+=$n;$work[1]+=$n
}
function HexKat([string]$v,[int]$bytes,[long[]]$work){
  NeedBcl ($bytes -ge 1 -and $bytes -le 512 -and $v.Length -eq 2*$bytes)
  $out=[byte[]]::new($bytes);ChargeKat $work ([long]$bytes*2L)
  for($i=0;$i -lt $bytes;$i++){
    if(($i -band 127) -eq 0){LiveFixed};$x=0L
    for($j=0;$j -lt 2;$j++){
      $c=[long][char]$v[$i*2+$j];$n=-1L
      if($c -ge 48L -and $c -le 57L){$n=$c-48L}elseif($c -ge 97L -and $c -le 102L){$n=$c-87L}
      NeedBcl ($n -ge 0L -and $n -le 15L);$x=$x*16L+$n
    }
    NeedBcl ($x -is [long] -and $x -ge 0L -and $x -le 255L);$out[$i]=[byte]$x
  }
  return ,$out
}
function LimbsKat([byte[]]$b,[int]$L,[long[]]$work){
  NeedBcl ($L -in @(128,192,256) -and $b.Length -eq 2*$L);$v=[long[]]::new($L);ChargeKat $work $L
  for($i=0;$i -lt $L;$i++){if(($i -band 127) -eq 0){LiveFixed};$at=$b.Length-2-2*$i;$v[$i]=([long]$b[$at] -shl 8)+[long]$b[$at+1]}
  return ,$v
}
function CompareKat([long[]]$a,[long[]]$b,[int]$L,[long[]]$work){
  NeedBcl ($L -in @(128,192,256) -and $a.Length -eq $L -and $b.Length -eq $L);ChargeKat $work $L;$order=0
  for($i=$L-1;$i -ge 0;$i--){
    if(($i -band 127) -eq 0){LiveFixed};$x=$a[$i];$y=$b[$i]
    if($x -lt 0L -or $x -gt 65535L -or $y -lt 0L -or $y -gt 65535L){throw 'bcl-loaded-observation-refused'}
    if($order -eq 0){if($x -lt $y){$order=-1}elseif($x -gt $y){$order=1}}
  }
  return $order
}
function NormalizeKat([long[]]$a,[long]$high,[long[]]$n,[int]$L,[long[]]$work){
  NeedBcl ($high -ge 0L -and $high -le 1L)
  $order=CompareKat $a $n $L $work
  if($high -ne 0L -or $order -ge 0){
    ChargeKat $work $L;$borrow=0L
    for($i=0;$i -lt $L;$i++){
      if(($i -band 127) -eq 0){LiveFixed};$x=[long]$a[$i]-[long]$n[$i]-$borrow
      if($x -isnot [long] -or $x -lt -65536L -or $x -gt 65535L){throw 'bcl-loaded-observation-refused'};$borrow=0L
      if($x -lt 0L){$x+=65536L;$borrow=1L};$a[$i]=$x
    }
    $high-=$borrow
  }
  NeedBcl ($high -eq 0L -and (CompareKat $a $n $L $work) -eq -1);return ,$a
}
function EncodeKat([long[]]$a,[long[]]$n,[int]$L,[long[]]$work){
  NeedBcl ((CompareKat $a $n $L $work) -eq -1);$x=[long[]]::new($L);ChargeKat $work $L
  for($i=0;$i -lt $L;$i++){$x[$i]=$a[$i]}
  for($round=0;$round -lt 16*$L;$round++){
    LiveFixed;ChargeKat $work $L;$carry=0L
    for($i=0;$i -lt $L;$i++){
      if(($i -band 127) -eq 0){LiveFixed};$v=[long]$x[$i]*2L+$carry
      if($v -isnot [long] -or $v -lt 0L -or $v -gt 131071L){throw 'bcl-loaded-observation-refused'};$x[$i]=$v -band 65535L;$carry=$v -shr 16
    }
    $x=NormalizeKat $x $carry $n $L $work;NeedBcl ($x -is [long[]] -and $x.Length -eq $L)
  }
  return ,$x
}
function NPrimeKat([long]$n0,[long[]]$work){
  NeedBcl ($n0 -gt 0L -and $n0 -le 65535L -and ($n0 -band 1L) -eq 1L);$inv=1L;ChargeKat $work 4L
  for($i=0;$i -lt 4;$i++){
    LiveFixed;$v=[long]$inv*(2L-$n0*$inv)
    NeedBcl ($v -is [long] -and $v -ge -281474976710656L -and $v -le 281474976710656L);$inv=$v -band 65535L
  }
  $prime=(-$inv) -band 65535L;NeedBcl ((($n0*$prime+1L) -band 65535L) -eq 0L);return $prime
}
function MontKat([long[]]$a,[long[]]$b,[long[]]$n,[int]$L,[long]$prime,[long[]]$work){
  NeedBcl ((CompareKat $a $n $L $work) -eq -1 -and (CompareKat $b $n $L $work) -eq -1 -and $prime -ge 0L -and $prime -le 65535L -and (($n[0]*$prime+1L) -band 65535L) -eq 0L)
  $t=[long[]]::new(2*$L+2)
  for($i=0;$i -lt $L;$i++){
    LiveFixed;ChargeKat $work $L;$carry=0L
    for($j=0;$j -lt $L;$j++){
      if(($j -band 127) -eq 0){LiveFixed};$at=$i+$j
      $v=[long]$t[$at]+[long]$a[$i]*[long]$b[$j]+$carry
      if($v -isnot [long] -or $v -lt 0L -or $v -gt 4294967295L){throw 'bcl-loaded-observation-refused'}
      $t[$at]=$v -band 65535L;$carry=$v -shr 16
    }
    ChargeKat $work 1L;NeedBcl ($t[$i+$L] -eq 0L -and $carry -ge 0L -and $carry -le 65535L);$t[$i+$L]=$carry
  }
  for($i=0;$i -lt $L;$i++){
    LiveFixed;ChargeKat $work ($L+1L);$m=([long]$t[$i]*$prime) -band 65535L;$carry=0L
    for($j=0;$j -lt $L;$j++){
      if(($j -band 127) -eq 0){LiveFixed};$at=$i+$j
      $v=[long]$t[$at]+$m*[long]$n[$j]+$carry
      if($v -isnot [long] -or $v -lt 0L -or $v -gt 4294967295L){throw 'bcl-loaded-observation-refused'}
      $t[$at]=$v -band 65535L;$carry=$v -shr 16
    }
    ChargeKat $work ([long](2*$L+2-($i+$L)))
    for($j=$i+$L;$j -lt 2*$L+2;$j++){
      if(($j -band 127) -eq 0){LiveFixed};$v=[long]$t[$j]+$carry
      if($v -isnot [long] -or $v -lt 0L -or $v -gt 131070L){throw 'bcl-loaded-observation-refused'};$t[$j]=$v -band 65535L;$carry=$v -shr 16
    }
    NeedBcl ($carry -eq 0L -and $t[$i] -eq 0L)
  }
  NeedBcl ($t[2*$L+1] -eq 0L -and $t[2*$L] -le 1L);$x=[long[]]::new($L);ChargeKat $work ([long]$L*2L)
  for($i=0;$i -lt $L;$i++){if(($i -band 127) -eq 0){LiveFixed};NeedBcl ($t[$i] -eq 0L);$x[$i]=$t[$i+$L]}
  return ,(NormalizeKat $x $t[2*$L] $n $L $work)
}
function PublicMathKat([byte[]]$mod,[byte[]]$sig,[long[]]$work){
  NeedBcl ($mod.Length -in @(256,384,512) -and $sig.Length -eq $mod.Length -and ($mod[0] -band 128) -ne 0 -and ($mod[$mod.Length-1] -band 1) -eq 1)
  $L=$mod.Length -shr 1;$n=LimbsKat $mod $L $work;$s=LimbsKat $sig $L $work
  NeedBcl ($n -is [long[]] -and $s -is [long[]] -and $n.Length -eq $L -and $s.Length -eq $L)
  if((CompareKat $s $n $L $work) -ne -1){throw 'rsa-kat-representative-range-refused'};$zero=[long[]]::new($L);if((CompareKat $s $zero $L $work) -ne 1){throw 'rsa-kat-representative-range-refused'}
  $prime=NPrimeKat $n[0] $work;$x=EncodeKat $s $n $L $work;NeedBcl ($prime -is [long] -and $x -is [long[]] -and $x.Length -eq $L);$y=$x
  for($i=0;$i -lt 16;$i++){LiveFixed;$y=MontKat $y $y $n $L $prime $work;NeedBcl ($y -is [long[]] -and $y.Length -eq $L)}
  $y=MontKat $y $x $n $L $prime $work;NeedBcl ($y -is [long[]] -and $y.Length -eq $L);$one=[long[]]::new($L);$one[0]=1L;$y=MontKat $y $one $n $L $prime $work;NeedBcl ($y -is [long[]] -and $y.Length -eq $L)
  $out=[byte[]]::new($mod.Length);ChargeKat $work $L
  for($i=0;$i -lt $L;$i++){if(($i -band 127) -eq 0){LiveFixed};NeedBcl ($y[$i] -ge 0L -and $y[$i] -le 65535L);$at=$out.Length-2-2*$i;$out[$at]=[byte]($y[$i] -shr 8);$out[$at+1]=[byte]($y[$i] -band 255L)}
  return ,$out
}
function EmsaKat([byte[]]$em,[byte[]]$digest,[long[]]$work){
  NeedBcl ($em.Length -in @(256,384,512) -and $digest.Length -eq 32)
  $prefix=HexKat '3031300d060960864801650304020105000420' 19 $work;NeedBcl ($prefix -is [byte[]] -and $prefix.Length -eq 19)
  $pad=$em.Length-54;NeedBcl ($pad -ge 8);$match=$true;ChargeKat $work $em.Length
  for($i=0;$i -lt $em.Length;$i++){
    if(($i -band 127) -eq 0){LiveFixed};$want=0
    if($i -eq 1){$want=1}elseif($i -ge 2 -and $i -lt 2+$pad){$want=255}elseif($i -ge 3+$pad -and $i -lt 22+$pad){$want=$prefix[$i-(3+$pad)]}elseif($i -ge 22+$pad){$want=$digest[$i-(22+$pad)]}
    if($em[$i] -ne $want){$match=$false}
  }
  return $match
}
function GetPublicKatVectors{
  return ,@(
    [pscustomobject]@{id=1;bits=2048;valid=$true;modulus='b17cee77b459a465928d7f55778039ba22ba29a5ffe553fb4098a835e52d0adc85176ee4d6938220718de9ddc9d5bd3047ee59b9e6a8799e47968e63cda6289d7b6d83aa68e246d61c8c2ba1c40412ae6107af6fe92b485ccac20e52712103e0051c07c056fd8a617a95394baa5a9d036d7a513e7ae4abedb40a88803c07ed1921a2dcd79c3f3b195933398a25dbce8d8e10dab13832ca59a1693c23765037b3bf73587738c5160360360d318cbea5122fe516ad1c800150eb3c867922d37fd49085b8ebb07dd8c88bbb88befeb8baad61c7f96820b2a91db4dcb05bc7b3f2833543b0ae192ba6fa8848b9fbb3cdf8a99c206f6323e5c285cd757a5504a40899';exponent='010001';digest='185f8db32271fe25f561a6fc938b2e264306ec304eda518007d1764826381969';signature='2c749823f4387f4982b655cfc3254fe34b17e7edea581e635758cdb506d6ca132881e6e08bdcc605353540737661674294f7540eb6309a70c306c159a7896638025c5202174eec21e92485cb5642ab213a19c39506badbd9897cb9ec1d8b5a6487af3671ac0a2bc77d2f44aab41cbe0b0a4eeaf87540d94a821c828197c2f1c8a74b459a668e352ee51a2b0bf9abc42ae047722ac2d8c6fd9130d245a47f0f3980bca9bdeca5036f01f619d52bd940cd7fef0f9d9302cd89b82cc7d6fdaa126e4c063508617927e1ea4675085b51a1807802ea3eec29d28bc59e7da4858dad7339176482464aa434f0cc2f9f55a4eaecc9a7abbaa88414626b9b972d8cb21c16'},
    [pscustomobject]@{id=2;bits=3072;valid=$true;modulus='c6fe23792566023c265287c5ac6f71541c0994d11d059ee6403986efa21c24b51bd91d8862f9df79a4e328e3e27c83df260b25a9b43420affc44b51e8d7525b6f29c372a405104732007527a62ed82fac73f4892a80e09682a41a58cd347017f3be7d801334f92d9321aafd53b51bffabfc752cfccae0b1ee03bdaff9e428cc1c117f1ac96b4fe23f8c23e6381186a66fd59289339ae55c4bcdadbff84abdaa532240d4e1d28b2d0481dadd3b246557ca8fe18092817730b39e6ee378ffcc85b19ffdc916a9b991a6b66d4a9c7bab5f5e7a3722101142e7a4108c15d573b15289e07e46eaea07b42c2abcba330e99554b4656165bb4c0db2b6393a07eca575c51a93c4e15bdb0f747909447e3efe34c67ca8954b530e56a20a1b6d84d45ed1bcd3aa58ec06f184ee5857aaa819e1cca9a26f4e28d6b977d33916db9896d252d1afa762e287cb0d384cc75bfe53f4e922d02dd0a481c042e2d306b4b3c189371e575b25e0005a164cf69dd0976e4d5be476806ea6be6084e71ab4f5ac5c1b1203';exponent='010001';digest='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';signature='157ffb942b1363b5989ec4beb93fb0187ef016de4ce055620825d13c3dafd4fff621c71920e884ba28c5e98b328baac29ad4bfc4d2cae2f0ecb9d1b6c9fbdfc385aa565aaf6c5b3150e085e0316e21d7d440a873074e5d2700d961114ed420478647a4769d832691f7a004d934a89dc249c9343341902d5d0c3d1a623001265634216beacd5f756821f21c3b58111790657690918a2eafa9e85ab1ee44edd3d8bb89e892acf411ba9eaaeef88eca37dffbda72751c117364fd1b38c840d7b42318fcd011a4449aeffc2de32836d3a4f704d4c8ad4e078315d0d1758f098f2ea749ccce62aac592ac4041b5e733ba0431b88332a39a2af7f68f9bb1f469a793b280b964f285ce5cd1ff3adcd7dbd464a7c9414ed45791073f08415be2dd9f01dc2fec8c3a26fe97d9778e2b2fccf71a1ea5e9ce017d2d46778d7e37bb832ebd5825b3257a7852db5cb6c132bcf9ba3522a670b0e866585444ed3601fd32a922818ef6611626eee3ea99cfcfeeaa4c370567cc65e0479bd35e091b772d7445cade'},
    [pscustomobject]@{id=3;bits=3072;valid=$false;modulus='c6fe23792566023c265287c5ac6f71541c0994d11d059ee6403986efa21c24b51bd91d8862f9df79a4e328e3e27c83df260b25a9b43420affc44b51e8d7525b6f29c372a405104732007527a62ed82fac73f4892a80e09682a41a58cd347017f3be7d801334f92d9321aafd53b51bffabfc752cfccae0b1ee03bdaff9e428cc1c117f1ac96b4fe23f8c23e6381186a66fd59289339ae55c4bcdadbff84abdaa532240d4e1d28b2d0481dadd3b246557ca8fe18092817730b39e6ee378ffcc85b19ffdc916a9b991a6b66d4a9c7bab5f5e7a3722101142e7a4108c15d573b15289e07e46eaea07b42c2abcba330e99554b4656165bb4c0db2b6393a07eca575c51a93c4e15bdb0f747909447e3efe34c67ca8954b530e56a20a1b6d84d45ed1bcd3aa58ec06f184ee5857aaa819e1cca9a26f4e28d6b977d33916db9896d252d1afa762e287cb0d384cc75bfe53f4e922d02dd0a481c042e2d306b4b3c189371e575b25e0005a164cf69dd0976e4d5be476806ea6be6084e71ab4f5ac5c1b1203';exponent='010001';digest='bb5a52f42f9c9261ed4361f59422a1e30036e7c32b270c8807a419feca605023';signature='46da0267738cab66df530dbea6fbbebbe904ad3d6ea7e7a06e39a3b5f3e38bf5856624185080fc756941b226a52c8e6126d07714deb781f6f7944f47147c680aeb0dce310c7d6f429429ac73e562510678c23042b635116174a2c2f4e8e8becfee1e4ba3cfbf4e2ee541c7f7c27b1916a2aa165cdeeaafb9f81c84e9754d196c3a9bdc777fc55d86b6bbd16270bc4d3cc75c2960f2a7a661105184b436a31de2cefad722a14abc1cd2f2c75738b2c81580fecff78d7d385b20d1a03d4aa2c21a168e13da18fd628e34be16d821b48136b6dcf7594ab3e1243c0a2a9e785fe40436cc6fc460879b673b068cd35a9114b59c2dc61fb875310e103610b74aa5e3620c51a257dcc3b9b0adbe774426ede0f779ea9d370f18a19d8844ed9f5d90ebfc4e0607a467645711da2b500840d4851e3de63723283bda8d08acc51a012699df0e8f5aabe269206f93ba4ca6597e17cdc01d2ead46b5dd2433b82237da01518ee3168b133b6a42e9a73194fcf9162b71d08528254c34b20d692e141c657c969d'},
    [pscustomobject]@{id=4;bits=4096;valid=$true;modulus='956353ecb7561945dc5544e4602466078c93f28507701ffd39e2a9813c8ac8740e6ad61c955d484e513b3dcea527e001a018ee2c207c1806a96763280236cd3c820dff79837c9b709cb4b522d3ddbc9192242259c43be75ea244d37ccfa8a4c75024a2cf7cc76e842ea69cc7ca1227405b070047387a5068e4976e4b8ed5f9aadd7b4db024fbb8d7bd8a040d8f6610c1c6eb1d4b606dfd182235d0360880304d5a750603af0c424b8c8e6dbc12c3697d2d609c97547e774e2e362ea96d1690dc9432112c535258b3db2c4c32ad510d6c07ad0788357883869efb8b629298724847925cf42b34386be700f02903db5852276bee2370941f397bdc3905e30964a0b5e73602703340960c3ed6078263b611f197955fecce4b9a32e43cd1d2e5e87c4ceb65edc8853a7ee31d28e16e5adffb8ac7b760fbfc63d5f174f4d0936461dbb12c964a6b6d6cee752e5fca1ab4a9fd238dd3e8860a1d763d2019f9e7b99ed7666d4e038710f90e0093bc566987d6c0092f571376e705b342d066c54e6e2578927b92c1f0928de44e9a6e1f49b907c6aa4f605ec9c398d55df81c67373b03cc8110162fb417f96fd321048647dfcbb392455115cd912ea83351853e6a185284648842adcbd25e67174a3b93b8a64ce2ce9de0e8577b8b662ce32e2565782665dd38e5bb5fcc4fe12e4320dab7773b545a09c6d39d9dbad459f21f3e624ee6ed';exponent='010001';digest='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';signature='368105195f0dc82c2cd37e8edc6ddc0c983dc13ddcf6f9db9a24b52921e5280319a1bcf797f774066d643e5c99b811f0ad9df2a3f430f4848a03ddb97e06daa4d01ddd50bf2b638935cd26b19d6ffccba884a4e7cba35830c6cc5ccce38bc0fcc4ea421347e241711a551c67923b3daaf2e9c51635d416cc2393a9a4f108f84f26990c11dbaacea75e39dc6082b539cd2c0c8dda6c78cbad12e14a352b9dd5c92a3702d8538fcce0e92e26489ea83d75c174ab671210fbc6c397be2167864b519b5136d23a4363ef773ebc140e1da4b0a788d7b1f15a300375ee42b27261675fdfc60c29bab7022dc2e624c7d1f31e278ac089c5880e701bec41f63c8f897c0cecc5eff0a801dbc58d7d4df6e860c20e61f31d9ab2d50e8fbec7471070d8ed06c4c9c725cb63afde0cc4475d3dcb7dcad7eabd874ddf7294cd9d2a66b13b6367a14dfe3827da0c6c8b9e734deece80fd79609ce5ce0a16de6610fd04a09b0b2411bae2bc3222ab4c02867838d0c8346c60589e6204b226efb401841fb95da05ff32989ef935425b943d1b5d2f8af5113491a36c60a98c90b6453144f5fe00a0df3de8d02f0f59c7b94ddc7c8895b1dff8d88f69a9a2cfbb55eda0837800950601fc9e230a5514c9674fb576df8391c51ba0febc29c267462ed5337326b6f40d243ad7d81459ecabbd00126b2142e6ba10d9f903a9918d2280c63ee84b47062e1'},
    [pscustomobject]@{id=5;bits=4096;valid=$false;modulus='956353ecb7561945dc5544e4602466078c93f28507701ffd39e2a9813c8ac8740e6ad61c955d484e513b3dcea527e001a018ee2c207c1806a96763280236cd3c820dff79837c9b709cb4b522d3ddbc9192242259c43be75ea244d37ccfa8a4c75024a2cf7cc76e842ea69cc7ca1227405b070047387a5068e4976e4b8ed5f9aadd7b4db024fbb8d7bd8a040d8f6610c1c6eb1d4b606dfd182235d0360880304d5a750603af0c424b8c8e6dbc12c3697d2d609c97547e774e2e362ea96d1690dc9432112c535258b3db2c4c32ad510d6c07ad0788357883869efb8b629298724847925cf42b34386be700f02903db5852276bee2370941f397bdc3905e30964a0b5e73602703340960c3ed6078263b611f197955fecce4b9a32e43cd1d2e5e87c4ceb65edc8853a7ee31d28e16e5adffb8ac7b760fbfc63d5f174f4d0936461dbb12c964a6b6d6cee752e5fca1ab4a9fd238dd3e8860a1d763d2019f9e7b99ed7666d4e038710f90e0093bc566987d6c0092f571376e705b342d066c54e6e2578927b92c1f0928de44e9a6e1f49b907c6aa4f605ec9c398d55df81c67373b03cc8110162fb417f96fd321048647dfcbb392455115cd912ea83351853e6a185284648842adcbd25e67174a3b93b8a64ce2ce9de0e8577b8b662ce32e2565782665dd38e5bb5fcc4fe12e4320dab7773b545a09c6d39d9dbad459f21f3e624ee6ed';exponent='010001';digest='bb5a52f42f9c9261ed4361f59422a1e30036e7c32b270c8807a419feca605023';signature='634e2546cbbf631eba9a721e58cddebbea603786719da3487dab0cef6377cd53630b6d8ab0ea5df7af38f5991310501bb5cb916187e5714448ee3392042761275eadec78119bc7a035ebe9581ba9b346f9c0c3b71df34122d2b5c8f599dd4521d99e68ecdec77c05298a70b34eccbd4da59f3f92cb1377bfb470f89c799a240a716d7cb1cbc5de194e585e309116124c27df4adf3d9381da1232881be26eedd9c4d2708e042ee6a0b34bfb28a0c2226fcf91e4fc75ddd3689b4a6420ea6e5eef85e19caf611ffe7485dcfd8d782906773a3677890544b008137647e382d24d03131753eadb341bc8d050fb45b9ab7e6891791aabf271437798bca4626614e0f3942ac86920d673523f4dc73792c845fbc160f891c647f5329e2f9524baabcfe9703b20f295a98d5f1da53400d178f9861497923fd984fa92020c59b5a2e8fb17d0833c6b4907c8fc90dad9d7929105432f4f62049e8335b6eadbf33d4bb008d2fe672711fcb2ff0c82f882493b0c44dadc212c23d763555b19ac7fd462d56372d710e28be32dded1018dad3df8a6feeb447b71418819501b9ab837162a8663ab9ce993654cb427dee90b6fca769c35308eee682d8d33beba8321dff25915a4bb1d358abfd1f6ffd0c553354f226d9e587d876ad559cd96e04424b91cd9e087ac160b2d428553b47dc1f3f58aa762250ddeb5a20be46b1190fd3db95a40052b94'},
    [pscustomobject]@{id=6;bits=2048;valid=$true;modulus='a2b451a07d0aa5f96e455671513550514a8a5b462ebef717094fa1fee82224e637f9746d3f7cafd31878d80325b6ef5a1700f65903b469429e89d6eac8845097b5ab393189db92512ed8a7711a1253facd20f79c15e8247f3d3e42e46e48c98e254a2fe9765313a03eff8f17e1a029397a1fa26a8dce26f490ed81299615d9814c22da610428e09c7d9658594266f5c021d0fceca08d945a12be82de4d1ece6b4c03145b5d3495d4ed5411eb878daf05fd7afc3e09ada0f1126422f590975a1969816f48698bcbba1b4d9cae79d460d8f9f85e7975005d9bc22c4e5ac0f7c1a45d12569a62807d3b9a02e5a530e773066f453d1f5b4c2e9cf7820283f742b9d5';exponent='010001';digest='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';signature='840f5dac53106dd1f9c57219224cf51289290c42f20466875ba8e830ac5690e541536fcc8ab03b731f82bf66d83f194e7e180b3963ec7a2f3f7904a7ce49aed47da4d4b79421eaf937d301b3e696169297b797c32c076a12be4de0b58e003c5123051a84a10c62f8dac2f42a8640008eb3c7cccd6760ff5b51b689763922582845f048fb8150e5a7a6ca2eccc7bdc85349ad5b26c52137a79fa3fe5c29ab5cd7615013219c1941b6708e9c3c23feff5febaf0c8ebca5750b54e3e6e99a3e876b396f27860b7f3ec4e9191703c6332d944f6f69751167680c79c4f6b57f1cc8755d24b6ec158ccdbacdb23107a33cb6b332516c13274d1f9dccc21dced869e486'},
    [pscustomobject]@{id=7;bits=2048;valid=$false;modulus='a2b451a07d0aa5f96e455671513550514a8a5b462ebef717094fa1fee82224e637f9746d3f7cafd31878d80325b6ef5a1700f65903b469429e89d6eac8845097b5ab393189db92512ed8a7711a1253facd20f79c15e8247f3d3e42e46e48c98e254a2fe9765313a03eff8f17e1a029397a1fa26a8dce26f490ed81299615d9814c22da610428e09c7d9658594266f5c021d0fceca08d945a12be82de4d1ece6b4c03145b5d3495d4ed5411eb878daf05fd7afc3e09ada0f1126422f590975a1969816f48698bcbba1b4d9cae79d460d8f9f85e7975005d9bc22c4e5ac0f7c1a45d12569a62807d3b9a02e5a530e773066f453d1f5b4c2e9cf7820283f742b9d5';exponent='010001';digest='bb5a52f42f9c9261ed4361f59422a1e30036e7c32b270c8807a419feca605023';signature='8a0e82d4f334aca72a718b6f8f643f69c6048d619d5eba71263a5d2d3ac7a7af133b780c7595ca2c982c006e861948f543cd0210c758691f9626842c25de2843ea314ca8eff285d47e0cffa54180af416004017034962a80a5959c3d3f1bfc154a4824462a93c014f6dfe920824f414a6e30e0e5944d480b99949ec7bf64c4a7461575933b17d7d6b0178b5192392ace3ed8469e8ac1dacae51ad5d3ad73dcb213e056d04596e64d8c0703def3110c7cecc93ba8ac8059f0f3d66b89d8712c62b41d407e4b4a104f4569558b0290c213cad6d0653898b9df8f4a453ab07d13bfb7598d505abbd0c4987e4f1ac66e1a523e113e370ab7cf990f0cc63f50f4f0a4'}
  )
}
function RunPublicKat([int]$bits,$before){
  NeedBcl ($bits -in @(2048,3072,4096));$v=GetPublicKatVectors;NeedBcl ($v.Length -eq 7)
  $expected=2;if($bits -eq 2048){$expected=3};$work=[long[]]::new(2);$count=0;$valid=0;$invalid=0
  for($i=0;$i -lt $v.Length;$i++){
    $row=$v[$i];NeedBcl ($row.id -eq $i+1 -and $row.exponent -ceq '010001')
    if($row.bits -ne $bits){continue}
    LiveFixed;$work[0]=0L;$width=$bits -shr 3
    $mod=HexKat $row.modulus $width $work;$sig=HexKat $row.signature $width $work;$digest=HexKat $row.digest 32 $work
    NeedBcl ($mod -is [byte[]] -and $sig -is [byte[]] -and $digest -is [byte[]] -and $mod.Length -eq $width -and $sig.Length -eq $width -and $digest.Length -eq 32)
    $em=PublicMathKat $mod $sig $work;NeedBcl ($em -is [byte[]] -and $em.Length -eq $width);$actual=EmsaKat $em $digest $work
    NeedBcl ($actual -is [bool] -and $actual -eq $row.valid)
    if($row.valid){
      $valid++;$wrong=[byte[]]::new(32);ChargeKat $work 32L
      for($j=0;$j -lt 32;$j++){$wrong[$j]=$digest[$j]};$wrong[0]=$wrong[0] -bxor 1
      NeedBcl (-not (EmsaKat $em $wrong $work))
      $zeroSig=[byte[]]::new($width);$caught=$false
      try{$null=PublicMathKat $mod $zeroSig $work}catch{NeedBcl ($_.Exception.Message -ceq 'rsa-kat-representative-range-refused');$caught=$true};NeedBcl $caught
      $caught=$false;try{$null=PublicMathKat $mod $mod $work}catch{NeedBcl ($_.Exception.Message -ceq 'rsa-kat-representative-range-refused');$caught=$true};NeedBcl $caught
    }else{$invalid++}
    $count++;NeedBcl ($work[0] -gt 0L -and $work[0] -le 8000000L -and $work[1] -le 24000000L)
    SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies());LiveFixed
  }
  NeedBcl ($count -eq $expected -and $valid -eq $expected-1 -and $invalid -eq 1)
  return [pscustomobject]@{count=$count;valid=$valid;invalid=$invalid;work=$work[1]}
}
$phase='context'
try{
  $base='C:\Program Files\PowerShell\7';$selected=[Environment]::ProcessPath;$wrapperPath=$PSCommandPath
  AssertBclObservationContext $wrapperPath $selected
  NeedBcl ($env:HUB_RSA_KAT_WIDTH -cin @('2048','3072','4096'));$bits=[int]$env:HUB_RSA_KAT_WIDTH
  $phase='assembly-snapshot';$before=[AppDomain]::CurrentDomain.GetAssemblies();NeedBcl ($before.Length -gt 0 -and $before.Length -le 512);$fixed=GetFixedBclRoles
  $known=[object[]]::new(10);NeedBcl ($fixed.Length -eq 10)
  for($i=0;$i -lt 10;$i++){$f=FixedAssemblyMetadata $before $fixed[$i] $base;NeedBcl ($f.category -ceq 'ok');$known[$i]=$f.value}
  $provider=FixedAssemblyMetadata $before 'System.Collections.Specialized' $base;NeedBcl ($provider.category -ceq 'ok')
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies())
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*90)
  $phase='public-math';$result=RunPublicKat $bits $before
  $phase='assembly-readback';$after=[AppDomain]::CurrentDomain.GetAssemblies();SameAssemblySet $before $after
  for($i=0;$i -lt 10;$i++){$f=FixedAssemblyMetadata $after $fixed[$i] $base;NeedBcl ($f.category -ceq 'ok' -and [object]::ReferenceEquals($f.value,$known[$i]))}
  $again=FixedAssemblyMetadata $after 'System.Collections.Specialized' $base;NeedBcl ($again.category -ceq 'ok' -and [object]::ReferenceEquals($again.value,$provider.value))
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies());LiveFixed;AssertBclObservationContext $wrapperPath $selected
  SameAssemblySet $before ([AppDomain]::CurrentDomain.GetAssemblies());LiveFixed
  $phase='receipt';[Console]::WriteLine('HUB_GETTER_RSA_PUBLIC_MATH_KAT_COMPLETE width='+$bits+' vectors='+$result.count+' valid='+$result.valid+' invalid='+$result.invalid+' work='+$result.work+' assemblySetStable=true SHAComputed=false actualNamedRead=false physicalId=false providerAdmitted=false signatureTrust=false keyImport=false typeLookup=false import=false native=false compile=false network=false node=false npm=false upload=false codeAdmission=false release=false');exit 0
}catch{
  if($phase -cnotmatch '\A(?:context|assembly-snapshot|public-math|assembly-readback|receipt)\z'){$phase='context'}
  [Console]::WriteLine('HUB_GETTER_RSA_PUBLIC_MATH_KAT_REFUSED phase='+$phase+' qualification=false actualNamedRead=false providerAdmitted=false signatureTrust=false keyImport=false typeLookup=false import=false native=false compile=false network=false node=false npm=false upload=false codeAdmission=false release=false');exit 1
}
