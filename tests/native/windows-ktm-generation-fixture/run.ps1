param([string]$FixtureExe,[string]$WitnessExe,[string]$FixtureHash,[string]$WitnessHash)
$ErrorActionPreference='Stop';$PSNativeCommandUseErrorActionPreference=$false
$phase='admission';$account=$null;$cleanupStarted=$false;$cleanupFinished=$false;$child=$null;$startAttempt=$false;$closed=$false;$pin=$null;$pinAttempt=$false;$releaseAttempt=$false
function Park{while($true){Start-Sleep -Seconds 10}}
function Hash([string]$p){return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
function HeldSource([string]$path,[string]$expectedSha,[string]$expectedBlob){
  $item=Get-Item -LiteralPath $path -Force
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 65536){throw 'Held source'}
  $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    if($stream.Length -ne $item.Length){throw 'Held size'}
    $mem=[IO.MemoryStream]::new()
    try{$stream.CopyTo($mem);$data=$mem.ToArray()}finally{$mem.Dispose()}
    if($data.Length -ne $item.Length -or $stream.Length -ne $item.Length){throw 'Held read'}
    $sha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($data)).ToLowerInvariant()
    if($expectedSha -and $sha -cne $expectedSha){throw 'Held hash'}
    if($expectedBlob){
      $prefix=[Text.Encoding]::ASCII.GetBytes("blob "+$data.Length+[char]0)
      $blob=[Convert]::ToHexString([Security.Cryptography.SHA1]::HashData([byte[]]($prefix+$data))).ToLowerInvariant()
      if($blob -cne $expectedBlob){throw 'Held blob'}
    }
    return [pscustomobject]@{Text=[Text.UTF8Encoding]::new($false,$true).GetString($data);Hash=$sha;Size=$data.Length;Data=$data}
  }finally{$stream.Dispose()}
}
function Same([string]$a,[string]$b){return [string]::Equals($a,$b,[StringComparison]::OrdinalIgnoreCase)}
function Status([string]$v){[Console]::WriteLine('HUB_KTM_GENERATION_FIXTURE phase='+$v)}
try{
  if($env:GITHUB_REPOSITORY -cne 'brucerry/embedded-linux-diagnostic-hub' -or $env:GITHUB_REF -cne 'refs/heads/ci/v060-windows-ktm-generation-fixture-arity-20261223' -or
     $env:GITHUB_EVENT_NAME -cne 'push' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
     $env:RUNNER_OS -cne 'Windows' -or $env:RUNNER_ARCH -cne 'X64' -or -not [Environment]::UserInteractive){throw 'Hosted'}
  $event=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  if($env:GITHUB_REPOSITORY_ID -cne '1405501450' -or $event.repository.id -ne 1405501450 -or $event.repository.private -isnot [bool] -or $event.repository.private -or
     $event.created -isnot [bool] -or -not $event.created -or $event.deleted -isnot [bool] -or $event.deleted -or $event.before -cne ('0'*40) -or
     $event.repository.full_name -cne $env:GITHUB_REPOSITORY -or $event.ref -cne $env:GITHUB_REF -or $event.after -cne $env:GITHUB_SHA -or
     $env:GITHUB_WORKFLOW_SHA -cne $env:GITHUB_SHA -or $env:GITHUB_WORKFLOW_REF -cne ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-ktm-generation-fixture.yml@'+$env:GITHUB_REF)){throw 'Event'}
  $source=(Get-Location).Path
  $tree=(& git rev-parse 'HEAD^{tree}').Trim()
  if($LASTEXITCODE -ne 0 -or $tree -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_RUN_ID -cnotmatch '^[1-9][0-9]{0,20}$'){throw 'Source'}
  $phase='inputs';Status $phase
  $folder=Join-Path $source 'tests/native/windows-ktm-generation-fixture'
  $fixedBuild=Join-Path $env:RUNNER_TEMP ('HubKtmBuild-'+$env:GITHUB_RUN_ID)
  if(-not (Same $FixtureExe (Join-Path $fixedBuild 'ktm-fixture.exe')) -or -not (Same $WitnessExe (Join-Path $fixedBuild 'ktm-witness.exe')) -or
     $FixtureHash -cnotmatch '^[a-f0-9]{64}$' -or $WitnessHash -cnotmatch '^[a-f0-9]{64}$' -or (Hash $FixtureExe) -cne $FixtureHash -or (Hash $WitnessExe) -cne $WitnessHash){throw 'Build'}
  $custody=Join-Path $folder 'KtmCustody.cs';$driverSource=Join-Path $folder 'driver.ps1'
  $tokenSource=Join-Path $source 'tests/hosted-windows-standard-downloader/TargetToken.cs'
  $custodyHeld=HeldSource $custody '' '9e3e3233feb618517943c24e59d0b05ace5770c0'
  $tokenHeld=HeldSource $tokenSource '' 'd6c0664988e18ac96849bcdf5cac09a94a452c8b'
  $driverHeld=HeldSource $driverSource '' '4aaa6e81a2f49a5b202e626be1720ce58db18a25'
  Add-Type -TypeDefinition $custodyHeld.Text;Add-Type -TypeDefinition $tokenHeld.Text;[KtmFixturePipe]::SelfTest()
  $pwsh=(Get-Process -Id $PID).Path;$pitem=Get-Item -LiteralPath $pwsh -Force
  if($PSVersionTable.PSVersion.Major -lt 7 -or $pitem.PSIsContainer -or ($pitem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
     -not (Same $pitem.Name 'pwsh.exe') -or -not $pwsh.StartsWith(($env:ProgramFiles+'\PowerShell\'),[StringComparison]::OrdinalIgnoreCase)){throw 'PowerShell'}
  $phase='account';Status $phase
  $name='hubr'+[Guid]::NewGuid().ToString('N').Substring(0,12)
  $password=[Security.SecureString]::new();$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
  foreach($ch in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()){$password.AppendChar($ch)}
  [Array]::Clear($random,0,$random.Length);$password.MakeReadOnly()
  $account=New-LocalUser -Name $name -Password $password -Description 'Disposable Hub synthetic KTM CI fixture' -AccountExpires ((Get-Date).AddMinutes(15))
  if($null -eq $account -or $account.Name -cne $name -or -not $account.SID){throw 'Account'}
  $sid=$account.SID.Value;if($sid -cnotmatch '^S-1-5-21-[0-9-]+$'){throw 'SID'}
  $expectedProfile=[KtmFixtureProfile]::Expected($name)
  if(Test-Path -LiteralPath $expectedProfile){throw 'Profile collision'}
  if(-not [KtmFixtureProfile]::HiveAbsent($sid)){throw 'Hive collision'}
  $phase='stage';Status $phase
  $stage=Join-Path $env:ProgramData ('HubKtmFixtureCI-'+[Guid]::NewGuid().ToString('N'))
  if(Test-Path -LiteralPath $stage){throw 'Stage'}
  $directory=New-Item -ItemType Directory -Path $stage
  if($directory.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Stage'}
  $acl=Get-Acl -LiteralPath $stage;$acl.SetAccessRuleProtection($true,$false)
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
  foreach($principal in @($owner,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),$account.SID)){
    $rights=if($principal -eq $account.SID){'ReadAndExecute'}else{'FullControl'}
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,$rights,'ContainerInherit,ObjectInherit','None','Allow'))
  }
  Set-Acl -LiteralPath $stage -AclObject $acl
  $files=[ordered]@{}
  $inputs=@(
    [pscustomobject]@{Source=$FixtureExe;Name='ktm-fixture.exe';Hash=$FixtureHash;Data=$null},
    [pscustomobject]@{Source=$WitnessExe;Name='ktm-witness.exe';Hash=$WitnessHash;Data=$null},
    [pscustomobject]@{Source=$driverSource;Name='driver.ps1';Hash=$driverHeld.Hash;Data=$driverHeld.Data},
    [pscustomobject]@{Source=$custody;Name='KtmCustody.cs';Hash=$custodyHeld.Hash;Data=$custodyHeld.Data},
    [pscustomobject]@{Source=$tokenSource;Name='TargetToken.cs';Hash=$tokenHeld.Hash;Data=$tokenHeld.Data}
  )
  foreach($inputFile in $inputs){
    $item=Get-Item -LiteralPath $inputFile.Source -Force
    if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1 -or $item.Length -gt 1048576 -or (Hash $item.FullName) -cne $inputFile.Hash){throw 'Input'}
    $dest=Join-Path $stage $inputFile.Name;if(Test-Path -LiteralPath $dest){throw 'Destination'}
    if($null -ne $inputFile.Data){
      $captured=[byte[]]$inputFile.Data
      if($captured.Length -ne $item.Length){throw 'Captured size'}
      $fd=[IO.File]::Open($dest,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
      try{$fd.Write($captured,0,$captured.Length);$fd.Flush($true)}finally{$fd.Dispose()}
    }else{
      Copy-Item -LiteralPath $item.FullName -Destination $dest
    }
    if((Hash $dest) -cne $inputFile.Hash){throw 'Copy'}
    $files[$inputFile.Name]=[ordered]@{size=$item.Length;hash=$inputFile.Hash}
  }
  $sentinel=Join-Path $stage 'sentinel.txt';$data=[Text.Encoding]::ASCII.GetBytes('HUB-KTM-GENERATION-FIXTURE-V1')
  $fd=[IO.File]::Open($sentinel,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$fd.Write($data,0,$data.Length);$fd.Flush($true)}finally{$fd.Dispose()}
  $files['sentinel.txt']=[ordered]@{size=$data.Length;hash=(Hash $sentinel)}
  function NewId{return [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(16)).ToLowerInvariant()}
  $ids=@((NewId),(NewId),(NewId),(NewId),(NewId));if(@($ids|Select-Object -Unique).Count -ne 5){throw 'IDs'}
  $cfg=[ordered]@{run=$env:GITHUB_RUN_ID;commit=$env:GITHUB_SHA;tree=$tree;pwsh=$pwsh;profile=$expectedProfile;nonce=$ids[0];install=$ids[1];seed=$ids[2];a=$ids[3];b=$ids[4];files=$files}
  $config=Join-Path $stage 'config.json';$bytes=[Text.Encoding]::UTF8.GetBytes(($cfg|ConvertTo-Json -Compress -Depth 5))
  if($bytes.Length -gt 8192){throw 'Config'}
  $fd=[IO.File]::Open($config,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$fd.Write($bytes,0,$bytes.Length);$fd.Flush($true)}finally{$fd.Dispose()}
  $digest=Hash $config;$files['config.json']=[ordered]@{size=$bytes.Length;hash=$digest}
  $names=[string[]]@($files.Keys);$sizes=[long[]]@($files.Values|ForEach-Object {$_.size});$hashes=[string[]]@($files.Values|ForEach-Object {$_.hash})
  $pinAttempt=$true;$pin=[KtmFixturePins]::Admit($stage,$names,$sizes,$hashes)
  $phase='driver';Status $phase
  $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=$pwsh;$start.WorkingDirectory=$stage;$start.UseShellExecute=$false
  $start.UserName=$name;$start.Domain=$env:COMPUTERNAME;$start.Password=$password;$start.LoadUserProfile=$true
  $start.RedirectStandardInput=$true;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
  $script:driver=Join-Path $stage 'driver.ps1'
  if($driver -match '[\x00-\x1f''"]' -or $config -match '[\x00-\x1f''"]'){throw 'Path'}
  $bootstrap="& '$driver' -ConfigPath '$config' -ConfigHash '$digest' -ExpectedSid '$sid'"
  $start.Arguments='-NoProfile -NonInteractive -EncodedCommand '+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($bootstrap))
  $startAttempt=$true;$child=[Diagnostics.Process]::Start($start)
  if($null -eq $child){throw 'Driver'}
  $out=[KtmFixturePipe]::new($child.StandardOutput.BaseStream);$err=[KtmFixturePipe]::new($child.StandardError.BaseStream)
  $actual=[HubHostedTargetToken]::Observe($child)
  if(-not (Same $actual.image $pwsh) -or $actual.token.userSid -cne $sid -or $actual.token.isElevated -or $actual.token.hasAdministratorsSid -or
     $actual.token.elevationType -ne 1 -or $actual.token.integrityRid -ne 8192 -or $child.HasExited){throw 'Driver token'}
  $pin.AdmitProfile($expectedProfile);$pin.Recheck();$child.StandardInput.WriteLine('GO_HUB_KTM_DRIVER_V1');$child.StandardInput.Close()
  $phase='driver-closure';Status $phase;$clock=[Diagnostics.Stopwatch]::StartNew()
  while($clock.Elapsed.TotalSeconds -lt 110 -and (-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete)){Start-Sleep -Milliseconds 50}
  if(-not $child.HasExited -or -not $out.IsComplete -or -not $err.IsComplete -or $clock.Elapsed.TotalSeconds -ge 110){throw 'Closure'}
  $child.WaitForExit();$o=$out.Result();$e=$err.Result();$code=$child.ExitCode
  if($e -cne 'empty' -or -not (($code -eq 0 -and [KtmFixturePipe]::IsDriver($o)) -or ($code -eq 1 -and $o -ceq 'driver-refused'))){throw 'Unknown custody'}
  $pin.Recheck();$child.Dispose();$closed=$true
  $phase='account-close';Status $phase
  $current=Get-LocalUser -SID $account.SID
  if($current.Name -cne $name -or $current.SID.Value -cne $sid -or $current.Enabled -isnot [bool] -or -not $current.Enabled){throw 'Account identity'}
  $cleanupStarted=$true
  Disable-LocalUser -SID $account.SID
  $disabled=Get-LocalUser -SID $account.SID
  if($disabled.Name -cne $name -or $disabled.SID.Value -cne $sid -or $disabled.Enabled -isnot [bool] -or $disabled.Enabled){throw 'Account disable'}
  $profiles=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'")
  if($profiles.Count -ne 1 -or $profiles[0].SID -cne $sid -or $profiles[0].Special -isnot [bool] -or $profiles[0].Loaded -isnot [bool] -or $profiles[0].Special -or $profiles[0].Loaded -or
     -not (Same $profiles[0].LocalPath $expectedProfile) -or -not [KtmFixtureProfile]::HiveAbsent($sid)){throw 'Profile custody'}
  $profileItem=Get-Item -LiteralPath $expectedProfile -Force
  if(-not $profileItem.PSIsContainer -or ($profileItem.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Profile identity'}
  $pin.Recheck();$releaseAttempt=$true;$pin.Release();$pin=$null;$pinAttempt=$false;$releaseAttempt=$false
  if(-not [KtmFixtureProfile]::RemoveExact($sid,$expectedProfile,$name)){throw 'Profile removal'}
  if((Test-Path -LiteralPath $expectedProfile) -or @(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'").Count -ne 0 -or -not [KtmFixtureProfile]::HiveAbsent($sid)){throw 'Profile closure'}
  Remove-LocalUser -SID $account.SID
  if(@(Get-CimInstance -ClassName Win32_UserAccount -Filter "SID='$sid' AND LocalAccount=True").Count -ne 0){throw 'Account closure'}
  $cleanupFinished=$true
  if($code -ne 0){[IO.File]::AppendAllText($env:GITHUB_OUTPUT,"result=known-driver-refusal"+[Environment]::NewLine);[Console]::WriteLine('HUB_KTM_GENERATION_FIXTURE_REFUSED phase=known-driver-refusal');exit 1}
  $result=$o.Substring(7)
  [IO.File]::AppendAllText($env:GITHUB_OUTPUT,("result="+$result+[Environment]::NewLine))
  [Console]::WriteLine('HUB_KTM_GENERATION_FIXTURE_RESULT status='+$result+' actualSyntheticCommit=true production=false')
  exit 0
}catch{
  [Console]::WriteLine('HUB_KTM_GENERATION_FIXTURE_REFUSED phase='+$phase)
  if(($startAttempt -and -not $closed) -or ($pinAttempt -and $null -eq $pin) -or $releaseAttempt -or ($cleanupStarted -and -not $cleanupFinished)){Park}
  if($null -ne $pin){$releaseAttempt=$true;try{$pin.Release()}catch{Park}}
  if(-not $startAttempt -and $null -ne $account -and $account.SID -and $account.Name -ceq $name){
    try{
      $owned=Get-LocalUser -SID $account.SID
      $path=[KtmFixtureProfile]::Expected($name)
      if($owned.Name -ceq $name -and $owned.SID.Value -ceq $account.SID.Value -and $owned.Enabled -is [bool] -and $owned.Enabled -and
         -not (Test-Path -LiteralPath $path) -and [KtmFixtureProfile]::HiveAbsent($account.SID.Value)){
        $cleanupStarted=$true;Disable-LocalUser -SID $account.SID
        $disabled=Get-LocalUser -SID $account.SID
        if($disabled.Name -cne $name -or $disabled.SID.Value -cne $account.SID.Value -or $disabled.Enabled -isnot [bool] -or $disabled.Enabled -or
           (Test-Path -LiteralPath $path) -or -not [KtmFixtureProfile]::HiveAbsent($account.SID.Value)){throw 'Prelaunch custody'}
        Remove-LocalUser -SID $account.SID
        if(@(Get-CimInstance -ClassName Win32_UserAccount -Filter "SID='$($account.SID.Value)' AND LocalAccount=True").Count -ne 0){throw 'Account closure'}
        $cleanupFinished=$true
      }
    }catch{[Console]::WriteLine('HUB_KTM_GENERATION_FIXTURE_REFUSED phase=prelaunch-account-close');if($cleanupStarted -and -not $cleanupFinished){Park}}
  }
  exit 1
}
