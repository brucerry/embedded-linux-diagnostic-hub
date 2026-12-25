# Dormant read-only stock PowerShell registry latency driver (ordinary controller).
param([Parameter(Mandatory)][string]$ExpectedSid,[Parameter(Mandatory)][string]$ExpectedProfile,[Parameter(Mandatory)][string]$Candidate)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
function Need([bool]$ok){if(-not $ok){throw 'driver-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
function Emit([string]$kind){[Console]::WriteLine('HUB_STOCK_REGISTRY_DRIVER '+$kind);[Console]::Out.Flush()}
function Pump($reader){
  if($reader.done){return}
  if($null -ne $reader.task -and $reader.task.IsCompleted){
    $n=$reader.task.GetAwaiter().GetResult();$reader.task=$null
    if($n -eq 0){$reader.done=$true;return}
    $reader.at+=$n;Need ($reader.at -lt $reader.buf.Length)
  }
  if($null -eq $reader.task){
    $reader.task=$reader.stream.ReadAsync($reader.buf,$reader.at,$reader.buf.Length-$reader.at)
  }
}
function Reader($stream){[pscustomobject]@{stream=$stream;buf=[byte[]]::new(1025);at=0;task=$null;done=$false}}
function Marker($reader){
  $s=[Text.Encoding]::ASCII.GetString($reader.buf,0,$reader.at)
  $allowed=@('P0_SCRIPT_ENTER','P1_OPEN_PENDING','P2_OPEN_ABSENT','P3_ENUM_SKIPPED','P6_RESULT_PENDING','P7_RESULT_WRITTEN','P8_SCRIPT_END')
  $present=@('P0_SCRIPT_ENTER','P1_OPEN_PENDING','P2_OPEN_PRESENT','P5_KEY_CLOSED')
  $lines=$s.Split([string[]]@("`r`n"),[StringSplitOptions]::None)
  $count=$lines.Count-1;Need ($count -le $allowed.Count)
  $shape=$allowed
  if($count -ge 3 -and $lines[2] -ceq 'P2_OPEN_PRESENT'){$shape=$present}
  Need ($count -le $shape.Count)
  for($i=0;$i -lt $count;$i++){Need ($lines[$i] -ceq $shape[$i])}
  $tail=$lines[$count];$tailAllowed=($tail.Length -eq 0 -or ($count -lt $shape.Count -and ($shape[$count]+"`r").StartsWith($tail,[StringComparison]::Ordinal)))
  if($count -eq 2){$tailAllowed=$tailAllowed -or ("P2_OPEN_PRESENT`r").StartsWith($tail,[StringComparison]::Ordinal)}
  Need $tailAllowed
  return $(if($count){$shape[$count-1]}else{'NONE'})
}
$phase='admission';$last='NONE'
try{
  Need ($PSVersionTable.PSVersion.Major -ge 7 -and [Environment]::Is64BitProcess -and
        $ExpectedSid -cmatch '^S-1-5-21-[0-9]+-[0-9]+-[0-9]+-[0-9]+$' -and
        $Candidate -cmatch '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' -and
        [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ceq $ExpectedSid)
  $tokenBytes=[byte[]]::new(7546);$inputStream=[Console]::OpenStandardInput();$at=0
  while($at -lt $tokenBytes.Length){$n=$inputStream.Read($tokenBytes,$at,$tokenBytes.Length-$at);Need ($n -gt 0);$at+=$n}
  Need ($inputStream.ReadByte() -eq -1)
  Need ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($tokenBytes)).ToLowerInvariant() -ceq 'f4ce6423cb09e8b78882e6d5b00860e59b05a7e1ab8bff00b19ae25379c2cde9')
  Add-Type -TypeDefinition ([Text.UTF8Encoding]::new($false,$true).GetString($tokenBytes))
  $self=[Diagnostics.Process]::GetCurrentProcess();$state=[HubHostedTargetToken]::Observe($self)
  Need ($state.pid -eq $self.Id -and $state.token.userSid -ceq $ExpectedSid -and -not $state.token.isElevated -and
        -not $state.token.hasAdministratorsSid -and $state.token.elevationType -eq 1 -and $state.token.integrityRid -eq 8192)
  $nativeProfile=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
  Need ($nativeProfile -ceq $ExpectedProfile -and [IO.Path]::IsPathFullyQualified($nativeProfile) -and [IO.Path]::GetFullPath($nativeProfile) -ceq $nativeProfile)
  $profileItem=Get-Item -LiteralPath $nativeProfile -Force
  Need ($profileItem.PSIsContainer -and -not ($profileItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $profileItem.FullName -ceq $nativeProfile)
  $sys=[Environment]::SystemDirectory;Need ($sys -match '^[A-Z]:\\Windows\\System32$')
  $exe=$sys+'\WindowsPowerShell\v1.0\powershell.exe';$item=Get-Item -LiteralPath $exe -Force
  Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.FullName -ieq $exe)
  $script=@'
$ErrorActionPreference='Stop'
function Mark([string]$s){[Console]::Error.WriteLine($s);[Console]::Error.Flush()}
Mark 'P0_SCRIPT_ENTER'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$OutputEncoding=[Console]::OutputEncoding
Mark 'P1_OPEN_PENDING'
$owned=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Uninstall\DiagnosticHub-CANDIDATE')
if($owned){
  Mark 'P2_OPEN_PRESENT'
  $owned.Close()
  Mark 'P5_KEY_CLOSED'
  exit 1
}
Mark 'P2_OPEN_ABSENT'
Mark 'P3_ENUM_SKIPPED'
Mark 'P6_RESULT_PENDING'
Write-Output null
Mark 'P7_RESULT_WRITTEN'
Mark 'P8_SCRIPT_END'
exit 0
'@
  $script=$script.Replace('CANDIDATE',$Candidate)
  $start=[Diagnostics.ProcessStartInfo]::new();$start.FileName=$exe;$start.UseShellExecute=$false;$start.CreateNoWindow=$true
  $start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true;$start.RedirectStandardInput=$true
  foreach($a in @('-NoProfile','-NonInteractive','-Command',$script)){$start.ArgumentList.Add($a)}
  $phase='read';$deadline=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*15)
  $proc=[Diagnostics.Process]::Start($start);Need ($null -ne $proc)
  $held=$proc.SafeHandle;Need (-not $held.IsInvalid -and -not $held.IsClosed)
  $pidHeld=$proc.Id;$handleHeld=$held.DangerousGetHandle()
  $out=Reader $proc.StandardOutput.BaseStream;$err=Reader $proc.StandardError.BaseStream
  $native=[HubHostedTargetToken]::Observe($proc)
  Need ($native.pid -eq $pidHeld -and $native.createdFileTime -cmatch '^[1-9][0-9]{0,19}$' -and $native.image -ieq $exe -and
        $native.token.userSid -ceq $ExpectedSid -and -not $native.token.isElevated -and -not $native.token.hasAdministratorsSid -and
        $native.token.elevationType -eq 1 -and $native.token.integrityRid -eq 8192 -and $proc.SessionId -eq $self.SessionId)
  $proc.StandardInput.Close()
  while([Diagnostics.Stopwatch]::GetTimestamp() -lt $deadline){
    Pump $out;Pump $err;$last=Marker $err
    if($out.done -and $err.done -and $proc.HasExited){break}
    Start-Sleep -Milliseconds 10
  }
  Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $deadline -and $out.done -and $err.done -and $proc.HasExited)
  Need ($proc.Id -eq $pidHeld -and $held.DangerousGetHandle() -eq $handleHeld -and $proc.Handle -eq $handleHeld)
  $proc.WaitForExit()
  $last=Marker $err
  $stdout=[Text.UTF8Encoding]::new($false,$true).GetString($out.buf,0,$out.at)
  Need ($last -ceq 'P8_SCRIPT_END' -and $proc.ExitCode -eq 0 -and $stdout -ceq "null`r`n" -and
        [Text.Encoding]::ASCII.GetString($err.buf,0,$err.at).EndsWith("`r`n",[StringComparison]::Ordinal))
  Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $deadline)
  $proc.StandardOutput.Close();$proc.StandardError.Close();$proc.Dispose();Need ($held.IsClosed)
  Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $deadline)
  Emit 'OK absent=true enum=skipped retired=zero'
  exit 0
}catch{
  Emit ('REFUSED phase='+$phase+' last='+$last)
  Park
}
