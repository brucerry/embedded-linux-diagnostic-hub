# Exact private outer controller for one dormant hosted packaged-worker timing diagnostic.
# No argument or environment activation. Same-job reviewed materializer may replace one literal.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
function SelectedTimingWrapper { return $null }
$selected=SelectedTimingWrapper
if($null -eq $selected){[Console]::WriteLine('HUB_REGISTRY_TIMING_WRAPPER_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'wrapper-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
function Reader($s,[int]$cap){[pscustomobject]@{stream=$s;buf=[byte[]]::new($cap+1);at=0;task=$null;done=$false}}
function Pump($r){
  if($r.done){return}
  if($null -ne $r.task -and $r.task.IsCompleted){
    $n=$r.task.GetAwaiter().GetResult();$r.task=$null
    if($n -eq 0){$r.done=$true;return}
    $r.at+=$n;Need ($r.at -lt $r.buf.Length)
  }
  if($null -eq $r.task){$r.task=$r.stream.ReadAsync($r.buf,$r.at,$r.buf.Length-$r.at)}
}
function Classify([string]$line){
  if($line -ceq 'HUB_PACKAGED_REGISTRY_TIMING_OK absent=true worker=retired-zero phases=unobserved installation=false'){
    return [pscustomobject]@{code=0;line=$line;kind='complete'}
  }
  if($line -cmatch '\AHUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome=(refused|timeout|nonzero) phase=(pre-marker|entry|open-pending|absent|present|present-closed|result-pending|result-written|unknown) worker=retired-nonzero installation=false\z'){
    $outcome=$Matches[1];$last=$Matches[2]
    Need (($outcome -ceq 'refused' -and $last -ceq 'unknown') -or ($outcome -cin @('timeout','nonzero') -and $last -cne 'unknown'))
    return [pscustomobject]@{code=1;line=('HUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome='+$outcome+' phase='+$last+' worker=retired-nonzero installation=false');kind='complete'}
  }
  if($line -cmatch '\AHUB_PACKAGED_REGISTRY_TIMING_HOST_REFUSED phase=(admission|account|package-custody|worker-start|worker-profile|fixture-channel|metadata-render|grant|worker-close|postimage|cleanup)\z'){
    return [pscustomobject]@{code=1;line=('HUB_PACKAGED_REGISTRY_TIMING_HOST_REFUSED phase='+$Matches[1]);kind='host-refused'}
  }
  throw 'wrapper-refused'
}
$phase='admission';$hostStarted=$false;$sourceHeld=$false
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-original-packaged-registry-timing-20261226' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -ceq $selected.commit -and
    $env:GITHUB_WORKFLOW_SHA -ceq $selected.commit -and $selected.commit -cmatch '\A[a-f0-9]{40}\z' -and $selected.nonce -cmatch '\A[a-f0-9]{64}\z' -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-original-packaged-registry-timing.yml@'+$env:GITHUB_REF) -and
    (Get-Location).Path -ceq $env:GITHUB_WORKSPACE)
  $root=Join-Path $env:RUNNER_TEMP ('HubRegistryTimingTools-'+$selected.nonce.Substring(0,32))
  $file=Join-Path $root 'run.ps1'
  Need ($selected.toolRoot -ceq $root -and $selected.hostPath -ceq $file -and $selected.hostBytes -gt 0 -and $selected.hostBytes -le 65536 -and $selected.hostSHA256 -cmatch '\A[a-f0-9]{64}\z')
  $i=Get-Item -LiteralPath $file -Force;Need (-not $i.PSIsContainer -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.Length -eq $selected.hostBytes -and $i.FullName -ceq $file)
  $q=$root;while($q){$d=Get-Item -LiteralPath $q -Force;Need ($d.PSIsContainer -and -not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint));$q=[IO.Path]::GetDirectoryName($q)}
  $phase='source';$source=[IO.File]::Open($file,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$sourceHeld=$true
  $handleSource=$source.SafeFileHandle;Need (-not $handleSource.IsClosed -and -not $handleSource.IsInvalid -and $source.Length -eq $selected.hostBytes)
  Need ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($source)).ToLowerInvariant() -ceq $selected.hostSHA256 -and $source.Position -eq $selected.hostBytes)
  $source.Position=0
  $pwsh=(Get-Process -Id $PID).Path;$p=Get-Item -LiteralPath $pwsh -Force
  Need (-not $p.PSIsContainer -and -not ($p.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $p.Name -ieq 'pwsh.exe' -and
    $pwsh.StartsWith(($env:ProgramFiles+'\PowerShell\'),[StringComparison]::OrdinalIgnoreCase))
  $sys=[Environment]::SystemDirectory;$win=[IO.Path]::GetDirectoryName($sys);Need ($sys -cmatch '\A[A-Z]:\\Windows\\System32\z')
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$pwsh;$psi.WorkingDirectory=$env:GITHUB_WORKSPACE;$psi.UseShellExecute=$false
  $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  foreach($arg in @('-NoLogo','-NoProfile','-NonInteractive','-File',$file)){$psi.ArgumentList.Add($arg)}
  $psi.Environment.Clear()
  foreach($key in @('GITHUB_REPOSITORY','GITHUB_REPOSITORY_ID','GITHUB_REF','GITHUB_ACTOR','GITHUB_EVENT_NAME','GITHUB_RUN_ATTEMPT','GITHUB_SHA',
      'GITHUB_EVENT_PATH','GITHUB_WORKSPACE','GITHUB_WORKFLOW_SHA','GITHUB_WORKFLOW_REF','RUNNER_ENVIRONMENT','RUNNER_OS','RUNNER_ARCH','RUNNER_TEMP',
      'ProgramFiles','ProgramData','COMPUTERNAME','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','SystemDrive','HOMEDRIVE','HOMEPATH','USERNAME','USERDOMAIN')){
    $v=[Environment]::GetEnvironmentVariable($key,'Process');Need (-not [string]::IsNullOrEmpty($v));$psi.Environment[$key]=$v
  }
  $psi.Environment['SystemRoot']=$win;$psi.Environment['WINDIR']=$win
  $psi.Environment['PATH']=([IO.Path]::GetDirectoryName($pwsh)+';'+$sys+';'+$win)
  $psi.Environment['ComSpec']=$sys+'\cmd.exe'
  $psi.Environment['PSModulePath']=([IO.Path]::GetDirectoryName($pwsh)+'\Modules;'+$sys+'\WindowsPowerShell\v1.0\Modules')
  $phase='host-start';$hostStarted=$true;$proc=[Diagnostics.Process]::Start($psi);Need ($null -ne $proc)
  $hold=$proc.SafeHandle;Need (-not $hold.IsClosed -and -not $hold.IsInvalid);$id=$proc.Id;$ptr=$hold.DangerousGetHandle();$proc.StandardInput.Close()
  $out=Reader $proc.StandardOutput.BaseStream 256;$err=Reader $proc.StandardError.BaseStream 256
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*780);$phase='host-close';$row=$null
  while([Diagnostics.Stopwatch]::GetTimestamp() -lt $until){
    Pump $out;Pump $err
    Need ($err.at -eq 0)
    $text=[Text.Encoding]::ASCII.GetString($out.buf,0,$out.at)
    if($text.Contains("`r`n")){
      Need ($text.EndsWith("`r`n") -and $text.IndexOf("`r`n") -eq $text.Length-2)
      for($i=0;$i -lt $out.at;$i++){Need ($out.buf[$i] -le 127)}
      $row=Classify ($text.Substring(0,$text.Length-2))
      if($row.kind -ceq 'host-refused' -and -not $proc.HasExited){
        [Console]::WriteLine($row.line);Park # host may be retaining uncertain custody
      }
    }
    if($out.done -and $err.done -and $proc.HasExited){break}
    Start-Sleep -Milliseconds 20
  }
  Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until -and $out.done -and $err.done -and $proc.HasExited -and $err.at -eq 0 -and $null -ne $row)
  $proc.WaitForExit();Need ($proc.Id -eq $id -and $proc.Handle -eq $ptr -and $hold.DangerousGetHandle() -eq $ptr -and $proc.ExitCode -eq $row.code)
  $proc.StandardOutput.Close();$proc.StandardError.Close();$proc.Dispose();Need ($hold.IsClosed);$hostStarted=$false
  Need ($source.Length -eq $selected.hostBytes);$source.Position=0
  Need ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($source)).ToLowerInvariant() -ceq $selected.hostSHA256 -and
    $source.Position -eq $selected.hostBytes -and (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $selected.hostSHA256)
  $source.Dispose();Need ($handleSource.IsClosed);$sourceHeld=$false
  [Console]::WriteLine($row.line);exit $row.code
}catch{
  [Console]::WriteLine('HUB_PACKAGED_REGISTRY_TIMING_WRAPPER_REFUSED phase='+$phase)
  if($hostStarted -or $sourceHeld){Park}
  exit 1
}
