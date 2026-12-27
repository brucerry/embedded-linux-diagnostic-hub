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
function RunAdmittedBuildNode($a,[string[]]$argsList,[bool]$metadata,[string]$privateProject=''){
  NeedNodeProof ($a.owner.admitted -and -not $a.owner.released -and -not $a.owner.childPending)
  BuildInputLive $a
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$a.nodePath;$psi.WorkingDirectory=$env:GITHUB_WORKSPACE;$psi.UseShellExecute=$false
  if($privateProject -cne ''){
    NeedNodeProof ($null -ne $a.owner.npmData -and $privateProject -ceq $a.owner.npmData.project -and $privateProject -ceq (Join-Path $a.root 'npm-project') -and -not $metadata)
    $psi.WorkingDirectory=$privateProject
  }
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
  $a.owner.childPending=$true;$p=[Diagnostics.Process]::Start($psi);NeedNodeProof ($null -ne $p);$a.owner.process=$p
  $h=$p.SafeHandle;NeedNodeProof (-not $h.IsClosed -and -not $h.IsInvalid);$id=$p.Id;$ptr=$h.DangerousGetHandle();$p.StandardInput.Close()
  if($metadata){
    $out=NodeProofReader $p.StandardOutput.BaseStream 4096;$err=NodeProofReader $p.StandardError.BaseStream 256
    while([Diagnostics.Stopwatch]::GetTimestamp() -lt $a.until){PumpNodeProof $out;PumpNodeProof $err;if($out.done -and $err.done -and $p.HasExited){break};Start-Sleep -Milliseconds 20}
    BuildInputLive $a;NeedNodeProof ($out.done -and $err.done -and $p.HasExited -and $err.at -eq 0)
  }elseif($privateProject -cne ''){
    # Bounded private discarded output, no package stdout exposed.
    $out=NodeProofReader $p.StandardOutput.BaseStream 1048576;$err=NodeProofReader $p.StandardError.BaseStream 1048576
    while([Diagnostics.Stopwatch]::GetTimestamp() -lt $a.until){PumpNodeProof $out;PumpNodeProof $err;if($out.done -and $err.done -and $p.HasExited){break};Start-Sleep -Milliseconds 20}
    BuildInputLive $a;NeedNodeProof ($out.done -and $err.done -and $p.HasExited)
  }else{
    $out=$p.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null);$err=$p.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
    while([Diagnostics.Stopwatch]::GetTimestamp() -lt $a.until){if($out.IsCompleted -and $err.IsCompleted -and $p.HasExited){break};Start-Sleep -Milliseconds 50}
    BuildInputLive $a;NeedNodeProof ($out.IsCompleted -and $err.IsCompleted -and $p.HasExited)
    $out.GetAwaiter().GetResult();$err.GetAwaiter().GetResult()
  }
  $p.WaitForExit();$code=$p.ExitCode;NeedNodeProof ($p.Id -eq $id -and $p.Handle -eq $ptr -and $h.DangerousGetHandle() -eq $ptr)
  $p.StandardOutput.Close();$p.StandardError.Close();$p.Dispose();NeedNodeProof ($h.IsClosed);$a.owner.childPending=$false;NeedNodeProof ($code -eq 0)
  if($metadata){return [Text.UTF8Encoding]::new($false,$true).GetString($out.buf,0,$out.at)}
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
  # Sole private archive-derived data observation, no existing toolcache use.
  # Refuse an existing cache instead of falling back or modifying it.
  $a.owner.phase='node-existing-toolcache-absent'
  $expected=Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64'
  NeedNodeProof (-not (Test-Path -LiteralPath $expected))
  $mode='private';$toolRoot=Join-Path $nodeProof 'node-verified-24.22.0-x64'
  $a.owner.phase='node-verifier';$verifier=Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'
  $v=PlainNodePath $verifier $false;$verifierSHA=(Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash.ToLowerInvariant()
  # GitHub hosted Git installation is admitted runner baseline, not independently
  # signed verifier binary provenance. Exact actual path/bytes are retained.
  AdmitNodeBuildTool $a.owner $nodeProof $toolRoot $mode $verifier $verifierSHA $v.Length
  $a.owner.phase='node-data-only-verified'
  return # hard stop before any runtime environment, Node/npm, or Electron path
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
  $r=$resolved|ConvertFrom-Json -AsHashtable
  NeedNodeProof ($r.Count -eq 3 -and $r.cachePath -is [string] -and $r.sha256 -ceq '9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db' -and $r.bytes -eq 157998329)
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

# Dependency-only private npm proof; no compiler, package code or shim runs.
function ReadNpmPinnedJson([string]$path,[long]$cap){
  $before=PlainNodePath $path $false;NeedNodeProof ($before.Length -gt 0 -and $before.Length -le $cap)
  $raw=[IO.File]::ReadAllBytes($path);$after=PlainNodePath $path $false
  NeedNodeProof ($raw.Length -eq $before.Length -and $after.Length -eq $before.Length -and $after.CreationTimeUtc -eq $before.CreationTimeUtc -and $after.LastWriteTimeUtc -eq $before.LastWriteTimeUtc)
  return [pscustomobject]@{value=([Text.UTF8Encoding]::new($false,$true).GetString($raw)|ConvertFrom-Json -AsHashtable);size=$raw.Length;sha=(HashNodeBytes $raw)}
}
function NpmLockPlatform($r){
  foreach($key in @('os','cpu','libc')){
    if($r.Contains($key)){
      NeedNodeProof ($r[$key] -is [array] -and $r[$key].Count -eq 1 -and $r[$key][0] -is [string] -and $r[$key][0] -cmatch '\A[a-z0-9]+\z')
    }
  }
  return ((-not $r.Contains('os') -or $r.os[0] -ceq 'win32') -and (-not $r.Contains('cpu') -or $r.cpu[0] -ceq 'x64') -and -not $r.Contains('libc'))
}
function NpmPackagePath([string]$rel){
  NeedNodeProof ($rel -cmatch '\Anode_modules/(?:@[a-z0-9._-]+/)?[a-z0-9._-]+(?:/node_modules/(?:@[a-z0-9._-]+/)?[a-z0-9._-]+)*\z' -and $rel.Length -le 128)
  ValidateNodeZipName $rel
}
function NpmLockSRI($row){
  NeedNodeProof ($row.integrity -is [string] -and $row.integrity -cmatch '\Asha512-[A-Za-z0-9+/]{86}==\z')
  $digest=[Convert]::FromBase64String($row.integrity.Substring(7))
  NeedNodeProof ($digest.Length -eq 64 -and ('sha512-'+[Convert]::ToBase64String($digest)) -ceq $row.integrity)
  return [Convert]::ToHexString($digest).ToLowerInvariant()
}
function NpmPackageContainer([string]$rel){return $rel.Substring(0,$rel.LastIndexOf('node_modules/',[StringComparison]::Ordinal)+12)}
function NpmPackageName([string]$rel){return $rel.Substring((NpmPackageContainer $rel).Length+1)}
function NpmResolveRequired($present,[string]$origin,[string]$name){
  NeedNodeProof ($name -cmatch '\A(?:@[a-z0-9._-]+/)?[a-z0-9._-]+\z')
  $here=$origin
  while($true){
    $candidate=if($here -ceq ''){'node_modules/'+$name}else{$here+'/node_modules/'+$name}
    if($present.ContainsKey($candidate)){return}
    NeedNodeProof ($here -cne '')
    $container=NpmPackageContainer $here
    $here=if($container -ceq 'node_modules'){''}else{$container.Substring(0,$container.Length-13)}
  }
}
function NpmCheckRequiredEdges($origin,$row,$present){
  foreach($section in @('dependencies','devDependencies','peerDependencies')){
    if($row.Contains($section)){
      foreach($name in $row[$section].Keys){
        if($row.Contains('optionalDependencies') -and $row.optionalDependencies.Contains($name)){continue}
        if($section -ceq 'peerDependencies' -and $row.Contains('peerDependenciesMeta') -and $row.peerDependenciesMeta.Contains($name) -and $row.peerDependenciesMeta[$name].optional -eq $true){continue}
        NpmResolveRequired $present $origin $name
      }
    }
  }
}
function NpmHash512($stream,[long]$size){
  NeedNodeProof ($size -gt 0 -and $size -le 134217728)
  $hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA512)
  try{
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $size){$n=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$size-$at));NeedNodeProof ($n -gt 0);$hash.AppendData($buf,0,$n);$at+=$n}
    NeedNodeProof ($stream.ReadByte() -eq -1)
    return [Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
  }finally{$hash.Dispose()}
}
function CheckNpmArchiveRow($row){
  NeedNodeProof ($null -ne $row.stream -and $null -ne $row.handle -and -not $row.handle.IsClosed -and -not $row.handle.IsInvalid -and $row.stream.Length -eq $row.size)
  $i=PlainNodePath $row.path $false;NeedNodeProof ($i.Length -eq $row.size -and $i.CreationTimeUtc -eq $row.created -and $i.LastWriteTimeUtc -eq $row.written)
  $row.stream.Position=0;NeedNodeProof ((NpmHash512 $row.stream $row.size) -ceq $row.sha512);$row.stream.Position=0
  NeedNodeProof ((Get-FileHash -LiteralPath $row.path -Algorithm SHA512).Hash.ToLowerInvariant() -ceq $row.sha512)
  $i=PlainNodePath $row.path $false;NeedNodeProof ($i.Length -eq $row.size -and $i.CreationTimeUtc -eq $row.created -and $i.LastWriteTimeUtc -eq $row.written)
}
function CheckNpmDataOnly($a,[bool]$live){
  $d=$a.owner.npmData
  NeedNodeProof ($null -ne $d -and $d.verified -and -not $d.pending -and $d.present.Count -ge 316 -and $d.present.Count -le 346)
  foreach($facts in $d.dirFacts){CheckNodePrivateFacts $a.owner $facts}
  foreach($f in $d.sourceFacts){
    foreach($path in @($f.source,$f.copy)){
      $i=PlainNodePath $path $false;NeedNodeProof ($i.Length -eq $f.size -and (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $f.sha)
    }
  }
  foreach($f in $d.metadata.Values){
    $i=PlainNodePath $f.path $false;NeedNodeProof ($i.Length -eq $f.size -and (Get-FileHash -LiteralPath $f.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $f.sha)
  }
  NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $d.project 'node_modules\electron\dist')) -and -not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE 'node_modules')))
  foreach($row in $d.archives.Values){if($live){CheckNpmArchiveRow $row}else{NeedNodeProof ($row.handle.IsClosed)}}
}
function ObserveNpmDataOnly($a){
  $owner=$a.owner
  NeedNodeProof ($owner.admitted -and $owner.signatureOnlyVerified -and -not $owner.released -and -not $owner.childPending -and
    $null -eq $owner.npmData -and $owner.electronData.verified -and -not $owner.electronData.pending)
  RecheckNodeBuildTool $owner;CheckRegistryTimingElectronZipData $owner $true;BuildInputLive $a
  $owner.phase='npm-data-root'
  $project=Join-Path $a.root 'npm-project'
  $d=[pscustomobject]@{pending=$true;verified=$false;project=$project;dirFacts=[Collections.Generic.List[object]]::new();sourceFacts=[Collections.Generic.List[object]]::new();
    metadata=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    archives=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    present=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);writer=$null;handle=$null}
  $owner.npmData=$d
  $a.nodePath=Join-Path $owner.toolRoot 'node.exe';$a.npm=Join-Path $owner.toolRoot 'node_modules\npm\bin\npm-cli.js'
  foreach($p in @($a.nodePath,$a.npm)){NeedNodeProof (@($owner.held|Where-Object{$_.path -ceq $p -and -not $_.handle.IsClosed -and -not $_.handle.IsInvalid}).Count -eq 1)}
  $a.local=Join-Path $a.root 'local-appdata';$a.roam=Join-Path $a.root 'roaming-appdata';$a.temp=Join-Path $a.root 'temp';$a.npmCache=Join-Path $a.root 'npm-cache'
  foreach($dir in @($project,$a.local,$a.roam,$a.temp,$a.npmCache)){
    PrivateBuildDir $dir;$d.dirFacts.Add((NodePrivateNamedFacts $dir $owner.materializeSid $true))
  }
  $a.usercfg=Join-Path $a.root 'user.npmrc';$a.globalcfg=Join-Path $a.root 'global.npmrc'
  foreach($p in @($a.usercfg,$a.globalcfg)){
    NeedNodeProof (-not (Test-Path -LiteralPath $p))
    $d.writer=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$d.handle=$d.writer.SafeFileHandle
    NeedNodeProof (-not $d.handle.IsClosed -and -not $d.handle.IsInvalid -and $d.writer.Length -eq 0)
    $d.writer.Dispose();NeedNodeProof ($d.handle.IsClosed);$d.writer=$null;$d.handle=$null
    $null=HoldNodeProofFile $owner $p 0 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' 0
  }
  $owner.phase='npm-data-lock'
  foreach($f in @(@('package.json',7974,'2c47a95efffbdbaa201965a91d18226377cfb887a98c6c6670e2c66012f1662c'),@('package-lock.json',231759,'8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d'))){
    $source=Join-Path $env:GITHUB_WORKSPACE $f[0];$copy=Join-Path $project $f[0]
    $i=PlainNodePath $source $false;NeedNodeProof ($i.Length -eq $f[1] -and -not (Test-Path -LiteralPath $copy))
    $raw=[IO.File]::ReadAllBytes($source);NeedNodeProof ($raw.Length -eq $f[1] -and (HashNodeBytes $raw) -ceq $f[2])
    $d.writer=[IO.File]::Open($copy,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$d.handle=$d.writer.SafeFileHandle
    NeedNodeProof (-not $d.handle.IsClosed -and -not $d.handle.IsInvalid)
    $d.writer.Write($raw,0,$raw.Length);$d.writer.Flush($true);NeedNodeProof ($d.writer.Length -eq $f[1])
    $d.writer.Dispose();NeedNodeProof ($d.handle.IsClosed);$d.writer=$null;$d.handle=$null
    $null=HoldNodeProofFile $owner $copy $f[1] $f[2] $f[1]
    $d.sourceFacts.Add([pscustomobject]@{source=$source;copy=$copy;size=$f[1];sha=$f[2]})
  }
  $lock=(ReadNpmPinnedJson (Join-Path $project 'package-lock.json') 231759).value
  NeedNodeProof ($lock.lockfileVersion -eq 3 -and $lock.packages.Count -eq 416 -and $lock.packages[''].name -ceq 'embedded-linux-diagnostic-hub' -and $lock.packages[''].version -ceq '0.6.0')
  $selected=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $required=0;$optional=0;$excluded=0;$fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach($rel in $lock.packages.Keys){
    if($rel -ceq ''){continue};NpmPackagePath $rel;$row=$lock.packages[$rel]
    NeedNodeProof ($fold.Add($rel) -and $row.version -is [string] -and $row.version.Length -gt 0 -and $row.version.Length -le 128 -and
      -not $row.link -and -not $row.inBundle -and $row.resolved -is [string] -and $row.resolved -cmatch '\Ahttps://registry\.npmjs\.org/[A-Za-z0-9@._%/-]+\.tgz\z')
    $null=NpmLockSRI $row
    if(NpmLockPlatform $row){$selected.Add($rel,$row);if($row.optional -eq $true){$optional++}else{$required++}}
    else{NeedNodeProof ($row.optional -eq $true);$excluded++}
  }
  NeedNodeProof ($required -eq 316 -and $optional -eq 30 -and $excluded -eq 69)
  $d.pending=$false
  $owner.phase='npm-data-node-version'
  RunAdmittedBuildNode $a @('-e','if(process.version!=="v24.22.0"||process.platform!=="win32"||process.arch!=="x64")process.exitCode=1') $false $project
  $owner.phase='npm-data-ci'
  NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $project 'node_modules')) -and -not (Test-Path -LiteralPath (Join-Path $project '.npmrc')))
  RunAdmittedBuildNode $a @($a.npm,'ci','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=0','--registry=https://registry.npmjs.org/',('--userconfig='+$a.usercfg),('--globalconfig='+$a.globalcfg),('--cache='+$a.npmCache)) $false $project
  $owner.phase='npm-data-installed'
  $modules=Join-Path $project 'node_modules';$null=PlainNodePath $modules $true
  $hiddenPath=Join-Path $modules '.package-lock.json';$hidden=ReadNpmPinnedJson $hiddenPath 524288
  NeedNodeProof ($hidden.value.lockfileVersion -eq 3 -and $hidden.value.packages.Count -ge 316 -and $hidden.value.packages.Count -le 346)
  $d.metadata.Add($hiddenPath,[pscustomobject]@{path=$hiddenPath;size=$hidden.size;sha=$hidden.sha})
  foreach($rel in $hidden.value.packages.Keys){
    NpmPackagePath $rel;NeedNodeProof ($selected.ContainsKey($rel))
    $r=$selected[$rel];$h=$hidden.value.packages[$rel]
    NeedNodeProof ($h.version -ceq $r.version -and $h.resolved -ceq $r.resolved -and $h.integrity -ceq $r.integrity)
    $path=Join-Path $project ($rel.Replace('/','\'));$null=PlainNodePath $path $true
    $metaPath=Join-Path $path 'package.json';$meta=ReadNpmPinnedJson $metaPath 262144
    $name=if($r.Contains('name')){$r.name}else{NpmPackageName $rel}
    NeedNodeProof ($meta.value.name -ceq $name -and $meta.value.version -ceq $r.version)
    $d.metadata.Add($metaPath,[pscustomobject]@{path=$metaPath;size=$meta.size;sha=$meta.sha});$d.present.Add($rel,$r)
  }
  foreach($rel in $selected.Keys){if($selected[$rel].optional -ne $true){NeedNodeProof ($d.present.ContainsKey($rel))}}
  NpmCheckRequiredEdges '' $lock.packages[''] $d.present
  foreach($rel in $d.present.Keys){NpmCheckRequiredEdges $rel $d.present[$rel] $d.present}
  foreach($role in @('electron','electron-builder','app-builder-lib','app-builder-lib/node_modules/@electron/get','typescript','tsx','esbuild','@esbuild/win32-x64','rolldown','@rolldown/binding-win32-x64-msvc','lightningcss','lightningcss-win32-x64-msvc')){
    NeedNodeProof ($d.present.ContainsKey('node_modules/'+$role))
  }
  $owner.phase='npm-data-package-roster'
  $containers=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $bins=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  foreach($rel in $d.present.Keys){
    $container=NpmPackageContainer $rel;$name=NpmPackageName $rel
    if(-not $containers.ContainsKey($container)){$containers.Add($container,[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal))}
    NeedNodeProof ($containers[$container].Add($name))
    $row=$d.present[$rel]
    if($row.Contains('bin')){
      if(-not $bins.ContainsKey($container)){$bins.Add($container,[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal))}
      foreach($name in $row.bin.Keys){
        NeedNodeProof ($name -cmatch '\A[A-Za-z0-9._-]+\z');ValidateNodeZipName $row.bin[$name]
        $null=PlainNodePath (Join-Path $project (($rel+'/'+$row.bin[$name]).Replace('/','\'))) $false
        foreach($suffix in @('','.cmd','.ps1')){$null=$bins[$container].Add($name+$suffix)}
      }
    }
    $nested=$rel+'/node_modules'
    if(Test-Path -LiteralPath (Join-Path $project ($nested.Replace('/','\')))){NeedNodeProof ($containers.ContainsKey($nested) -or @($d.present.Keys|Where-Object{$_.StartsWith($nested+'/',[StringComparison]::Ordinal)}).Count -gt 0)}
  }
  foreach($container in $containers.Keys){
    $path=Join-Path $project ($container.Replace('/','\'));$null=PlainNodePath $path $true
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $binSeen=$false;$hiddenSeen=$false
    foreach($member in [IO.Directory]::EnumerateFileSystemEntries($path)){
      $name=[IO.Path]::GetFileName($member)
      if($name -ceq '.package-lock.json'){
        NeedNodeProof ($container -ceq 'node_modules' -and -not $hiddenSeen -and $member -ceq $hiddenPath);$hiddenSeen=$true;continue
      }
      if($name -ceq '.bin'){
        NeedNodeProof (-not $binSeen -and $bins.ContainsKey($container));$binSeen=$true;$null=PlainNodePath $member $true
        $shims=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        # Generated shim names/regular file bounds only; never invoke them.
        foreach($shim in [IO.Directory]::EnumerateFileSystemEntries($member)){
          $i=PlainNodePath $shim $false;$sn=[IO.Path]::GetFileName($shim)
          NeedNodeProof ($bins[$container].Contains($sn) -and $shims.Add($sn) -and $i.Length -gt 0 -and $i.Length -le 16384)
        }
        NeedNodeProof ($shims.Count -eq $bins[$container].Count);continue
      }
      $null=PlainNodePath $member $true
      if($name.StartsWith('@',[StringComparison]::Ordinal)){
        $scopeCount=0
        foreach($pkg in [IO.Directory]::EnumerateFileSystemEntries($member)){
          $null=PlainNodePath $pkg $true;$n=$name+'/'+[IO.Path]::GetFileName($pkg)
          NeedNodeProof ($containers[$container].Contains($n) -and $seen.Add($n));$scopeCount++
        }
        NeedNodeProof ($scopeCount -gt 0)
      }else{NeedNodeProof ($containers[$container].Contains($name) -and $seen.Add($name))}
    }
    NeedNodeProof ($seen.Count -eq $containers[$container].Count -and $binSeen -eq $bins.ContainsKey($container) -and $hiddenSeen -eq ($container -ceq 'node_modules'))
  }
  $owner.phase='npm-data-cache-sri'
  $cacheBase=Join-Path $a.npmCache '_cacache\content-v2\sha512'
  $null=PlainNodePath $cacheBase $true;$total=[long]0
  foreach($rel in $d.present.Keys){
    $hex=NpmLockSRI $d.present[$rel]
    if($d.archives.ContainsKey($hex)){continue}
    $path=Join-Path $cacheBase ($hex.Substring(0,2)+'\'+$hex.Substring(2,2)+'\'+$hex.Substring(4))
    $item=PlainNodePath $path $false
    NeedNodeProof ($item.Length -gt 0 -and $item.Length -le 134217728 -and $total -le 536870912-$item.Length)
    $total+=$item.Length
    $row=[pscustomobject]@{path=$path;size=$item.Length;sha512=$hex;created=$item.CreationTimeUtc;written=$item.LastWriteTimeUtc;stream=$null;handle=$null}
    $d.pending=$true;$d.archives.Add($hex,$row)
    $row.stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$row.handle=$row.stream.SafeFileHandle
    CheckNpmArchiveRow $row;$d.pending=$false
  }
  NeedNodeProof ($d.archives.Count -gt 0)
  $d.verified=$true;CheckNpmDataOnly $a $true
  RecheckNodeBuildTool $owner;CheckRegistryTimingElectronZipData $owner $true;BuildInputLive $a
}
function ReleaseNpmDataOnly($a){
  $d=$a.owner.npmData;CheckNpmDataOnly $a $true
  $d.pending=$true
  foreach($r in $d.archives.Values){$r.stream.Dispose();NeedNodeProof ($r.handle.IsClosed)}
  $d.pending=$false;CheckNpmDataOnly $a $false
}

# Independent bounded decompressed physical TAR verifier for exact held npm
# cache archives. No package code, tar program, extraction, or name rewrite.
function NpmTarRead($a,$context,[byte[]]$buf,[int]$count,[bool]$eofAllowed){
  NeedNodeProof ($count -gt 0 -and $count -le $buf.Length)
  $at=0
  while($at -lt $count){
    BuildInputLive $a
    $n=$context.gzip.Read($buf,$at,$count-$at)
    if($n -eq 0){NeedNodeProof ($eofAllowed -and $at -eq 0);return 0}
    NeedNodeProof ($n -gt 0 -and $n -le $count-$at -and $context.bytes -le 268435456-$n -and $a.owner.npmTarData.decoded -le 1073741824-$n)
    $context.bytes+=$n;$a.owner.npmTarData.decoded+=$n;$at+=$n
  }
  return $at
}
function NpmTarZero([byte[]]$buf,[int]$offset,[int]$count){
  NeedNodeProof ($offset -ge 0 -and $count -ge 0 -and $offset -le $buf.Length-$count)
  for($i=$offset;$i -lt $offset+$count;$i++){if($buf[$i] -ne 0){return $false}}
  return $true
}
function NpmTarAscii([byte[]]$buf,[int]$offset,[int]$count,$owner=$null,[string]$role=''){
  if($null -ne $owner){
    NeedNodeProof ($role -ceq 'name' -or $role -ceq 'prefix')
    $owner.phase='npm-tar-'+$role+'-bounds'
  }
  NeedNodeProof ($offset -ge 0 -and $count -gt 0 -and $offset -le $buf.Length-$count)
  $n=0
  if($null -ne $owner){$owner.phase='npm-tar-'+$role+'-printable'}
  while($n -lt $count -and $buf[$offset+$n] -ne 0){
    NeedNodeProof ($buf[$offset+$n] -ge 32 -and $buf[$offset+$n] -le 126);$n++
  }
  if($null -ne $owner){$owner.phase='npm-tar-'+$role+'-padding'}
  NeedNodeProof (NpmTarZero $buf ($offset+$n) ($count-$n))
  return [Text.Encoding]::ASCII.GetString($buf,$offset,$n)
}
function NpmTarOctal([byte[]]$buf,[int]$offset,[int]$count,$owner=$null){
  if($null -ne $owner){$owner.phase='npm-tar-size-octal-bounds'}
  NeedNodeProof ($offset -ge 0 -and $count -gt 0 -and $offset -le $buf.Length-$count)
  $i=$offset;$end=$offset+$count
  while($i -lt $end -and $buf[$i] -eq 32){$i++}
  $value=[long]0;$digits=0
  if($null -ne $owner){$owner.phase='npm-tar-size-octal-value'}
  while($i -lt $end -and $buf[$i] -ge 48 -and $buf[$i] -le 55){
    NeedNodeProof ($value -le 536870911);$value=$value*8+($buf[$i]-48);$i++;$digits++
  }
  if($null -ne $owner){$owner.phase='npm-tar-size-octal-digits'}
  NeedNodeProof ($digits -gt 0)
  if($null -ne $owner){$owner.phase='npm-tar-size-octal-terminator'}
  NeedNodeProof ($i -lt $end)
  if($null -ne $owner){$owner.phase='npm-tar-size-octal-tail'}
  while($i -lt $end){NeedNodeProof ($buf[$i] -eq 0 -or $buf[$i] -eq 32);$i++}
  return $value
}
# node-tar 7.5.22 old-star-compatible header layout: when byte 475 is
# zero, bytes 476..499 may contain two timestamp fields, not path bytes.
# Do not admit any metadata rewrite, base-256 number or path alias.
function NpmTarTimestamp([byte[]]$buf,[int]$offset,$owner=$null,[string]$role=''){
  if($null -ne $owner){
    NeedNodeProof ($role -ceq 'atime' -or $role -ceq 'ctime')
    $owner.phase='npm-tar-prefix-timestamp-'+$role
  }
  NeedNodeProof ($offset -eq 476 -or $offset -eq 488)
  NeedNodeProof ($buf.Length -eq 512)
  if(NpmTarZero $buf $offset 12){return}
  NeedNodeProof ($buf[$offset+11] -eq 0)
  $digits=if($buf[$offset+10] -eq 32){10}else{11}
  $value=[long]0
  for($i=0;$i -lt $digits;$i++){
    $ch=$buf[$offset+$i]
    NeedNodeProof ($ch -ge 48 -and $ch -le 55 -and $value -le 536870911)
    $value=$value*8+($ch-48)
  }
  NeedNodeProof ($value -ge 0 -and $value -le 4294967295L)
}
function NpmTarPrefix([byte[]]$header,$owner=$null){
  NeedNodeProof ($header.Length -eq 512)
  if($header[475] -eq 0 -and -not (NpmTarZero $header 476 24)){
    $prefix=NpmTarAscii $header 345 130 $owner 'prefix'
    NeedNodeProof ($header[475] -eq 0)
    NpmTarTimestamp $header 476 $owner 'atime'
    NpmTarTimestamp $header 488 $owner 'ctime'
    return $prefix
  }
  return NpmTarAscii $header 345 155 $owner 'prefix'
}
function NpmTarDirectory($m,[string]$rel,[bool]$explicit){
  ValidateNodeZipName $rel
  NeedNodeProof (-not $m.files.ContainsKey($rel))
  if(-not $m.dirs.Contains($rel)){NeedNodeProof ($m.fold.Add($rel) -and $m.dirs.Add($rel))}
  if($explicit){NeedNodeProof ($m.explicitDirs.Add($rel))}
  NeedNodeProof ($m.files.Count+$m.dirs.Count -le 30000)
}
function CheckNpmTarDirSpelling([string]$spelling,[string]$identity,[bool]$implied){
  # Independent revalidation of one generated traversal prefix. A terminal
  # dot is possible only in a prefix of a longer physical member path.
  NeedNodeProof ($spelling.Length -gt 0 -and $spelling.Length -le 1024 -and
    $spelling -cmatch '\A[\x20-\x7e]+\z' -and $spelling -notmatch '[\\:"<>|?*]' -and
    -not $spelling.StartsWith('/') -and -not $spelling.EndsWith('/') -and -not $spelling.Contains('//'))
  $rawParts=$spelling.Split('/')
  NeedNodeProof ($rawParts.Length -le 40 -and ($implied -or $rawParts[-1] -cne '.'))
  $parts=[Collections.Generic.List[string]]::new()
  foreach($part in $rawParts){
    if($part -ceq '.'){continue}
    ValidateNodeZipName $part
    $parts.Add($part)
  }
  NeedNodeProof ($parts.Count -gt 0)
  $resolved=$parts -join '/'
  NeedNodeProof ($resolved -ine 'node_modules' -and -not $resolved.StartsWith('node_modules/',[StringComparison]::OrdinalIgnoreCase))
  ValidateNodeZipName $resolved
  NeedNodeProof ([string]::Equals($resolved,$identity,[StringComparison]::Ordinal))
}
function NpmTarProjectPath($m,[string]$name,[bool]$isDir,[long]$size,$owner){
  # Pacote strip:1, narrowed to one safe ordinal root per archive.
  $owner.phase='npm-tar-path-root'
  $slash=$name.IndexOf('/')
  $root=if($slash -lt 0){$name}else{$name.Substring(0,$slash)}
  NeedNodeProof ($root.Length -gt 0 -and $root.Length -le 255)
  ValidateNodeZipName $root $owner 'root'
  $owner.phase='npm-tar-path-root-uniform'
  if($null -eq $m.rootName){$m.rootName=$root}
  NeedNodeProof ([string]::Equals($m.rootName,$root,[StringComparison]::Ordinal))
  if($slash -lt 0 -or $slash -eq ($name.Length-1)){
    $owner.phase='npm-tar-path-root-entry'
    NeedNodeProof ($isDir -and $size -eq 0 -and -not $m.rootSeen)
    $m.rootSeen=$true
    return [pscustomobject]@{rootEntry=$true;relative=''}
  }
  $rel=$name.Substring($slash+1)
  if($isDir -and $rel.EndsWith('/')){$rel=$rel.Substring(0,$rel.Length-1)}
  $owner.phase='npm-tar-path-empty'
  NeedNodeProof ($rel.Length -gt 0)
  $owner.phase='npm-tar-path-terminal'
  NeedNodeProof (-not $rel.EndsWith('/'))
  $owner.phase='npm-tar-path-length'
  NeedNodeProof ($rel.Length -le 1024)
  $owner.phase='npm-tar-path-reserved'
  NeedNodeProof ($rel -ine 'node_modules' -and -not $rel.StartsWith('node_modules/',[StringComparison]::OrdinalIgnoreCase))
  # Same post-strip Windows resolve effect for literal '.' only. Validate raw
  # syntax and depth before removing components; do not resolve any other spelling.
  $owner.phase='npm-tar-path-projection-raw'
  NeedNodeProof ($rel -cmatch '\A[\x20-\x7e]+\z' -and $rel -notmatch '[\\:"<>|?*]' -and
    -not $rel.StartsWith('/') -and -not $rel.Contains('//'))
  $owner.phase='npm-tar-path-depth'
  $rawParts=$rel.Split('/');NeedNodeProof ($rawParts.Length -le 40)
  $owner.phase='npm-tar-path-projection-terminal'
  NeedNodeProof ($rawParts[-1] -cne '.')
  $parts=[Collections.Generic.List[string]]::new()
  $indices=[Collections.Generic.List[int]]::new()
  for($i=0;$i -lt $rawParts.Length;$i++){
    if($rawParts[$i] -ceq '.'){continue}
    ValidateNodeZipName $rawParts[$i] $owner 'remainder'
    $parts.Add($rawParts[$i]);$indices.Add($i)
  }
  $owner.phase='npm-tar-path-projection-empty'
  NeedNodeProof ($parts.Count -gt 0)
  $projected=$parts -join '/'
  $owner.phase='npm-tar-path-projection-reserved'
  NeedNodeProof ($projected -ine 'node_modules' -and -not $projected.StartsWith('node_modules/',[StringComparison]::OrdinalIgnoreCase))
  ValidateNodeZipName $projected $owner 'remainder'
  $owner.phase='npm-tar-path-projection-alias'
  for($i=0;$i -lt $parts.Count;$i++){
    $identity=$parts.GetRange(0,$i+1) -join '/'
    $last=if($i+1 -lt $parts.Count){$indices[$i+1]-1}else{$rawParts.Length-1}
    # Include dot components on the raw traversal to the next child. Thus
    # a/./b and a/c have different raw spellings for the projected parent a.
    $spelling=$rawParts[0..$last] -join '/'
    $implied=$i+1 -lt $parts.Count
    $directory=$isDir -or $implied
    if($m.projection.ContainsKey($identity)){
      $seen=$m.projection[$identity]
      $owner.phase='npm-tar-path-projection-kind'
      if(-not $directory -and -not $seen.directory){
        $owner.phase='npm-tar-path-projection-duplicate-file'
        $sameIdentity=[string]::Equals($seen.identity,$identity,[StringComparison]::Ordinal)
        $sameSpelling=[string]::Equals($seen.spelling,$spelling,[StringComparison]::Ordinal)
        if($sameIdentity -and $sameSpelling){$owner.phase='npm-tar-duplicate-file-ordinal-same-spelling'}
        elseif($sameIdentity){$owner.phase='npm-tar-duplicate-file-ordinal-different-spelling'}
        elseif($sameSpelling){$owner.phase='npm-tar-duplicate-file-case-same-spelling'}
        else{$owner.phase='npm-tar-duplicate-file-case-different-spelling'}
      }
      NeedNodeProof ($directory -and $seen.directory)
      $owner.phase='npm-tar-path-projection-case'
      NeedNodeProof ([string]::Equals($seen.identity,$identity,[StringComparison]::Ordinal))
      $owner.phase='npm-tar-path-projection-spelling'
      NeedNodeProof ($seen.implied -is [bool] -and $seen.explicitSeen -is [bool])
      if(-not [string]::Equals($seen.spelling,$spelling,[StringComparison]::Ordinal)){
        # Both directory and exact ordinal identity already passed above.
        CheckNpmTarDirSpelling $seen.spelling $identity $seen.implied
        CheckNpmTarDirSpelling $spelling $identity $implied
      }
      $owner.phase='npm-tar-path-projection-explicit-directory'
      if(-not $implied){
        NeedNodeProof (-not $seen.explicitSeen)
        $seen.explicitSeen=$true
      }
    }else{
      $owner.phase='npm-tar-path-projection-cap'
      NeedNodeProof ($m.projection.Count -lt 30000)
      $m.projection.Add($identity,[pscustomobject]@{identity=$identity;spelling=$spelling;directory=$directory;
        implied=$implied;explicitSeen=($directory -and -not $implied)})
    }
  }
  return [pscustomobject]@{rootEntry=$false;relative=$projected}
}
function ReadNpmPhysicalTar($a,$archive){
  $owner=$a.owner;$d=$owner.npmTarData
  CheckNpmArchiveRow $archive;BuildInputLive $a
  NeedNodeProof (-not $d.pending -and $null -eq $d.context)
  $owner.phase='npm-tar-gzip-open';$d.pending=$true
  $context=[pscustomobject]@{gzip=$null;bytes=0L}
  $d.context=$context;$archive.stream.Position=0
  $context.gzip=[IO.Compression.GZipStream]::new($archive.stream,[IO.Compression.CompressionMode]::Decompress,$true)
  $m=[pscustomobject]@{files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);explicitDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);
    fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase);rootName=$null;rootSeen=$false;
    projection=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)}
  try{
    $header=[byte[]]::new(512);$buf=[byte[]]::new(65536)
    while($true){
      $owner.phase='npm-tar-header';NeedNodeProof ((NpmTarRead $a $context $header 512 $false) -eq 512)
      if(NpmTarZero $header 0 512){
        $owner.phase='npm-tar-end';NeedNodeProof ((NpmTarRead $a $context $header 512 $false) -eq 512 -and (NpmTarZero $header 0 512))
        $tail=0
        while($true){
          # Each trailing physical record is exactly zero; bounded and EOF.
          $n=NpmTarRead $a $context $header 512 $true
          if($n -eq 0){break}
          $tail+=$n;NeedNodeProof ($tail -le 1048576 -and (NpmTarZero $header 0 512))
        }
        break
      }
      $d.physicalRows++;NeedNodeProof ($d.physicalRows -le 60000)
      $owner.phase='npm-tar-checksum'
      $expected=NpmTarOctal $header 148 8;$sum=0L
      for($i=0;$i -lt 512;$i++){if($i -ge 148 -and $i -lt 156){$sum+=32}else{$sum+=$header[$i]}}
      NeedNodeProof ($sum -eq $expected)
      $owner.phase='npm-tar-format'
      NeedNodeProof ([Text.Encoding]::ASCII.GetString($header,257,5) -ceq 'ustar' -and $header[262] -eq 0 -and $header[263] -eq 48 -and $header[264] -eq 48 -and (NpmTarZero $header 500 12))
      $owner.phase='npm-tar-type'
      $type=[int]$header[156]
      # Closed finite extension/type categories; no path or metadata exposed.
      if($type -ne 0 -and $type -ne 48 -and $type -ne 53){
        $owner.phase=switch($type){120{'npm-tar-type-pax-local'}103{'npm-tar-type-pax-global'}76{'npm-tar-type-gnu-longname'}75{'npm-tar-type-gnu-longlink'}49{'npm-tar-type-hardlink'}50{'npm-tar-type-symlink'}default{'npm-tar-type-other'}}
        throw 'npm-tar-refused'
      }
      NeedNodeProof (NpmTarZero $header 157 100)
      $isDir=$type -eq 53
      $owner.phase='npm-tar-name-field'
      $name=NpmTarAscii $header 0 100 $owner 'name'
      $owner.phase='npm-tar-prefix-field'
      $prefix=NpmTarPrefix $header $owner
      $owner.phase='npm-tar-name-empty'
      NeedNodeProof ($name.Length -gt 0)
      if($prefix -cne ''){$name=$prefix+'/'+$name}
      $owner.phase='npm-tar-size-octal'
      $size=NpmTarOctal $header 124 12 $owner
      $owner.phase='npm-tar-size'
      NeedNodeProof ($size -ge 0 -and $size -le 134217728 -and (-not $isDir -or $size -eq 0))
      $projected=NpmTarProjectPath $m $name $isDir $size $owner
      if($projected.rootEntry){continue}
      $rel=$projected.relative;$parts=$rel.Split('/')
      $owner.phase='npm-tar-path-implied-directory'
      for($i=1;$i -lt $parts.Length;$i++){NpmTarDirectory $m ($parts[0..($i-1)] -join '/') $false}
      $owner.phase='npm-tar-member'
      if($isDir){NpmTarDirectory $m $rel $true;continue}
      NeedNodeProof ($m.fold.Add($rel) -and -not $m.files.ContainsKey($rel))
      $hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
      try{
        $at=[long]0
        while($at -lt $size){
          $n=[int][Math]::Min($buf.Length,$size-$at);NeedNodeProof ((NpmTarRead $a $context $buf $n $false) -eq $n)
          $hash.AppendData($buf,0,$n);$at+=$n
        }
        $sha=[Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
      }finally{$hash.Dispose()}
      $padding=[int]((512-($size%512))%512)
      if($padding -gt 0){$owner.phase='npm-tar-padding';NeedNodeProof ((NpmTarRead $a $context $buf $padding $false) -eq $padding -and (NpmTarZero $buf 0 $padding))}
      $m.files.Add($rel,[pscustomobject]@{size=$size;sha=$sha})
      NeedNodeProof ($m.files.Count -gt 0 -and $m.files.Count+$m.dirs.Count -le 30000)
    }
    NeedNodeProof ($m.files.Count -gt 0 -and $m.files.ContainsKey('package.json') -and $m.projection.Count -eq ($m.files.Count+$m.dirs.Count))
  }finally{
    $context.gzip.Dispose();$context.gzip=$null;$archive.stream.Position=0;$d.context=$null;$d.pending=$false
  }
  CheckNpmArchiveRow $archive
  return $m
}
function MatchNpmTarPackage($a,[string]$packageRel,$manifest,[bool]$hold){
  $owner=$a.owner;$d=$owner.npmTarData;$npm=$owner.npmData
  NpmPackagePath $packageRel;NeedNodeProof ($npm.present.ContainsKey($packageRel))
  $root=Join-Path $npm.project ($packageRel.Replace('/','\'));$null=PlainNodePath $root $true
  $seenFiles=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $seenDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $pending=[Collections.Generic.Stack[string]]::new();$pending.Push($root)
  while($pending.Count -gt 0){
    BuildInputLive $a;$current=$pending.Pop();$null=PlainNodePath $current $true
    foreach($path in [IO.Directory]::EnumerateFileSystemEntries($current)){
      $owner.phase='npm-tar-installed-path'
      $relative=[IO.Path]::GetRelativePath($root,$path).Replace('\','/');ValidateNodeZipName $relative
      NeedNodeProof ([IO.Path]::GetFullPath($path) -ceq $path -and $path.StartsWith($root+'\',[StringComparison]::Ordinal))
      $i=Get-Item -LiteralPath $path -Force
      NeedNodeProof (-not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.FullName -ceq $path)
      if($relative -ceq 'node_modules'){
        # Only the exact separately admitted direct nested npm container is
        # outside this package's tar; not arbitrary similarly named children.
        NeedNodeProof ($i.PSIsContainer -and -not $manifest.dirs.Contains($relative) -and -not $manifest.files.ContainsKey($relative) -and
          @($npm.present.Keys|Where-Object{$_.StartsWith($packageRel+'/node_modules/',[StringComparison]::Ordinal)}).Count -gt 0)
        continue
      }
      if($i.PSIsContainer){
        $owner.phase='npm-tar-installed-directory'
        NeedNodeProof ($manifest.dirs.Contains($relative) -and $seenDirs.Add($relative));$pending.Push($path)
        if($hold){$d.installedDirs++;NeedNodeProof ($d.installedDirs -le 30000)}
      }else{
        $owner.phase='npm-tar-installed-file'
        NeedNodeProof ($manifest.files.ContainsKey($relative) -and $seenFiles.Add($relative))
        $f=$manifest.files[$relative];NeedNodeProof ($i.Length -eq $f.size)
        if($hold){
          NeedNodeProof ($d.installedFiles -lt 60000 -and $d.installedBytes -le 1610612736-$f.size -and -not $d.heldByPath.ContainsKey($path))
          $d.pending=$true
          $row=HoldNodeProofFile $owner $path $f.size $f.sha 134217728
          $d.heldByPath.Add($path,$row);$d.installedFiles++;$d.installedBytes+=$f.size;$d.pending=$false
        }else{
          NeedNodeProof ($d.heldByPath.ContainsKey($path));$row=$d.heldByPath[$path]
          NeedNodeProof ($row.path -ceq $path -and $row.sha -ceq $f.sha -and $row.size -eq $f.size -and -not $row.handle.IsClosed -and -not $row.handle.IsInvalid)
        }
      }
    }
  }
  $owner.phase='npm-tar-installed-roster'
  NeedNodeProof ($seenFiles.Count -eq $manifest.files.Count -and $seenDirs.Count -eq $manifest.dirs.Count)
}
function ObserveNpmTarDataOnly($a){
  $owner=$a.owner;$npm=$owner.npmData
  NeedNodeProof ($npm.verified -and -not $npm.pending -and $null -eq $owner.npmTarData -and -not $owner.childPending -and -not $owner.released)
  CheckNpmDataOnly $a $true;BuildInputLive $a
  $d=[pscustomobject]@{pending=$false;context=$null;verified=$false;decoded=0L;physicalRows=0;installedFiles=0;installedDirs=0;installedBytes=0L;
    manifests=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    heldByPath=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)}
  $owner.npmTarData=$d
  foreach($rel in $npm.present.Keys){
    BuildInputLive $a;$hex=NpmLockSRI $npm.present[$rel]
    NeedNodeProof ($npm.archives.ContainsKey($hex))
    if(-not $d.manifests.ContainsKey($hex)){$d.manifests.Add($hex,(ReadNpmPhysicalTar $a $npm.archives[$hex]))}
    MatchNpmTarPackage $a $rel $d.manifests[$hex] $true
  }
  $owner.phase='npm-tar-roster'
  NeedNodeProof ($d.manifests.Count -eq $npm.archives.Count -and $d.heldByPath.Count -eq $d.installedFiles -and $d.installedFiles -gt 0 -and -not $d.pending -and $null -eq $d.context)
  $d.verified=$true
  CheckNpmTarDataOnly $a
}
function CheckNpmTarContainerRoster($a){
  $owner=$a.owner;$d=$owner.npmData;$project=$d.project;$hiddenPath=Join-Path $project 'node_modules\.package-lock.json'
  $owner.phase='npm-tar-container-roster'
  $containers=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $bins=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  foreach($rel in $d.present.Keys){
    $container=NpmPackageContainer $rel;$name=NpmPackageName $rel
    if(-not $containers.ContainsKey($container)){$containers.Add($container,[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal))}
    NeedNodeProof ($containers[$container].Add($name))
    $row=$d.present[$rel]
    if($row.Contains('bin')){
      if(-not $bins.ContainsKey($container)){$bins.Add($container,[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal))}
      foreach($name in $row.bin.Keys){
        NeedNodeProof ($name -cmatch '\A[A-Za-z0-9._-]+\z');ValidateNodeZipName $row.bin[$name]
        $null=PlainNodePath (Join-Path $project (($rel+'/'+$row.bin[$name]).Replace('/','\'))) $false
        foreach($suffix in @('','.cmd','.ps1')){$null=$bins[$container].Add($name+$suffix)}
      }
    }
    $nested=$rel+'/node_modules'
    if(Test-Path -LiteralPath (Join-Path $project ($nested.Replace('/','\')))){NeedNodeProof ($containers.ContainsKey($nested) -or @($d.present.Keys|Where-Object{$_.StartsWith($nested+'/',[StringComparison]::Ordinal)}).Count -gt 0)}
  }
  foreach($container in $containers.Keys){
    $path=Join-Path $project ($container.Replace('/','\'));$null=PlainNodePath $path $true
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $binSeen=$false;$hiddenSeen=$false
    foreach($member in [IO.Directory]::EnumerateFileSystemEntries($path)){
      $name=[IO.Path]::GetFileName($member)
      if($name -ceq '.package-lock.json'){
        NeedNodeProof ($container -ceq 'node_modules' -and -not $hiddenSeen -and $member -ceq $hiddenPath);$hiddenSeen=$true;continue
      }
      if($name -ceq '.bin'){
        NeedNodeProof (-not $binSeen -and $bins.ContainsKey($container));$binSeen=$true;$null=PlainNodePath $member $true
        $shims=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        # Generated shim names/regular file bounds only; never invoke them.
        foreach($shim in [IO.Directory]::EnumerateFileSystemEntries($member)){
          $i=PlainNodePath $shim $false;$sn=[IO.Path]::GetFileName($shim)
          NeedNodeProof ($bins[$container].Contains($sn) -and $shims.Add($sn) -and $i.Length -gt 0 -and $i.Length -le 16384)
        }
        NeedNodeProof ($shims.Count -eq $bins[$container].Count);continue
      }
      $null=PlainNodePath $member $true
      if($name.StartsWith('@',[StringComparison]::Ordinal)){
        $scopeCount=0
        foreach($pkg in [IO.Directory]::EnumerateFileSystemEntries($member)){
          $null=PlainNodePath $pkg $true;$n=$name+'/'+[IO.Path]::GetFileName($pkg)
          NeedNodeProof ($containers[$container].Contains($n) -and $seen.Add($n));$scopeCount++
        }
        NeedNodeProof ($scopeCount -gt 0)
      }else{NeedNodeProof ($containers[$container].Contains($name) -and $seen.Add($name))}
    }
    NeedNodeProof ($seen.Count -eq $containers[$container].Count -and $binSeen -eq $bins.ContainsKey($container) -and $hiddenSeen -eq ($container -ceq 'node_modules'))
  }
}
# Independent diagnostic-only derivative; original strict parser and admission functions untouched.
function NpmTarProjectPathDiagnostic($m,[string]$name,[bool]$isDir,[long]$size,$owner){
  # Pacote strip:1, narrowed to one safe ordinal root per archive.
  $owner.phase='npm-tar-path-root'
  $slash=$name.IndexOf('/')
  $root=if($slash -lt 0){$name}else{$name.Substring(0,$slash)}
  NeedNodeProof ($root.Length -gt 0 -and $root.Length -le 255)
  ValidateNodeZipName $root $owner 'root'
  $owner.phase='npm-tar-path-root-uniform'
  if($null -eq $m.rootName){$m.rootName=$root}
  NeedNodeProof ([string]::Equals($m.rootName,$root,[StringComparison]::Ordinal))
  if($slash -lt 0 -or $slash -eq ($name.Length-1)){
    $owner.phase='npm-tar-path-root-entry'
    NeedNodeProof ($isDir -and $size -eq 0 -and -not $m.rootSeen)
    $m.rootSeen=$true
    return [pscustomobject]@{rootEntry=$true;relative='';spelling='';duplicateDiagnostic=$false}
  }
  $rel=$name.Substring($slash+1)
  if($isDir -and $rel.EndsWith('/')){$rel=$rel.Substring(0,$rel.Length-1)}
  $owner.phase='npm-tar-path-empty'
  NeedNodeProof ($rel.Length -gt 0)
  $owner.phase='npm-tar-path-terminal'
  NeedNodeProof (-not $rel.EndsWith('/'))
  $owner.phase='npm-tar-path-length'
  NeedNodeProof ($rel.Length -le 1024)
  $owner.phase='npm-tar-path-reserved'
  NeedNodeProof ($rel -ine 'node_modules' -and -not $rel.StartsWith('node_modules/',[StringComparison]::OrdinalIgnoreCase))
  # Same post-strip Windows resolve effect for literal '.' only. Validate raw
  # syntax and depth before removing components; do not resolve any other spelling.
  $owner.phase='npm-tar-path-projection-raw'
  NeedNodeProof ($rel -cmatch '\A[\x20-\x7e]+\z' -and $rel -notmatch '[\\:"<>|?*]' -and
    -not $rel.StartsWith('/') -and -not $rel.Contains('//'))
  $owner.phase='npm-tar-path-depth'
  $rawParts=$rel.Split('/');NeedNodeProof ($rawParts.Length -le 40)
  $owner.phase='npm-tar-path-projection-terminal'
  NeedNodeProof ($rawParts[-1] -cne '.')
  $parts=[Collections.Generic.List[string]]::new()
  $indices=[Collections.Generic.List[int]]::new()
  for($i=0;$i -lt $rawParts.Length;$i++){
    if($rawParts[$i] -ceq '.'){continue}
    ValidateNodeZipName $rawParts[$i] $owner 'remainder'
    $parts.Add($rawParts[$i]);$indices.Add($i)
  }
  $owner.phase='npm-tar-path-projection-empty'
  NeedNodeProof ($parts.Count -gt 0)
  $projected=$parts -join '/'
  $owner.phase='npm-tar-path-projection-reserved'
  NeedNodeProof ($projected -ine 'node_modules' -and -not $projected.StartsWith('node_modules/',[StringComparison]::OrdinalIgnoreCase))
  ValidateNodeZipName $projected $owner 'remainder'
  $owner.phase='npm-tar-path-projection-alias'
  for($i=0;$i -lt $parts.Count;$i++){
    $identity=$parts.GetRange(0,$i+1) -join '/'
    $last=if($i+1 -lt $parts.Count){$indices[$i+1]-1}else{$rawParts.Length-1}
    # Include dot components on the raw traversal to the next child. Thus
    # a/./b and a/c have different raw spellings for the projected parent a.
    $spelling=$rawParts[0..$last] -join '/'
    $implied=$i+1 -lt $parts.Count
    $directory=$isDir -or $implied
    if($m.projection.ContainsKey($identity)){
      $seen=$m.projection[$identity]
      $owner.phase='npm-tar-path-projection-kind'
      if(-not $directory -and -not $seen.directory){
        $owner.phase='npm-tar-path-projection-duplicate-file'
        $sameIdentity=[string]::Equals($seen.identity,$identity,[StringComparison]::Ordinal)
        $sameSpelling=[string]::Equals($seen.spelling,$spelling,[StringComparison]::Ordinal)
        if($sameIdentity -and -not $implied -and -not $isDir){
          return [pscustomobject]@{rootEntry=$false;relative=$identity;spelling=$spelling;duplicateDiagnostic=$true;sameSpelling=$sameSpelling}
        }
        if($sameIdentity -and $sameSpelling){$owner.phase='npm-tar-duplicate-file-ordinal-same-spelling'}
        elseif($sameIdentity){$owner.phase='npm-tar-duplicate-file-ordinal-different-spelling'}
        elseif($sameSpelling){$owner.phase='npm-tar-duplicate-file-case-same-spelling'}
        else{$owner.phase='npm-tar-duplicate-file-case-different-spelling'}
      }
      NeedNodeProof ($directory -and $seen.directory)
      $owner.phase='npm-tar-path-projection-case'
      NeedNodeProof ([string]::Equals($seen.identity,$identity,[StringComparison]::Ordinal))
      $owner.phase='npm-tar-path-projection-spelling'
      NeedNodeProof ($seen.implied -is [bool] -and $seen.explicitSeen -is [bool])
      if(-not [string]::Equals($seen.spelling,$spelling,[StringComparison]::Ordinal)){
        # Both directory and exact ordinal identity already passed above.
        CheckNpmTarDirSpelling $seen.spelling $identity $seen.implied
        CheckNpmTarDirSpelling $spelling $identity $implied
      }
      $owner.phase='npm-tar-path-projection-explicit-directory'
      if(-not $implied){
        NeedNodeProof (-not $seen.explicitSeen)
        $seen.explicitSeen=$true
      }
    }else{
      $owner.phase='npm-tar-path-projection-cap'
      NeedNodeProof ($m.projection.Count -lt 30000)
      $m.projection.Add($identity,[pscustomobject]@{identity=$identity;spelling=$spelling;directory=$directory;
        implied=$implied;explicitSeen=($directory -and -not $implied)})
    }
  }
  return [pscustomobject]@{rootEntry=$false;relative=$projected;spelling=$rel;duplicateDiagnostic=$false}
}
function CheckNpmTarAliasFilePath([byte[]]$header,[string]$expectedName,[string]$root,[string]$identity,[string]$spelling){
  NeedNodeProof ($header.Length -eq 512 -and ($header[156] -eq 0 -or $header[156] -eq 48) -and (NpmTarZero $header 157 100))
  if(TestNpmTarOldGnuMagic $header){
    $name=GetNpmTarOldGnuBaseName $header
  }else{
    $name=NpmTarAscii $header 0 100;$prefix=NpmTarPrefix $header
    NeedNodeProof ($name.Length -gt 0)
    if($prefix -cne ''){$name=$prefix+'/'+$name}
  }
  NeedNodeProof ($name.Length -le 256 -and [string]::Equals($name,$expectedName,[StringComparison]::Ordinal))
  $slash=$name.IndexOf('/')
  NeedNodeProof ($slash -gt 0 -and $slash -lt ($name.Length-1))
  $actualRoot=$name.Substring(0,$slash)
  ValidateNodeZipName $actualRoot
  NeedNodeProof ($actualRoot.Length -le 255 -and [string]::Equals($actualRoot,$root,[StringComparison]::Ordinal))
  $rawRel=$name.Substring($slash+1)
  NeedNodeProof ([string]::Equals($rawRel,$spelling,[StringComparison]::Ordinal) -and $rawRel -ine 'node_modules' -and -not $rawRel.StartsWith('node_modules/',[StringComparison]::OrdinalIgnoreCase))
  # Full regular member, not a generated implied prefix: terminal dot refused.
  CheckNpmTarDirSpelling $rawRel $identity $false
}
function CompareNpmTarAliasMetadata([byte[]]$left,[byte[]]$right){
  NeedNodeProof ($left.Length -eq 512 -and $right.Length -eq 512)
  $leftOld=TestNpmTarOldGnuMagic $left;$rightOld=TestNpmTarOldGnuMagic $right
  if($leftOld -ne $rightOld){return $false}
  if($leftOld -and (-not (NpmTarZero $left 345 167) -or -not (NpmTarZero $right 345 167))){return $false}
  $short=$left[475] -eq 0
  if($short -ne ($right[475] -eq 0)){return $false}
  for($i=100;$i -lt 148;$i++){if($left[$i] -ne $right[$i]){return $false}}
  # Header checksums are individually validated; name/prefix are excluded.
  for($i=156;$i -lt 345;$i++){if($left[$i] -ne $right[$i]){return $false}}
  if($short){for($i=475;$i -lt 500;$i++){if($left[$i] -ne $right[$i]){return $false}}}
  for($i=500;$i -lt 512;$i++){if($left[$i] -ne $right[$i]){return $false}}
  return $true
}
function ReadNpmTarMemberDigest($a,$context,[byte[]]$buf,[long]$size,$owner){
  $hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  try{
    $at=[long]0
    while($at -lt $size){
      $n=[int][Math]::Min($buf.Length,$size-$at);NeedNodeProof ((NpmTarRead $a $context $buf $n $false) -eq $n)
      $hash.AppendData($buf,0,$n);$at+=$n
    }
    $sha=[Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
  }finally{$hash.Dispose()}
  $padding=[int]((512-($size%512))%512)
  if($padding -gt 0){$owner.phase='npm-tar-padding';NeedNodeProof ((NpmTarRead $a $context $buf $padding $false) -eq $padding -and (NpmTarZero $buf 0 $padding))}
  return $sha
}
function CompareNpmTarAliasExactHeader([byte[]]$left,[byte[]]$right){
  NeedNodeProof ($left.Length -eq 512 -and $right.Length -eq 512)
  for($i=0;$i -lt 512;$i++){if($left[$i] -ne $right[$i]){return $false}}
  return $true
}
function ClassifyNpmTarGlobalPax([byte[]]$body){
  # Reject-only strict bounded ASCII subset of the length-prefixed PAX grammar.
  # No values interpreted, no extension state created or applied.
  if($null -eq $body -or $body.Length -lt 1 -or $body.Length -gt 65536){return 'malformed'}
  $keys=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $normalized=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $categories=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $at=0
  while($at -lt $body.Length){
    $i=$at;$length=0;$digits=0
    while($i -lt $body.Length -and $body[$i] -ge 48 -and $body[$i] -le 57){
      if($digits -eq 0 -and $body[$i] -eq 48){return 'malformed'}
      if($digits -ge 5){return 'malformed'}
      $length=$length*10+($body[$i]-48);$digits++;$i++
    }
    if($digits -eq 0 -or $i -ge $body.Length -or $body[$i] -ne 32 -or $length -lt 6 -or $length -gt 8192 -or $length -gt $body.Length-$at){return 'malformed'}
    $end=$at+$length
    if($i+1 -ge $end-1 -or $body[$end-1] -ne 10){return 'malformed'}
    $keyStart=$i+1;$equals=-1
    for($j=$keyStart;$j -lt $end-1;$j++){
      if($body[$j] -lt 32 -or $body[$j] -gt 126){return 'malformed'}
      if($equals -lt 0 -and $body[$j] -eq 61){$equals=$j}
    }
    if($equals -le $keyStart -or $equals-$keyStart -gt 128 -or $equals+1 -ge $end-1){return 'malformed'}
    $key=[Text.Encoding]::ASCII.GetString($body,$keyStart,$equals-$keyStart)
    if($key -cnotmatch '\A[A-Za-z0-9_.-]+\z' -or $keys.Count -ge 128 -or -not $keys.Add($key)){return 'malformed'}
    # Exact aliases only. Official consumer's prefix regex can match suffix
    # variants too; those are not admitted as recognized semantic keys here.
    $normalizedKey=switch -CaseSensitive ($key){
      'SCHILY.dev'{'dev'}
      'SCHILY.ino'{'ino'}
      'SCHILY.nlink'{'nlink'}
      default{$key}
    }
    if(-not $normalized.Add($normalizedKey)){return 'malformed'}
    $category=switch -CaseSensitive ($key){
      'comment'{'comment'}
      'charset'{'charset'}
      'size'{'size'}
      'path'{'path-link'}
      'linkpath'{'path-link'}
      'type'{'type-mode'}
      'mode'{'type-mode'}
      'uid'{'identity'}
      'gid'{'identity'}
      'uname'{'identity'}
      'gname'{'identity'}
      'dev'{'identity'}
      'ino'{'identity'}
      'nlink'{'identity'}
      'SCHILY.dev'{'identity'}
      'SCHILY.ino'{'identity'}
      'SCHILY.nlink'{'identity'}
      'mtime'{'timestamps'}
      'atime'{'timestamps'}
      'ctime'{'timestamps'}
      default{'unknown'}
    }
    $null=$categories.Add($category);$at=$end
  }
  if($at -ne $body.Length -or $keys.Count -eq 0 -or $normalized.Count -ne $keys.Count){return 'malformed'}
  if($categories.Contains('unknown')){return 'unknown'}
  if($categories.Count -eq 2 -and $categories.Contains('comment') -and $categories.Contains('charset')){return 'comment-charset'}
  if($categories.Count -ne 1){return 'mixed'}
  foreach($category in $categories){
    if($category -ceq 'comment'){if($keys.Count -eq 1){return 'comment-only'};return 'malformed'}
    if($category -ceq 'charset'){return 'charset-only'}
    return $category
  }
  return 'malformed'
}
function CheckNpmTarFirstCommentPosition($m,$headers,[bool]$metaSeen,[int]$startRows,[int]$physicalRows){
  NeedNodeProof (-not $metaSeen -and $startRows -ge 0 -and $physicalRows -eq ($startRows+1) -and
    $null -eq $m.rootName -and -not $m.rootSeen -and $m.files.Count -eq 0 -and $m.dirs.Count -eq 0 -and
    $m.explicitDirs.Count -eq 0 -and $m.fold.Count -eq 0 -and $m.projection.Count -eq 0 -and $headers.Count -eq 0)
}
function CheckNpmTarFirstCommentHeader([byte[]]$header){
  NeedNodeProof ($header.Length -eq 512 -and $header[156] -eq 103 -and (NpmTarZero $header 157 100))
  $metaName=NpmTarAscii $header 0 100;$metaPrefix=NpmTarPrefix $header
  NeedNodeProof ($metaName.Length -gt 0)
  if($metaPrefix -cne ''){$metaName=$metaPrefix+'/'+$metaName}
  NeedNodeProof ($metaName.Length -le 256 -and -not $metaName.EndsWith('/'))
  ValidateNodeZipName $metaName
  # Strict safe ASCII octal fields, or exact all-zero absent form.
  foreach($field in @(@(100,8,4095L),@(108,8,4294967295L),@(116,8,4294967295L),@(136,12,4294967295L),@(329,8,4294967295L),@(337,8,4294967295L))){
    if(-not (NpmTarZero $header $field[0] $field[1])){
      $n=NpmTarOctal $header $field[0] $field[1]
      NeedNodeProof ($n -ge 0 -and $n -le $field[2])
    }
  }
  $null=NpmTarAscii $header 265 32;$null=NpmTarAscii $header 297 32
}
# Exact OLDGNU base-only subset for diagnostic named-byte evidence only.
function TestNpmTarOldGnuMagic([byte[]]$header){
  NeedNodeProof ($header.Length -eq 512)
  return ([Text.Encoding]::ASCII.GetString($header,257,5) -ceq 'ustar' -and
    $header[262] -eq 32 -and $header[263] -eq 32 -and $header[264] -eq 0)
}
function GetNpmTarOldGnuBaseName([byte[]]$header,$owner=$null){
  if($null -ne $owner){$owner.phase='npm-tar-oldgnu-extension'}
  NeedNodeProof ((TestNpmTarOldGnuMagic $header) -and (NpmTarZero $header 345 167))
  if($null -ne $owner){$owner.phase='npm-tar-oldgnu-type-link'}
  NeedNodeProof (($header[156] -eq 0 -or $header[156] -eq 48 -or $header[156] -eq 53) -and (NpmTarZero $header 157 100))
  if($null -ne $owner){$owner.phase='npm-tar-oldgnu-core'}
  foreach($field in @(@(100,8,4095L),@(108,8,4294967295L),@(116,8,4294967295L),@(136,12,4294967295L))){
    if(-not (NpmTarZero $header $field[0] $field[1])){
      $n=NpmTarOctal $header $field[0] $field[1]
      NeedNodeProof ($n -ge 0 -and $n -le $field[2])
    }
  }
  if($null -ne $owner){$owner.phase='npm-tar-oldgnu-ignored-owner-device'}
  $null=NpmTarAscii $header 265 32;$null=NpmTarAscii $header 297 32
  foreach($field in @(329,337)){
    if(-not (NpmTarZero $header $field 8)){
      $n=NpmTarOctal $header $field 8
      NeedNodeProof ($n -ge 0 -and $n -le 4294967295L)
    }
  }
  if($null -ne $owner){$owner.phase='npm-tar-oldgnu-base-name'}
  $name=NpmTarAscii $header 0 100
  # Pinned consumer coerces a regular trailing slash into directory; refuse
  # it instead of changing any original literal type/projection rule.
  NeedNodeProof ($name.Length -gt 0 -and ($header[156] -eq 53 -or -not $name.EndsWith('/')))
  return $name
}
function RefuseNpmTarFormatDiagnostic([byte[]]$header,$owner){
  # Fixed header-window classification only, never admit a variant.
  NeedNodeProof ($header.Length -eq 512)
  $magic5=[Text.Encoding]::ASCII.GetString($header,257,5) -ceq 'ustar'
  if($magic5 -and $header[262] -eq 0 -and $header[263] -eq 48 -and $header[264] -eq 48){$family='canonical'}
  elseif($magic5 -and $header[262] -eq 32 -and $header[263] -eq 32 -and $header[264] -eq 0){$family='oldgnu'}
  elseif(NpmTarZero $header 257 8){$family='v7candidate'}
  elseif($magic5){$family='ustar5alternate'}
  else{$family='other'}
  if(NpmTarZero $header 500 12){$tail='tailzero'}
  elseif((NpmTarZero $header 500 8) -and $header[508] -eq 116 -and $header[509] -eq 97 -and $header[510] -eq 114 -and $header[511] -eq 0){$tail='tailstar'}
  else{$tail='tailother'}
  $suffix=$family+'-'+$tail
  if($family -ceq 'oldgnu'){
    if(NpmTarZero $header 345 167){$suffix+='-extzero'}else{$suffix+='-extnonzero'}
  }
  $owner.phase=$owner.phase+'-'+$suffix
  NeedNodeProof $false
}
function ReadNpmPhysicalTarDiagnostic($a,$archive){
  $owner=$a.owner;$d=$owner.npmTarData
  NeedNodeProof ($d.diagnosticMode -and -not $d.verified -and -not $d.physicalComplete)
  $startRows=$d.physicalRows;$startDuplicates=$d.duplicateRows
  CheckNpmArchiveRow $archive;BuildInputLive $a
  NeedNodeProof (-not $d.pending -and $null -eq $d.context)
  $owner.phase='npm-tar-gzip-open';$d.pending=$true
  $context=[pscustomobject]@{gzip=$null;bytes=0L}
  $d.context=$context;$archive.stream.Position=0
  $context.gzip=[IO.Compression.GZipStream]::new($archive.stream,[IO.Compression.CompressionMode]::Decompress,$true)
  $m=[pscustomobject]@{files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);explicitDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);
    fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase);rootName=$null;rootSeen=$false;
    projection=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)}
  $headers=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $paxResult=$null;$metaSeen=$false
  try{
    $header=[byte[]]::new(512);$buf=[byte[]]::new(65536)
    while($true){
      $owner.phase='npm-tar-header';NeedNodeProof ((NpmTarRead $a $context $header 512 $false) -eq 512)
      if(NpmTarZero $header 0 512){
        $owner.phase='npm-tar-end';NeedNodeProof ((NpmTarRead $a $context $header 512 $false) -eq 512 -and (NpmTarZero $header 0 512))
        $tail=0
        while($true){
          # Each trailing physical record is exactly zero; bounded and EOF.
          $n=NpmTarRead $a $context $header 512 $true
          if($n -eq 0){break}
          $tail+=$n;NeedNodeProof ($tail -le 1048576 -and (NpmTarZero $header 0 512))
        }
        break
      }
      $d.physicalRows++;NeedNodeProof ($d.physicalRows -le 60000)
      $owner.phase='npm-tar-checksum'
      $expected=NpmTarOctal $header 148 8;$sum=0L
      for($i=0;$i -lt 512;$i++){if($i -ge 148 -and $i -lt 156){$sum+=32}else{$sum+=$header[$i]}}
      NeedNodeProof ($sum -eq $expected)
      $oldGnu=TestNpmTarOldGnuMagic $header
      $oldGnuName=$null
      if($oldGnu){
        $oldGnuName=GetNpmTarOldGnuBaseName $header $owner
        $owner.phase='npm-tar-oldgnu-count'
        NeedNodeProof ($d.oldGnuRows -lt $d.physicalRows)
        $d.oldGnuRows++
      }else{
        $owner.phase='npm-tar-format-magic'
        if(-not ([Text.Encoding]::ASCII.GetString($header,257,5) -ceq 'ustar')){RefuseNpmTarFormatDiagnostic $header $owner}
        $owner.phase='npm-tar-format-terminator'
        if(-not ($header[262] -eq 0)){RefuseNpmTarFormatDiagnostic $header $owner}
        $owner.phase='npm-tar-format-version-major'
        if(-not ($header[263] -eq 48)){RefuseNpmTarFormatDiagnostic $header $owner}
        $owner.phase='npm-tar-format-version-minor'
        if(-not ($header[264] -eq 48)){RefuseNpmTarFormatDiagnostic $header $owner}
        $owner.phase='npm-tar-format-reserved-tail'
        if(-not (NpmTarZero $header 500 12)){RefuseNpmTarFormatDiagnostic $header $owner}
      }
      $owner.phase='npm-tar-type'
      $type=[int]$header[156]
      if($type -eq 103){
        $owner.phase='npm-tar-pax-global-position'
        CheckNpmTarFirstCommentPosition $m $headers $metaSeen $startRows $d.physicalRows
        $owner.phase='npm-tar-pax-global-header'
        CheckNpmTarFirstCommentHeader $header
        $owner.phase='npm-tar-pax-global-size';$metaSize=NpmTarOctal $header 124 12
        NeedNodeProof ($metaSize -gt 0 -and $metaSize -le 65536)
        $owner.phase='npm-tar-pax-global-body'
        $meta=[byte[]]::new([int]$metaSize)
        try{
          NeedNodeProof ((NpmTarRead $a $context $meta ([int]$metaSize) $false) -eq $metaSize)
          $pad=[int]((512-($metaSize%512))%512)
          if($pad -gt 0){
            $owner.phase='npm-tar-pax-global-padding'
            NeedNodeProof ((NpmTarRead $a $context $buf $pad $false) -eq $pad -and (NpmTarZero $buf 0 $pad))
          }
          $owner.phase='npm-tar-pax-global-grammar'
          $paxResult='npm-tar-pax-global-'+(ClassifyNpmTarGlobalPax $meta)
        }finally{[Array]::Clear($meta,0,$meta.Length)}
        if($paxResult -ceq 'npm-tar-pax-global-comment-only'){
          $owner.phase='npm-tar-pax-global-comment-count'
          NeedNodeProof (-not $metaSeen -and $d.ignoredCommentMetadataRows -lt $a.owner.npmData.archives.Count)
          # Exact consumer-specific nonempty ASCII comment metadata is inert for
          # named bytes. No GEX/root/path/manifest state is applied.
          $metaSeen=$true;$d.ignoredCommentMetadataRows++;$paxResult=$null
          continue
        }
        break
      }
      # Closed finite extension/type categories; no path or metadata exposed.
      if($type -ne 0 -and $type -ne 48 -and $type -ne 53){
        $owner.phase=switch($type){120{'npm-tar-type-pax-local'}103{'npm-tar-type-pax-global'}76{'npm-tar-type-gnu-longname'}75{'npm-tar-type-gnu-longlink'}49{'npm-tar-type-hardlink'}50{'npm-tar-type-symlink'}default{'npm-tar-type-other'}}
        throw 'npm-tar-refused'
      }
      NeedNodeProof (NpmTarZero $header 157 100)
      $isDir=$type -eq 53
      if($oldGnu){
        $owner.phase='npm-tar-oldgnu-base-name'
        NeedNodeProof ($null -ne $oldGnuName)
        $name=$oldGnuName
      }else{
        $owner.phase='npm-tar-name-field'
        $name=NpmTarAscii $header 0 100 $owner 'name'
        $owner.phase='npm-tar-prefix-field'
        $prefix=NpmTarPrefix $header $owner
        $owner.phase='npm-tar-name-empty'
        NeedNodeProof ($name.Length -gt 0)
        if($prefix -cne ''){$name=$prefix+'/'+$name}
      }
      $owner.phase='npm-tar-size-octal'
      $size=NpmTarOctal $header 124 12 $owner
      $owner.phase='npm-tar-size'
      NeedNodeProof ($size -ge 0 -and $size -le 134217728 -and (-not $isDir -or $size -eq 0))
      $before=@($m.files.Count,$m.dirs.Count,$m.explicitDirs.Count,$m.fold.Count,$m.projection.Count)
      $projected=NpmTarProjectPathDiagnostic $m $name $isDir $size $owner
      if($projected.rootEntry){continue}
      $rel=$projected.relative;$parts=$rel.Split('/')
      if($projected.duplicateDiagnostic){
        $owner.phase='npm-tar-diagnostic-duplicate-path'
        NeedNodeProof (-not $isDir -and $m.files.Count -eq $before[0] -and $m.dirs.Count -eq $before[1] -and
          $m.explicitDirs.Count -eq $before[2] -and $m.fold.Count -eq $before[3] -and $m.projection.Count -eq $before[4] -and
          $headers.ContainsKey($rel) -and $m.files.ContainsKey($rel) -and $m.fold.Contains($rel) -and $rel -cne '')
        $prior=$headers[$rel];$previous=$m.files[$rel];$seen=$m.projection[$rel]
        NeedNodeProof (-not $seen.directory -and [string]::Equals($seen.identity,$rel,[StringComparison]::Ordinal) -and
          [string]::Equals($seen.spelling,$prior.spelling,[StringComparison]::Ordinal) -and
          $projected.sameSpelling -eq [string]::Equals($prior.spelling,$projected.spelling,[StringComparison]::Ordinal) -and
          $prior.size -eq $previous.size -and $previous.sha -cmatch '\A[a-f0-9]{64}\z')
        CheckNpmTarAliasFilePath $prior.header $prior.name $m.rootName $rel $prior.spelling
        CheckNpmTarAliasFilePath $header $name $m.rootName $rel $projected.spelling
        $owner.phase='npm-tar-diagnostic-duplicate-transform'
        $leaf=$parts[-1]
        NeedNodeProof ($leaf -ine '.gitignore' -and $leaf -ine '.npmignore')
        $owner.phase='npm-tar-diagnostic-duplicate-metadata'
        NeedNodeProof ($prior.type -eq $type -and $prior.size -eq $size)
        if($projected.sameSpelling){
          NeedNodeProof ([string]::Equals($prior.name,$name,[StringComparison]::Ordinal) -and (CompareNpmTarAliasExactHeader $prior.header $header))
        }else{
          NeedNodeProof (-not [string]::Equals($prior.name,$name,[StringComparison]::Ordinal) -and (CompareNpmTarAliasMetadata $prior.header $header))
        }
        $owner.phase='npm-tar-diagnostic-duplicate-body'
        $sha=ReadNpmTarMemberDigest $a $context $buf $size $owner
        $owner.phase='npm-tar-diagnostic-duplicate-digest'
        NeedNodeProof ($sha -ceq $previous.sha -and $d.duplicateRows -lt 60000 -and $d.duplicateRows -lt $d.physicalRows)
        $d.duplicateRows++
        if($projected.sameSpelling){$d.sameRawRows++}else{$d.dotAliasRows++}
        # Immutable first row; no projection or manifest insertion or replacement.
        continue
      }
      $owner.phase='npm-tar-path-implied-directory'
      for($i=1;$i -lt $parts.Length;$i++){NpmTarDirectory $m ($parts[0..($i-1)] -join '/') $false}
      $owner.phase='npm-tar-member'
      if($isDir){NpmTarDirectory $m $rel $true;continue}
      NeedNodeProof ($m.fold.Add($rel) -and -not $m.files.ContainsKey($rel))
      $sha=ReadNpmTarMemberDigest $a $context $buf $size $owner
      $m.files.Add($rel,[pscustomobject]@{size=$size;sha=$sha})
      # Only complete accepted first rows; private per-archive bounded clone ledger.
      $owner.phase='npm-tar-header-ledger'
      NeedNodeProof ($headers.Count -lt 30000 -and -not $headers.ContainsKey($rel) -and $name.Length -le 256)
      $headers.Add($rel,[pscustomobject]@{header=[byte[]]$header.Clone();name=$name;spelling=$projected.spelling;type=$type;size=$size})
      NeedNodeProof ($m.files.Count -gt 0 -and $m.files.Count+$m.dirs.Count -le 30000)
    }
    if($null -eq $paxResult){
      NeedNodeProof ($m.files.Count -gt 0 -and $m.files.ContainsKey('package.json') -and $m.projection.Count -eq ($m.files.Count+$m.dirs.Count) -and $headers.Count -eq $m.files.Count)
      $owner.phase='npm-tar-diagnostic-physical-rows'
      $rootRows=if($m.rootSeen){1}else{0}
      $duplicates=$d.duplicateRows-$startDuplicates
      $metadataRows=if($metaSeen){1}else{0}
      NeedNodeProof ($duplicates -ge 0 -and $d.physicalRows-$startRows -eq ($m.files.Count+$m.explicitDirs.Count+$rootRows+$duplicates+$metadataRows))
      $d.uniqueRegularRows+=$m.files.Count;$d.explicitDirectoryRows+=$m.explicitDirs.Count;$d.rootDirectoryRows+=$rootRows
    }
  }finally{
    $priorPhase=$owner.phase;$owner.phase='npm-tar-diagnostic-local-retirement'
    $context.gzip.Dispose();$context.gzip=$null;$archive.stream.Position=0;$headers.Clear();$d.context=$null;$d.pending=$false
    $owner.phase=$priorPhase
  }
  $owner.phase='npm-tar-diagnostic-archive-recheck'
  CheckNpmArchiveRow $archive;BuildInputLive $a
  NeedNodeProof (-not $d.verified -and -not $d.pending -and $null -eq $d.context -and
    -not $archive.handle.IsClosed -and -not $archive.handle.IsInvalid -and $archive.stream.Position -eq 0)
  if($null -ne $paxResult){
    # No GEX applied, no subsequent row or manifest publication.
    $owner.phase=$paxResult
    throw 'npm-tar-global-pax-refused'
  }
  return $m
}
# Diagnostic-only duplicate of the existing held-reader predicates; no new
# file opens, reads, fallback, acceptance or retirement behavior.
function HoldNpmTarDiagnosticFile($owner,[string]$path,[long]$size,[string]$sha,[long]$cap){
  $owner.phase='npm-tar-installed-file-hold-path'
  $item=PlainNodePath $path $false
  $owner.phase='npm-tar-installed-file-hold-named-size'
  NeedNodeProof ($item.Length -eq $size)
  $owner.phase='npm-tar-installed-file-hold-owner'
  $row=[pscustomobject]@{path=$path;size=$size;sha=$sha;stream=$null;handle=$null}
  $owner.held.Add($row) # provisional custody; failure must retain this owner
  $owner.phase='npm-tar-installed-file-hold-open'
  $row.stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $owner.phase='npm-tar-installed-file-hold-handle'
  $row.handle=$row.stream.SafeFileHandle
  NeedNodeProof (-not $row.handle.IsClosed -and -not $row.handle.IsInvalid)
  $owner.phase='npm-tar-installed-file-hold-stream-size'
  NeedNodeProof ($row.stream.Length -eq $size)
  $owner.phase='npm-tar-installed-file-hold-read'
  $actualSha=StreamNodeHash $row.stream $size $cap
  $owner.phase='npm-tar-installed-file-hold-digest'
  NeedNodeProof ($actualSha -ceq $sha)
  $owner.phase='npm-tar-installed-file-hold-reset'
  $row.stream.Position=0;return $row
}
function TestNpmTarDiagnosticDeclaredBin($npm,[string]$packageRel,[string]$relative){
  # On a failed size predicate only, classify a literal locked bin target.
  # Never infer that an actual transform occurred.
  $lockRow=$npm.present[$packageRel]
  if(-not $lockRow.Contains('bin')){return $false}
  foreach($key in $lockRow.bin.Keys){
    if([string]::Equals($lockRow.bin[$key],$relative,[StringComparison]::Ordinal)){return $true}
  }
  return $false
}
function MatchNpmTarPackageDiagnostic($a,[string]$packageRel,$manifest,[bool]$hold){
  $owner=$a.owner;$d=$owner.npmTarData;$npm=$owner.npmData
  NeedNodeProof ($d.diagnosticMode -and -not $d.verified -and $d.physicalComplete)
  NpmPackagePath $packageRel;NeedNodeProof ($npm.present.ContainsKey($packageRel))
  $root=Join-Path $npm.project ($packageRel.Replace('/','\'));$null=PlainNodePath $root $true
  $seenFiles=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $seenDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $pending=[Collections.Generic.Stack[string]]::new();$pending.Push($root)
  while($pending.Count -gt 0){
    BuildInputLive $a;$current=$pending.Pop();$null=PlainNodePath $current $true
    foreach($path in [IO.Directory]::EnumerateFileSystemEntries($current)){
      $owner.phase='npm-tar-installed-path'
      $relative=[IO.Path]::GetRelativePath($root,$path).Replace('\','/');ValidateNodeZipName $relative
      NeedNodeProof ([IO.Path]::GetFullPath($path) -ceq $path -and $path.StartsWith($root+'\',[StringComparison]::Ordinal))
      $i=Get-Item -LiteralPath $path -Force
      NeedNodeProof (-not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.FullName -ceq $path)
      if($relative -ceq 'node_modules'){
        # Only the exact separately admitted direct nested npm container is
        # outside this package's tar; not arbitrary similarly named children.
        NeedNodeProof ($i.PSIsContainer -and -not $manifest.dirs.Contains($relative) -and -not $manifest.files.ContainsKey($relative) -and
          @($npm.present.Keys|Where-Object{$_.StartsWith($packageRel+'/node_modules/',[StringComparison]::Ordinal)}).Count -gt 0)
        continue
      }
      if($i.PSIsContainer){
        $owner.phase='npm-tar-installed-directory'
        NeedNodeProof ($manifest.dirs.Contains($relative) -and $seenDirs.Add($relative));$pending.Push($path)
        if($hold){$d.installedDirs++;NeedNodeProof ($d.installedDirs -le 30000)}
      }else{
        $owner.phase='npm-tar-installed-file-missing'
        if(-not $manifest.files.ContainsKey($relative)){
          if($manifest.dirs.Contains($relative)){$owner.phase='npm-tar-installed-file-missing-kind'}
          elseif($manifest.fold.Contains($relative)){$owner.phase='npm-tar-installed-file-missing-folded'}
          else{
            $slash=$relative.LastIndexOf('/')
            $leaf=$relative.Substring($slash+1)
            if($leaf -ceq '.npmignore'){
              $candidate=$relative.Substring(0,$slash+1)+'.gitignore'
              if($manifest.files.ContainsKey($candidate)){$owner.phase='npm-tar-installed-file-missing-gitignore-candidate'}
            }
          }
          NeedNodeProof $false
        }
        $owner.phase='npm-tar-installed-file-seen'
        NeedNodeProof ($seenFiles.Add($relative))
        $f=$manifest.files[$relative]
        $owner.phase='npm-tar-installed-file-size'
        if($i.Length -ne $f.size){
          if(TestNpmTarDiagnosticDeclaredBin $npm $packageRel $relative){
            if($f.size -gt 0 -and $i.Length -eq ($f.size-1)){$owner.phase='npm-tar-installed-file-size-bin-minus-one'}
            else{$owner.phase='npm-tar-installed-file-size-bin-other'}
          }
          NeedNodeProof $false
        }
        if($hold){
          $owner.phase='npm-tar-installed-file-cap-count'
          NeedNodeProof ($d.installedFiles -lt 60000)
          $owner.phase='npm-tar-installed-file-cap-bytes'
          NeedNodeProof ($d.installedBytes -le 1610612736-$f.size)
          $owner.phase='npm-tar-installed-file-held-duplicate'
          NeedNodeProof (-not $d.heldByPath.ContainsKey($path))
          $d.pending=$true
          $row=HoldNpmTarDiagnosticFile $owner $path $f.size $f.sha 134217728
          $owner.phase='npm-tar-installed-file-held-add'
          $d.heldByPath.Add($path,$row);$d.installedFiles++;$d.installedBytes+=$f.size;$d.pending=$false
        }else{
          $owner.phase='npm-tar-installed-file-held-missing'
          NeedNodeProof ($d.heldByPath.ContainsKey($path));$row=$d.heldByPath[$path]
          $owner.phase='npm-tar-installed-file-held-path'
          NeedNodeProof ($row.path -ceq $path)
          $owner.phase='npm-tar-installed-file-held-digest'
          NeedNodeProof ($row.sha -ceq $f.sha)
          $owner.phase='npm-tar-installed-file-held-size'
          NeedNodeProof ($row.size -eq $f.size)
          $owner.phase='npm-tar-installed-file-held-handle'
          NeedNodeProof (-not $row.handle.IsClosed -and -not $row.handle.IsInvalid)
        }
      }
    }
  }
  $owner.phase='npm-tar-installed-roster'
  NeedNodeProof ($seenFiles.Count -eq $manifest.files.Count -and $seenDirs.Count -eq $manifest.dirs.Count)
}
function ObserveNpmTarNamedDiagnostic($a){
  $owner=$a.owner;$npm=$owner.npmData
  NeedNodeProof ($npm.verified -and -not $npm.pending -and $null -eq $owner.npmTarData -and -not $owner.childPending -and -not $owner.released)
  CheckNpmDataOnly $a $true;BuildInputLive $a
  $d=[pscustomobject]@{diagnosticMode=$true;verified=$false;physicalComplete=$false;currentNamedBytesEquivalent=$false;
    pending=$false;context=$null;decoded=0L;physicalRows=0;installedFiles=0;installedDirs=0;installedBytes=0L;
    duplicateRows=0;dotAliasRows=0;sameRawRows=0;uniqueRegularRows=0;explicitDirectoryRows=0;rootDirectoryRows=0;ignoredCommentMetadataRows=0;oldGnuRows=0;
    manifests=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    heldByPath=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)}
  $owner.npmTarData=$d
  foreach($rel in $npm.present.Keys){
    BuildInputLive $a;$hex=NpmLockSRI $npm.present[$rel]
    NeedNodeProof ($npm.archives.ContainsKey($hex))
    if(-not $d.manifests.ContainsKey($hex)){$d.manifests.Add($hex,(ReadNpmPhysicalTarDiagnostic $a $npm.archives[$hex]))}
  }
  $owner.phase='npm-tar-diagnostic-physical-complete'
  NeedNodeProof (-not $d.verified -and $d.manifests.Count -eq $npm.archives.Count -and -not $d.pending -and $null -eq $d.context -and
    $d.physicalRows -gt 0 -and $d.physicalRows -le 60000 -and $d.duplicateRows -gt 0 -and
    $d.duplicateRows -eq ($d.dotAliasRows+$d.sameRawRows) -and
    $d.ignoredCommentMetadataRows -gt 0 -and $d.ignoredCommentMetadataRows -le $npm.archives.Count -and
    $d.oldGnuRows -gt 0 -and $d.oldGnuRows -le ($d.uniqueRegularRows+$d.explicitDirectoryRows+$d.rootDirectoryRows+$d.duplicateRows) -and
    $d.physicalRows -eq ($d.uniqueRegularRows+$d.explicitDirectoryRows+$d.rootDirectoryRows+$d.duplicateRows+$d.ignoredCommentMetadataRows))
  $d.physicalComplete=$true
  foreach($rel in $npm.present.Keys){
    BuildInputLive $a;$hex=NpmLockSRI $npm.present[$rel]
    NeedNodeProof ($d.manifests.ContainsKey($hex))
    MatchNpmTarPackageDiagnostic $a $rel $d.manifests[$hex] $true
  }
  NeedNodeProof ($d.heldByPath.Count -eq $d.installedFiles -and $d.installedFiles -gt 0)
  CheckNpmTarCurrentNamedDiagnostic $a
  $d.currentNamedBytesEquivalent=$true
}
function CheckNpmTarCurrentNamedDiagnostic($a){
  $owner=$a.owner;$d=$owner.npmTarData;$npm=$owner.npmData
  NeedNodeProof ($null -ne $d -and $d.diagnosticMode -and -not $d.verified -and $d.physicalComplete -and
    -not $d.pending -and $null -eq $d.context -and $d.manifests.Count -eq $npm.archives.Count)
  foreach($rel in $npm.present.Keys){$hex=NpmLockSRI $npm.present[$rel];NeedNodeProof ($d.manifests.ContainsKey($hex));MatchNpmTarPackageDiagnostic $a $rel $d.manifests[$hex] $false}
  NeedNodeProof ($d.heldByPath.Count -eq $d.installedFiles -and $d.installedFiles -gt 0)
  CheckNpmTarContainerRoster $a
}
function CheckNpmTarDataOnly($a){
  $owner=$a.owner;$d=$owner.npmTarData;$npm=$owner.npmData
  NeedNodeProof ($null -ne $d -and $d.verified -and -not $d.pending -and $null -eq $d.context -and $d.manifests.Count -eq $npm.archives.Count)
  foreach($rel in $npm.present.Keys){$hex=NpmLockSRI $npm.present[$rel];NeedNodeProof ($d.manifests.ContainsKey($hex));MatchNpmTarPackage $a $rel $d.manifests[$hex] $false}
  NeedNodeProof ($d.heldByPath.Count -eq $d.installedFiles)
  CheckNpmTarContainerRoster $a
}
