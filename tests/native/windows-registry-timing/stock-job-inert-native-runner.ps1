# Dormant fixed inert-only caller, not a stock build or packaging path.
# Independent exact source/venue review before any active inverse.
param([Parameter(Mandatory=$true)][string]$ExpectedCommit,
      [Parameter(Mandatory=$true)][string]$ExpectedTree,
      [Parameter(Mandatory=$true)][long]$ExpectedRunnerBytes,
      [Parameter(Mandatory=$true)][string]$ExpectedRunnerSHA256)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerStockJobInertApproved=$false
if(-not $ownerStockJobInertApproved){throw 'stock-job-inert-owner-disabled'}
function Need([bool]$ok){if(-not $ok){throw 'stock-job-inert-refused'}}
function RequireExactInertOuterAdmission {
  throw 'stock-job-inert-exact-outer-custody-concurrency-unimplemented'
}
function Park{while($true){Start-Sleep -Seconds 10}}
$until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*1080)
function Live{Need ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until)}
$nodeOwner=$null;$sourceOwner=$null;$inertPending=$false;$phase='context'
function CloseKnown($o){
  if($null -eq $o){return}
  Need (-not $o.childPending)
  foreach($r in $o.held){
    Need ($null -ne $r.stream -and $null -ne $r.handle)
    if(-not $r.handle.IsClosed){Need (-not $r.handle.IsInvalid);$r.stream.Dispose();Need ($r.handle.IsClosed)}
  }
}
function RecheckSources($o){
  foreach($r in $o.held){
    Need ($null -ne $r.stream -and -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $r.size)
    $item=PlainNodePath $r.path $false;Need ($item.Length -eq $r.size)
    $r.stream.Position=0
    Need ((StreamNodeHash $r.stream $r.size 536870912) -ceq $r.sha)
    Need ((Get-FileHash -LiteralPath $r.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $r.sha)
    $r.stream.Position=0
  }
}
function CheckPrivateDir([string]$path){
  $null=PlainNodePath $path $true
  $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User;$sys=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $acl=Get-Acl -LiteralPath $path;$rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  Need ($owner -ne $sys -and $acl.AreAccessRulesProtected -and $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $owner.Value -and $rules.Count -eq 2)
  foreach($principal in @($owner,$sys)){
    $row=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal.Value})
    Need ($row.Count -eq 1 -and -not $row[0].IsInherited -and $row[0].AccessControlType -eq 'Allow' -and
      $row[0].FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl -and
      $row[0].InheritanceFlags -eq ([Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit) -and $row[0].PropagationFlags -eq 'None')
  }
}
function QuoteFixed([string]$arg){
  Need ($arg.Length -le 8192 -and $arg.IndexOf([char]0) -lt 0)
  $builder=[Text.StringBuilder]::new();$null=$builder.Append('"');$slashes=0
  foreach($ch in $arg.ToCharArray()){
    Need ([int]$ch -ge 32 -and [int]$ch -le 126)
    if($ch -eq [char]92){$slashes++;continue}
    if($ch -eq [char]34){$null=$builder.Append([char]92,2*$slashes+1);$null=$builder.Append([char]34)}
    else{$null=$builder.Append([char]92,$slashes);$null=$builder.Append($ch)}
    $slashes=0
  }
  $null=$builder.Append([char]92,2*$slashes);$null=$builder.Append('"')
  return $builder.ToString()
}
function ExpectedPlanSHA([string]$root,[string]$sys,[byte[]]$fixture){
  Need ([BitConverter]::IsLittleEndian -and $sys -cmatch '\A[A-Z]:\\Windows\\System32\z')
  $node=Join-Path $root 'node-proof\node-verified-24.22.0-x64';$exe=Join-Path $node 'node.exe';$scratch=Join-Path $root 'scratch';$win=[IO.Path]::GetDirectoryName($sys)
  $code=[Text.Encoding]::ASCII.GetString($fixture)
  $fixedArgs=@($exe,'--no-warnings','-e',$code);$quoted=@(foreach($arg in $fixedArgs){QuoteFixed $arg})
  $line=$quoted -join ' ';$nul=[char]0
  $envBlock='PATH='+$node+';'+$sys+';'+$win+$nul+'SystemRoot='+$win+$nul+'TEMP='+$scratch+$nul+'TMP='+$scratch+$nul+'WINDIR='+$win+$nul+$nul
  $m=[IO.MemoryStream]::new()
  try{
    $domain=[Text.Encoding]::ASCII.GetBytes('HUB-INERT-PLAN-V1'+$nul);$m.Write($domain,0,$domain.Length)
    foreach($part in @($exe,$scratch,$line,$envBlock)){
      $raw=[Text.Encoding]::ASCII.GetBytes($part);$len=[BitConverter]::GetBytes([int]$raw.Length)
      $m.Write($len,0,$len.Length);$m.Write($raw,0,$raw.Length)
    }
    return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($m.ToArray())).ToLowerInvariant()
  }finally{$m.Dispose()}
}
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_ACTOR -ceq 'brucerry' -and $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and
    $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and
    $env:GITHUB_RUN_ID -cmatch '\A[1-9][0-9]*\z' -and $ExpectedCommit -cmatch '\A[a-f0-9]{40}\z' -and
    $ExpectedCommit -ceq $env:GITHUB_SHA -and $ExpectedCommit -ceq $env:GITHUB_WORKFLOW_SHA -and $ExpectedTree -cmatch '\A[a-f0-9]{40}\z' -and
    $ExpectedRunnerBytes -gt 0 -and $ExpectedRunnerBytes -le 65536 -and $ExpectedRunnerSHA256 -cmatch '\A[a-f0-9]{64}\z' -and
    [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and
    [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq [System.Runtime.InteropServices.Architecture]::X64 -and [IntPtr]::Size -eq 8 -and [UIntPtr]::Size -eq 8)
  # This separately reviewed future caller must establish independent source
  # commit/tree, runner/compiler identity, root directory physical custody,
  # and absence of concurrent ambient process creation before any action.
  $phase='outer-admission';RequireExactInertOuterAdmission
  $testRoot=Join-Path $env:GITHUB_WORKSPACE 'tests\native\windows-registry-timing'
  Need ($PSCommandPath -ceq (Join-Path $testRoot 'stock-job-inert-native-runner.ps1'))
  $pins=@(
    @('node-provenance.ps1',34003,'e91f53fe6ac48dabf3159b2c3e13bae2e185c0cb7cf33eaaa71805e4a7406a9d'),
    @('build-input-admission.ps1',15853,'0a852f8a99030d8da9113ca0a09f2dec1f0a04359da107d6916ac5a272ef7a3e'),
    @('HubStockJobAbi.cs',12442,'573c271334dd332c49c620b80aff760b62532d75e130c57c2f5d17750da1fbaa'),
    @('HubStockJobCommand.cs',7782,'e1441c143b9399a9c9ad65fbf49143fb6f7b4bd749616da1e1b5d475f5ab12ac'),
    @('HubStockJobPureControls.cs',7287,'d6d021be86272f182cb566327e2e15113c3e8ba5161a263b9ca1558989f4ce95'),
    @('HubStockJobNativeCore.cs',19632,'35bdaae8e471b14176df51b7ac46e262fff7669eda6edd3b2bdebba3846f1065'),
    @('HubStockJobInertNativeCaller.cs',9953,'2424958af3d50641a66724d2aa28f68a7d73abc315b105467d2f03d2c4e11ab1'),
    @('stock-job-inert-fixture.js',744,'2063ffa15d6c3a803323fb03d22f5baed555d041a8bd3f259817dc3bb680dd6f')
  )
  $phase='source-library'
  foreach($r in @($pins[0],$pins[1])){
    $p=Join-Path $testRoot $r[0];$i=Get-Item -LiteralPath $p -Force
    Need (-not $i.PSIsContainer -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.Length -eq $r[1])
    $raw=[IO.File]::ReadAllBytes($p);Need ($raw.Length -eq $r[1] -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant() -ceq $r[2])
    . ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($raw)))
  }
  $sourceOwner=NewNodeProvenanceOwner
  foreach($r in $pins){$null=HoldNodeProofFile $sourceOwner (Join-Path $testRoot $r[0]) $r[1] $r[2] $r[1]}
  $null=HoldNodeProofFile $sourceOwner $PSCommandPath $ExpectedRunnerBytes $ExpectedRunnerSHA256 $ExpectedRunnerBytes
  Need ($sourceOwner.held.Count -eq 9);RecheckSources $sourceOwner
  $sourceSet=[Text.StringBuilder]::new();$nul=[char]0;$null=$sourceSet.Append('HUB-INERT-SOURCE-SET-V1'+$nul)
  foreach($r in $pins){$null=$sourceSet.Append($r[0]+$nul+([long]$r[1]).ToString([Globalization.CultureInfo]::InvariantCulture)+$nul+$r[2]+$nul)}
  $null=$sourceSet.Append('stock-job-inert-native-runner.ps1'+$nul+$ExpectedRunnerBytes.ToString([Globalization.CultureInfo]::InvariantCulture)+$nul+$ExpectedRunnerSHA256+$nul)
  $sourceSetSHA=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::ASCII.GetBytes($sourceSet.ToString()))).ToLowerInvariant()
  $phase='compiler'
  $cs=@(foreach($r in $pins){if($r[0].EndsWith('.cs',[StringComparison]::Ordinal)){Join-Path $testRoot $r[0]}})
  Need ($cs.Count -eq 5)
  $cmd=Get-Command Add-Type -CommandType Cmdlet;Need ($cmd.ModuleName -ceq 'Microsoft.PowerShell.Utility')
  Microsoft.PowerShell.Utility\Add-Type -Path $cs -ErrorAction Stop -WarningAction Stop 2>$null 3>$null
  [HubStockJobPureControls]::Run()
  Live;RecheckSources $sourceOwner
  $phase='private-root'
  $null=PlainNodePath $env:RUNNER_TEMP $true
  $root=Join-Path $env:RUNNER_TEMP ('HubStockJobInert-'+$env:GITHUB_RUN_ID+'-1')
  PrivateBuildDir $root
  $nodeProof=Join-Path $root 'node-proof';PrivateBuildDir $nodeProof
  $scratch=Join-Path $root 'scratch';PrivateBuildDir $scratch
  $sys=[Environment]::SystemDirectory
  $nodeOwner=NewNodeProvenanceOwner
  $phase='node-private'
  $toolRoot=Join-Path $nodeProof 'node-verified-24.22.0-x64'
  $verifier=Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'
  $v=PlainNodePath $verifier $false;$verifierSHA=(Get-FileHash -LiteralPath $verifier -Algorithm SHA256).Hash.ToLowerInvariant()
  Live;AdmitNodeBuildTool $nodeOwner $nodeProof $toolRoot 'private' $verifier $verifierSHA $v.Length;Live
  Need ($nodeOwner.admitted -and -not $nodeOwner.childPending -and $nodeOwner.toolRoot -ceq $toolRoot)
  $phase='fixture'
  $fixture=[IO.File]::ReadAllBytes((Join-Path $testRoot 'stock-job-inert-fixture.js'))
  Need ($fixture.Length -eq 744 -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($fixture)).ToLowerInvariant() -ceq '2063ffa15d6c3a803323fb03d22f5baed555d041a8bd3f259817dc3bb680dd6f')
  $planSHA=ExpectedPlanSHA $root $sys $fixture
  # Synchronous exclusively owned callback, called only before any pipe/job
  # acquisition and after complete process-tree and EOF retirement. No child
  # spawn, no external command or concurrent task in the callback.
  $recheck=[Action]{
    Live;RecheckSources $sourceOwner;RecheckNodeBuildTool $nodeOwner
    CheckPrivateDir $root;CheckPrivateDir $nodeProof;CheckPrivateDir $scratch
    Need (@([IO.Directory]::EnumerateFileSystemEntries($scratch)).Count -eq 0)
    Need (@([IO.Directory]::EnumerateFileSystemEntries($root)).Count -eq 2)
    foreach($p in @('node_modules','release','dist','dist-electron')){Need (-not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE $p)))}
    Live
  }
  $phase='native-inert';$inertPending=$true
  $receipt=[HubStockJobAbi]::RunInertDormant($root,$sys,$fixture,$ExpectedCommit,$ExpectedTree,$sourceSetSHA,$recheck,$until)
  # Never release on a questionable receipt, even if a method returned.
  $phase='receipt'
  Need ($null -ne $receipt -and $receipt.Schema -ceq 'hub-stock-job-inert-v1' -and
    $receipt.SourceCommit -ceq $ExpectedCommit -and $receipt.SourceTree -ceq $ExpectedTree -and $receipt.SourceSetSHA256 -ceq $sourceSetSHA -and
    $receipt.FixtureSHA256 -ceq '2063ffa15d6c3a803323fb03d22f5baed555d041a8bd3f259817dc3bb680dd6f' -and
    $receipt.NodeSHA256 -ceq 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c' -and $receipt.PlanSHA256 -ceq $planSHA -and
    $receipt.TotalProcesses -eq 2 -and $receipt.ActiveProcesses -eq 0 -and $receipt.TerminatedProcesses -eq 0 -and
    $receipt.StdoutBytes -eq 65540 -and $receipt.StderrBytes -eq 65540 -and $receipt.AggregateBytes -eq 131080 -and $receipt.PhysicalReadCeiling -eq 131082 -and
    $receipt.StdoutSHA256 -ceq 'cebb927a3ef84255f1c779a9f3f542ee14f336205fa243b9a8c4b6641e4d1480' -and
    $receipt.StderrSHA256 -ceq '4f7a5ea98df57a4733c4bd353b385a03eff168349a1a6a6007025eca62187605' -and
    $receipt.FreshJob -and $receipt.AssignedBeforeResume -and $receipt.SingleResume -and $receipt.DirectExitZero -and
    $receipt.StdoutEOF -and $receipt.StderrEOF -and $receipt.ReadersClosed -and $receipt.KnownHandlesClosed -and $receipt.InputRechecked -and
    $receipt.NativeInertOnly -and -not $receipt.StockQualified -and -not $receipt.ReleaseAcceptance)
  $recheck.Invoke();$inertPending=$false
  $phase='retire';ReleaseNodeBuildTool $nodeOwner;CloseKnown $sourceOwner;Live
  Need ($nodeOwner.released -and -not $nodeOwner.childPending)
  [Console]::WriteLine('HUB_STOCK_JOB_INERT_NATIVE_PROOF_OK processes=2 active=0 terminated=0 streams=exact eof=true retired=true stock=false release=false')
}catch{
  if($phase -ceq 'node-private' -and $null -ne $nodeOwner -and $nodeOwner.phase -cmatch '\A[a-z0-9-]{1,100}\z'){$phase=$nodeOwner.phase}
  [Console]::WriteLine('HUB_STOCK_JOB_INERT_NATIVE_PROOF_REFUSED phase='+$phase)
  if($inertPending -or ($null -ne $nodeOwner -and $nodeOwner.childPending)){Park}
  try{CloseKnown $nodeOwner;CloseKnown $sourceOwner}catch{Park}
  exit 1
}
