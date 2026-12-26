# Dormant same-process authenticated build-input orchestration. Functions only.
# .NET HTTP/GPG/ZIP libraries are exact independently reviewed sibling sources.
# No top-level account, package, vendor runtime, download or process effect.
function PrivateBuildDir([string]$p){
  NeedNodeProof (-not (Test-Path -LiteralPath $p));$null=New-Item -ItemType Directory -Path $p
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  NeedNodeProof ($owner -ne $system)
  $acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetOwner($owner);$acl.SetAccessRuleProtection($true,$false)
  foreach($principal in @($owner,$system)){
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  }
  Set-Acl -LiteralPath $p -AclObject $acl
  $actual=Get-Acl -LiteralPath $p;$rules=@($actual.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  NeedNodeProof ($actual.AreAccessRulesProtected -and $actual.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value -and $rules.Count -eq 2)
  foreach($principal in @($owner,$system)){
    $row=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal.Value})
    NeedNodeProof ($row.Count -eq 1 -and -not $row[0].IsInherited -and $row[0].AccessControlType -eq 'Allow' -and
      $row[0].FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl -and
      $row[0].InheritanceFlags -eq ([Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit) -and $row[0].PropagationFlags -eq 'None')
  }
  $null=PlainNodePath $p $true
}
function BuildInputLive($a){NeedNodeProof ([Diagnostics.Stopwatch]::GetTimestamp() -lt $a.until)}
# Metadata refusal classification only after the original exact child is retired.
function ResolveElectronCacheFailure([byte[]]$buf,[int]$bytes){
  if($bytes -lt 1 -or $bytes -gt 4096 -or $bytes -gt $buf.Length){return 'child-exit-unknown'}
  try{$marker=[Text.UTF8Encoding]::new($false,$true).GetString($buf,0,$bytes)}catch{return 'child-exit-unknown'}
  if(-not ($marker -cmatch '\AHUB_ELECTRON_CACHE_RESOLVE_REFUSED phase=([a-z0-9-]+)\z')){return 'child-exit-unknown'}
  $kind=$Matches[1]
  if(@('entry','runtime','local-appdata','local-realpath','environment','cwd','module-realpaths','lock-manifest-read','lock-version','builder-lock-version','builder-lock-resolved','builder-lock-integrity','builder-lock-dependency','builder-package-read','builder-package-identity','builder-package-dependency','builder-source-read','builder-source-import-count','builder-source-import-bindings','builder-source-import-uses','builder-resolver','nested-entry-resolve','vendor-map-read','vendor-map-digest','stock-options','stock-options-match','cache-module-load','artifact-utils-load','getter-load','artifact-filename','artifact-url','cache-url-format','stock-cache-path','lock-electron-version','lock-electron-integrity','installed-electron-version','lock-getter-version','lock-getter-integrity','installed-getter-version','lock-env-paths-version','lock-env-paths-integrity','installed-env-paths-version','resolve-result','unknown') -cnotcontains $kind){return 'child-exit-unknown'}
  return ('child-refused-'+$kind)
}
function RunAdmittedBuildNode($a,[string[]]$argsList,[bool]$metadata){
  $resolveDiagnostic=$a.owner.phase -ceq 'electron-cache-resolve'
  if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-admission'}
  NeedNodeProof ($a.owner.admitted -and -not $a.owner.released -and -not $a.owner.childPending)
  BuildInputLive $a
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$a.nodePath;$psi.WorkingDirectory=$env:GITHUB_WORKSPACE;$psi.UseShellExecute=$false
  $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  foreach($arg in $argsList){$psi.ArgumentList.Add($arg)}
  $psi.Environment.Clear()
  foreach($key in @('COMPUTERNAME','USERDOMAIN','USERNAME','ProgramFiles','ProgramData','SystemDrive','USERPROFILE')){
    $v=[Environment]::GetEnvironmentVariable($key,'Process');NeedNodeProof (-not [string]::IsNullOrEmpty($v));$psi.Environment[$key]=$v
  }
  $psi.Environment['SystemRoot']=$a.win;$psi.Environment['WINDIR']=$a.win
  $psi.Environment['PATH']=([IO.Path]::GetDirectoryName($a.nodePath)+';'+$a.sys+';'+$a.win+';'+(Join-Path $env:ProgramFiles 'Git\cmd'))
  $psi.Environment['ComSpec']=$a.sys+'\cmd.exe'
  $psi.Environment['LOCALAPPDATA']=$a.local;$psi.Environment['APPDATA']=$a.roam;$psi.Environment['TEMP']=$a.temp;$psi.Environment['TMP']=$a.temp
  # Explicit own npm config paths; same for lock install and later stock builder.
  $psi.Environment['npm_config_userconfig']=$a.usercfg;$psi.Environment['npm_config_globalconfig']=$a.globalcfg
  $psi.Environment['npm_config_cache']=$a.npmCache;$psi.Environment['npm_config_registry']='https://registry.npmjs.org/'
  $psi.Environment['npm_config_fetch_retries']='0';$psi.Environment['npm_config_audit']='false';$psi.Environment['npm_config_fund']='false'
  if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-spawn'}
  $a.owner.childPending=$true;$p=[Diagnostics.Process]::Start($psi);NeedNodeProof ($null -ne $p);$a.owner.process=$p
  if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-bind'}
  $h=$p.SafeHandle;NeedNodeProof (-not $h.IsClosed -and -not $h.IsInvalid);$id=$p.Id;$ptr=$h.DangerousGetHandle();$p.StandardInput.Close()
  if($metadata){
    if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-stdout-init'}
    $out=NodeProofReader $p.StandardOutput.BaseStream 4096
    if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-stderr-init'}
    $err=NodeProofReader $p.StandardError.BaseStream 256
    if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-deadline'}
    while([Diagnostics.Stopwatch]::GetTimestamp() -lt $a.until){
      if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-stdout-pump'}
      try{PumpNodeProof $out}catch{
        if($resolveDiagnostic -and $out.at -ge $out.buf.Length){$a.owner.phase='electron-cache-resolve-child-stdout-cap'}
        throw
      }
      if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-stderr-pump'}
      try{PumpNodeProof $err}catch{
        if($resolveDiagnostic -and $err.at -ge $err.buf.Length){$a.owner.phase='electron-cache-resolve-child-stderr-cap'}
        throw
      }
      if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-poll'}
      if($out.done -and $err.done -and $p.HasExited){break}
      if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-sleep'}
      Start-Sleep -Milliseconds 20
      if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-deadline'}
    }
    if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-wait'}
    BuildInputLive $a;NeedNodeProof ($out.done -and $err.done -and $p.HasExited)
    if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-stderr'}
    NeedNodeProof ($err.at -eq 0)
  }else{
    $out=$p.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null);$err=$p.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
    while([Diagnostics.Stopwatch]::GetTimestamp() -lt $a.until){if($out.IsCompleted -and $err.IsCompleted -and $p.HasExited){break};Start-Sleep -Milliseconds 50}
    BuildInputLive $a;NeedNodeProof ($out.IsCompleted -and $err.IsCompleted -and $p.HasExited)
    $out.GetAwaiter().GetResult();$err.GetAwaiter().GetResult()
  }
  if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-retire-bind'}
  $p.WaitForExit();$code=$p.ExitCode;NeedNodeProof ($p.Id -eq $id -and $p.Handle -eq $ptr -and $h.DangerousGetHandle() -eq $ptr)
  if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-retire-close'}
  $p.StandardOutput.Close();$p.StandardError.Close();$p.Dispose();NeedNodeProof ($h.IsClosed);$a.owner.childPending=$false
  if($resolveDiagnostic){
    $a.owner.phase='electron-cache-resolve-child-exit'
    if($code -ne 0 -and $metadata){$a.owner.phase='electron-cache-resolve-'+(ResolveElectronCacheFailure $out.buf $out.at)}
  }
  NeedNodeProof ($code -eq 0)
  if($metadata){
    if($resolveDiagnostic){$a.owner.phase='electron-cache-resolve-child-utf8'}
    return [Text.UTF8Encoding]::new($false,$true).GetString($out.buf,0,$out.at)
  }
}
function NewRegistryTimingBuildAdmission([string]$root){
  # Returned before acquisition; caller must retain it on all uncertain paths.
  [pscustomobject]@{owner=(NewNodeProvenanceOwner);root=$root;until=0L;nodePath=$null;npm=$null;local=$null;roam=$null;temp=$null;
    usercfg=$null;globalcfg=$null;npmCache=$null;sys=$null;win=$null;cachePath=$null;archive=$null;admitted=$false;builderStarted=$false;builderClosed=$false}
}
function AdmitRegistryTimingBuildInputs($a){
  NeedNodeProof (-not $a.admitted -and -not $a.builderStarted -and $a.owner.held.Count -eq 0 -and -not $a.owner.childPending)
  $a.until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*1080)
  $a.sys=[Environment]::SystemDirectory;$a.win=[IO.Path]::GetDirectoryName($a.sys)
  NeedNodeProof ($a.sys -match '\A[A-Z]:\\Windows\\System32\z')
  $a.owner.phase='proof-root';PrivateBuildDir $a.root
  $nodeProof=Join-Path $a.root 'node-proof';PrivateBuildDir $nodeProof
  # Existing exact toolcache may be compared without invoking setup-node, which
  # itself executes node/npm/yarn --version. If absent, extract signed ZIP safely
  # into this private job root. No fallback after any actual comparison failure.
  $expected=Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64'
  if(Test-Path -LiteralPath $expected){$mode='existing';$toolRoot=$expected}else{$mode='private';$toolRoot=Join-Path $nodeProof 'node-verified-24.22.0-x64'}
  $a.owner.phase='node-verifier';$verifier=Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'
  $v=PlainNodePath $verifier $false;$verifierSHA=(Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash.ToLowerInvariant()
  # GitHub hosted Git installation is admitted runner baseline, not independently
  # signed verifier binary provenance. Exact actual path/bytes are retained.
  AdmitNodeBuildTool $a.owner $nodeProof $toolRoot $mode $verifier $verifierSHA $v.Length
  $a.owner.phase='node-environment';BuildInputLive $a;$a.nodePath=Join-Path $toolRoot 'node.exe';$a.npm=Join-Path $toolRoot 'node_modules\npm\bin\npm-cli.js'
  $a.local=Join-Path $a.root 'local-appdata';$a.roam=Join-Path $a.root 'roaming-appdata';$a.temp=Join-Path $a.root 'temp';$a.npmCache=Join-Path $a.root 'npm-cache'
  foreach($dir in @($a.local,$a.roam,$a.temp,$a.npmCache)){PrivateBuildDir $dir}
  $a.usercfg=Join-Path $a.root 'user.npmrc';$a.globalcfg=Join-Path $a.root 'global.npmrc'
  foreach($p in @($a.usercfg,$a.globalcfg)){$f=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$f.Dispose()}
  $a.owner.phase='node-version';RunAdmittedBuildNode $a @('-e','if(process.version!=="v24.22.0"||process.platform!=="win32"||process.arch!=="x64")process.exitCode=1') $false
  NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE 'node_modules')))
  $a.owner.phase='npm-lock';RunAdmittedBuildNode $a @($a.npm,'ci','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=0','--registry=https://registry.npmjs.org/',('--userconfig='+$a.usercfg),('--globalconfig='+$a.globalcfg),('--cache='+$a.npmCache)) $false
  NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE 'node_modules\electron\dist')))
  $a.owner.phase='cache-types'
  $cfg=Join-Path $a.root 'cache-tsconfig.json'
  $cfgBytes=[Text.UTF8Encoding]::new($false).GetBytes(([ordered]@{
    extends=(Join-Path $env:GITHUB_WORKSPACE 'tsconfig.json');include=@()
    compilerOptions=@{typeRoots=@((Join-Path $env:GITHUB_WORKSPACE 'node_modules\@types'));types=@('node');noEmit=$true}
    files=@((Join-Path $env:GITHUB_WORKSPACE 'tests\native\windows-registry-timing\electron-cache-preflight.ts'),
      (Join-Path $env:GITHUB_WORKSPACE 'tests\native\windows-registry-timing\electron-cache-entry.mts'))
  }|ConvertTo-Json -Depth 5 -Compress))
  $config=[IO.File]::Open($cfg,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$config.Write($cfgBytes,0,$cfgBytes.Length)}finally{$config.Dispose()}
  RunAdmittedBuildNode $a @((Join-Path $env:GITHUB_WORKSPACE 'node_modules\typescript\bin\tsc'),'-p',$cfg,'--noEmit') $false
  $entry='tests/native/windows-registry-timing/electron-cache-entry.mts'
  $a.owner.phase='electron-cache-resolve';$resolved=RunAdmittedBuildNode $a @('--import','tsx',$entry,'resolve') $true
  $a.owner.phase='electron-cache-resolve-json'
  $r=$resolved|ConvertFrom-Json -AsHashtable
  $a.owner.phase='electron-cache-resolve-json-count'
  NeedNodeProof ($r.Count -eq 3)
  $a.owner.phase='electron-cache-resolve-json-path-type'
  NeedNodeProof ($r.cachePath -is [string])
  $a.owner.phase='electron-cache-resolve-json-sha'
  NeedNodeProof ($r.sha256 -ceq '9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db')
  $a.owner.phase='electron-cache-resolve-json-bytes'
  NeedNodeProof ($r.bytes -eq 157998329)
  $a.cachePath=$r.cachePath
  $a.archive=AdmitRegistryTimingElectronZip $a.owner $a.local $a.cachePath
  $a.owner.phase='electron-cache-verify';$verified=RunAdmittedBuildNode $a @('--import','tsx',$entry,'verify',$a.cachePath) $true
  $v=$verified|ConvertFrom-Json -AsHashtable
  NeedNodeProof ($v.Count -eq 6 -and $v.cachePath -ceq $a.cachePath -and $v.sha256 -ceq $a.archive.sha256 -and $v.bytes -eq $a.archive.bytes -and
    $v.nestedGetter -ceq '3.1.0' -and $v.cacheValidated -is [bool] -and $v.cacheValidated -and $v.productRuntime -is [bool] -and -not $v.productRuntime)
  $a.owner.phase='input-recheck';RecheckNodeBuildTool $a.owner;BuildInputLive $a;$a.admitted=$true
}
function BuildStockRegistryTimingPayload($a,[string]$activatedProviderSHA){
  # This is a dormant callable boundary, not invoked by the provenance-only
  # preflight. A later exact approved workflow must admit activated source first.
  NeedNodeProof ($a.admitted -and -not $a.builderStarted -and -not $a.owner.released -and $activatedProviderSHA -cmatch '\A[a-f0-9]{64}\z' -and $activatedProviderSHA -cne '500c2bff268bb0256749f3bec9ee08ed34d9161b102eee250dc60fb146b0261c')
  $provider=Join-Path $env:GITHUB_WORKSPACE 'electron\registry-timing-private.ts'
  NeedNodeProof ((Get-FileHash -LiteralPath $provider -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $activatedProviderSHA)
  foreach($p in @('release','dist','dist-electron')){NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE $p)))}
  RecheckNodeBuildTool $a.owner;BuildInputLive $a
  $a.builderStarted=$true
  RunAdmittedBuildNode $a @($a.npm,'run','build') $false
  RunAdmittedBuildNode $a @('scripts/package-windows-portable.mjs','--dir') $false
  NeedNodeProof ((Get-FileHash -LiteralPath $provider -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $activatedProviderSHA)
  $verified=RunAdmittedBuildNode $a @('--import','tsx','tests/native/windows-registry-timing/electron-cache-entry.mts','verify',$a.cachePath) $true
  $v=$verified|ConvertFrom-Json -AsHashtable
  NeedNodeProof ($v.Count -eq 6 -and $v.cachePath -ceq $a.cachePath -and $v.sha256 -ceq $a.archive.sha256 -and $v.bytes -eq $a.archive.bytes -and $v.nestedGetter -ceq '3.1.0' -and $v.cacheValidated -is [bool] -and $v.cacheValidated -and $v.productRuntime -is [bool] -and -not $v.productRuntime)
  RecheckNodeBuildTool $a.owner;BuildInputLive $a;$a.builderClosed=$true
  # Actual package stage adapter validates source Main/preload/asar and complete
  # descriptor only after this genuine same-job stock build. No app or installer.
}
