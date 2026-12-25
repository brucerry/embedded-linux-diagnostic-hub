# Dormant isolated hosted standard account, one stock read diagnostic.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerStockRegistryReadApproved=$false
if(-not $ownerStockRegistryReadApproved){[Console]::WriteLine('HUB_STOCK_REGISTRY_HOST_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'host-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
function Hash([byte[]]$b){[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)).ToLowerInvariant()}
function ReadSource([string]$p,[int]$size,[string]$sha){
  $item=Get-Item -LiteralPath $p -Force
  Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.Length -eq $size)
  $f=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  try{
    Need ($f.Length -eq $size);$b=[byte[]]::new($size);$at=0
    while($at -lt $b.Length){$n=$f.Read($b,$at,$b.Length-$at);Need ($n -gt 0);$at+=$n}
    Need ($f.ReadByte() -eq -1 -and (Hash $b) -ceq $sha);return ,$b
  }finally{$f.Dispose()}
}
function Pump($r){
  if($r.done){return}
  if($null -ne $r.task -and $r.task.IsCompleted){
    $n=$r.task.GetAwaiter().GetResult();$r.task=$null
    if($n -eq 0){$r.done=$true;return}
    $r.at+=$n;Need ($r.at -lt $r.buf.Length)
  }
  if($null -eq $r.task){$r.task=$r.stream.ReadAsync($r.buf,$r.at,$r.buf.Length-$r.at)}
}
function Reader($s){[pscustomobject]@{stream=$s;buf=[byte[]]::new(257);at=0;task=$null;done=$false}}
function Live{Need ([KtmFixtureClock]::Now() -lt $deadline)}
$phase='admission';$admitted=$false;$accountAttempt=$false
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
        $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-stock-registry-read-latency-20261226' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and
        $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and
        $env:RUNNER_ARCH -ceq 'X64' -and [Environment]::UserInteractive -and $PSVersionTable.PSVersion.Major -ge 7 -and
        $env:GITHUB_SHA -cmatch '^[a-f0-9]{40}$' -and (Get-Location).Path -ceq $env:GITHUB_WORKSPACE -and $PSScriptRoot -ceq (Join-Path $env:GITHUB_WORKSPACE 'tests\native\windows-stock-registry-read'))
  $e=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  Need ($e.created -is [bool] -and $e.created -and $e.deleted -is [bool] -and -not $e.deleted -and
        $e.before -ceq ('0'*40) -and $e.after -ceq $env:GITHUB_SHA -and $e.ref -ceq $env:GITHUB_REF -and
        $e.repository.id -eq 1405501450 -and $e.repository.full_name -ceq $env:GITHUB_REPOSITORY -and $e.repository.private -is [bool] -and -not $e.repository.private -and
        $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and
        $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-stock-registry-read-latency.yml@'+$env:GITHUB_REF))
  $driver=ReadSource (Join-Path $PSScriptRoot 'driver.ps1') 7094 '135addff21e4f885905c800b4e123dd1f5120162ae71445a54d652744a9a3951'
  $token=ReadSource (Join-Path $env:GITHUB_WORKSPACE 'tests\hosted-windows-standard-downloader\TargetToken.cs') 7546 'f4ce6423cb09e8b78882e6d5b00860e59b05a7e1ab8bff00b19ae25379c2cde9'
  $ktm=ReadSource (Join-Path $PSScriptRoot 'KtmCustody.cs') 14884 '7376d00281f89c6e717060d78ff4b57bcf122f967f621e46419131f57636d012'
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($token))
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($ktm))
  $deadline=[KtmFixtureClock]::Now()+[uint64]720000
  $pwsh=(Get-Process -Id $PID).Path;$item=Get-Item -LiteralPath $pwsh -Force
  Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
        $item.Name -ieq 'pwsh.exe' -and $pwsh.StartsWith(($env:ProgramFiles+'\PowerShell\'),[StringComparison]::OrdinalIgnoreCase))
  $phase='account';$name='hubr'+[Guid]::NewGuid().ToString('N').Substring(0,12)
  $password=[Security.SecureString]::new();$random=[Security.Cryptography.RandomNumberGenerator]::GetBytes(24)
  foreach($ch in ('Aa5!'+[Convert]::ToBase64String($random)).ToCharArray()){$password.AppendChar($ch)}
  [Array]::Clear($random,0,$random.Length);$password.MakeReadOnly()
  Live;$accountAttempt=$true
  $account=New-LocalUser -Name $name -Password $password -Description 'Hub stock registry read CI' -AccountExpires ((Get-Date).AddMinutes(15))
  Live;Need ($null -ne $account -and $account.Name -ceq $name -and $account.SID)
  $sid=$account.SID.Value;Need ($sid -cmatch '^S-1-5-21-[0-9]+-[0-9]+-[0-9]+-[0-9]+$')
  $profile=[KtmFixtureProfile]::Expected($name)
  Need ([IO.Path]::IsPathFullyQualified($profile) -and [IO.Path]::GetFullPath($profile) -ceq $profile -and $profile -notmatch '[\x00-\x1f''"]')
  Need (-not (Test-Path -LiteralPath $profile));Live
  Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  $candidate=[Guid]::NewGuid().ToString('D')
  Need ($candidate -cmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$')
  $cmd="& {"+[Text.UTF8Encoding]::new($false,$true).GetString($driver)+"} -ExpectedSid '$sid' -ExpectedProfile '$profile' -Candidate '$candidate'"
  $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
  Need ($encoded.Length -lt 30000)
  $phase='controller'
  $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=$pwsh;$start.UseShellExecute=$false
  $start.WorkingDirectory=[Environment]::SystemDirectory;$start.UserName=$name;$start.Domain=$env:COMPUTERNAME
  $start.Password=$password;$start.LoadUserProfile=$true
  $start.RedirectStandardInput=$true;$start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
  $start.Arguments='-NoLogo -NoProfile -NonInteractive -EncodedCommand '+$encoded
  $start.Environment.Clear();$sys=[Environment]::SystemDirectory;$win=[IO.Path]::GetDirectoryName($sys)
  Need ($sys -match '^[A-Z]:\\Windows\\System32$')
  $start.Environment['SystemRoot']=$win;$start.Environment['WINDIR']=$win;$start.Environment['PATH']=([IO.Path]::GetDirectoryName($pwsh)+';'+$sys+';'+$win)
  $start.Environment['ComSpec']=$sys+'\cmd.exe';$start.Environment['USERPROFILE']=$profile
  $start.Environment['APPDATA']=$profile+'\AppData\Roaming';$start.Environment['LOCALAPPDATA']=$profile+'\AppData\Local'
  $start.Environment['TEMP']=$profile+'\AppData\Local\Temp';$start.Environment['TMP']=$start.Environment['TEMP']
  $start.Environment['USERNAME']=$name;$start.Environment['USERDOMAIN']=$env:COMPUTERNAME
  Live;$child=[Diagnostics.Process]::Start($start);Need ($null -ne $child)
  $handle=$child.SafeHandle;Need (-not $handle.IsClosed -and -not $handle.IsInvalid)
  $pidHeld=$child.Id;$ptr=$handle.DangerousGetHandle()
  $out=Reader $child.StandardOutput.BaseStream;$err=Reader $child.StandardError.BaseStream
  $actual=[HubHostedTargetToken]::Observe($child)
  Need ($actual.pid -eq $pidHeld -and $actual.createdFileTime -cmatch '^[1-9][0-9]{0,19}$' -and $actual.image -ieq $pwsh -and
        $actual.token.userSid -ceq $sid -and -not $actual.token.isElevated -and -not $actual.token.hasAdministratorsSid -and
        $actual.token.elevationType -eq 1 -and $actual.token.integrityRid -eq 8192 -and
        $child.SessionId -eq [Diagnostics.Process]::GetCurrentProcess().SessionId -and -not $child.HasExited)
  Live
  $loaded=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live
  Need ($loaded.Count -eq 1 -and $loaded[0].SID -ceq $sid -and $loaded[0].Special -is [bool] -and -not $loaded[0].Special -and
        $loaded[0].Loaded -is [bool] -and $loaded[0].Loaded -and $loaded[0].LocalPath -ceq $profile)
  $profileItem=Get-Item -LiteralPath $profile -Force;Live
  Need ($profileItem.PSIsContainer -and -not ($profileItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $profileItem.FullName -ceq $profile)
  Need (-not $child.HasExited -and $child.Id -eq $pidHeld -and $child.Handle -eq $ptr -and $handle.DangerousGetHandle() -eq $ptr)
  Live;$admitted=$true
  $stdin=$child.StandardInput.BaseStream;$stdin.Write($token,0,$token.Length);$stdin.Flush();$child.StandardInput.Close();$password.Dispose()
  $phase='read'
  while([KtmFixtureClock]::Now() -lt $deadline){
    Pump $out;Pump $err
    $line=[Text.Encoding]::ASCII.GetString($out.buf,0,$out.at)
    if($line -cmatch '^HUB_STOCK_REGISTRY_DRIVER REFUSED phase=(admission|read) last=(NONE|P0_SCRIPT_ENTER|P1_OPEN_PENDING|P2_OPEN_ABSENT|P2_OPEN_PRESENT|P3_ENUM_SKIPPED|P5_KEY_CLOSED|P6_RESULT_PENDING|P7_RESULT_WRITTEN|P8_SCRIPT_END)\r\n$'){
      [Console]::WriteLine('HUB_STOCK_REGISTRY_HOST_READ_REFUSED phase='+$Matches[1]+' last='+$Matches[2]);Park
    }
    if($out.done -and $err.done -and $child.HasExited){break}
    Start-Sleep -Milliseconds 20
  }
  Live;Need ($out.done -and $err.done -and $child.HasExited -and $err.at -eq 0)
  Need ([Text.Encoding]::ASCII.GetString($out.buf,0,$out.at) -ceq "HUB_STOCK_REGISTRY_DRIVER OK absent=true enum=skipped retired=zero`r`n")
  $child.WaitForExit()
  Need ($child.ExitCode -eq 0 -and $child.Id -eq $pidHeld -and $child.Handle -eq $ptr -and $handle.DangerousGetHandle() -eq $ptr)
  Live;$child.StandardOutput.Close();$child.StandardError.Close();$child.Dispose();Need ($handle.IsClosed);Live
  $phase='cleanup';$current=Get-LocalUser -SID $account.SID;Live
  Need ($current.Name -ceq $name -and $current.SID.Value -ceq $sid -and $current.Enabled -is [bool] -and $current.Enabled)
  Live;Disable-LocalUser -SID $account.SID;Live
  $disabled=Get-LocalUser -SID $account.SID;Live
  Need ($disabled.Name -ceq $name -and $disabled.SID.Value -ceq $sid -and $disabled.Enabled -is [bool] -and -not $disabled.Enabled)
  $rows=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live
  Need ($rows.Count -eq 1 -and $rows[0].SID -ceq $sid -and $rows[0].Special -is [bool] -and -not $rows[0].Special -and
        $rows[0].Loaded -is [bool] -and -not $rows[0].Loaded -and $rows[0].LocalPath -ceq $profile)
  Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  $pi=Get-Item -LiteralPath $profile -Force;Live
  Need ($pi.PSIsContainer -and -not ($pi.Attributes -band [IO.FileAttributes]::ReparsePoint))
  Live;Need ([KtmFixtureProfile]::RemoveExactBefore($sid,$profile,$name,$deadline));Live
  $absent=-not(Test-Path -LiteralPath $profile);Live;Need $absent
  $rows=@(Get-CimInstance -ClassName Win32_UserProfile -Filter "SID='$sid'");Live;Need ($rows.Count -eq 0)
  Need ([KtmFixtureProfile]::HiveAbsentBefore($sid,$deadline));Live
  Remove-LocalUser -SID $account.SID;Live
  $rows=@(Get-CimInstance -ClassName Win32_UserAccount -Filter "SID='$sid' AND LocalAccount=True");Live;Need ($rows.Count -eq 0)
  [Console]::WriteLine('HUB_STOCK_REGISTRY_HOST_COMPLETE absent=true enum=skipped retired=zero installation=false')
  exit 0
}catch{
  [Console]::WriteLine('HUB_STOCK_REGISTRY_HOST_REFUSED phase='+$phase)
  if($accountAttempt){Park}
  exit 1
}
