# Exact conditional data-only provenance preflight. No builder, app, registry or account.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerRegistryTimingProvenanceApproved=$true
if(-not $ownerRegistryTimingProvenanceApproved){[Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'provenance-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
$a=$null;$phase='context'
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-provenance-clear-shas-phases-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and
    $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and $env:GITHUB_RUN_ID -cmatch '\A[1-9][0-9]*\z' -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-registry-timing-provenance.yml@'+$env:GITHUB_REF) -and
    (Get-Location).Path -ceq $env:GITHUB_WORKSPACE)
  $ev=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  Need ($ev.created -is [bool] -and $ev.created -and $ev.deleted -is [bool] -and -not $ev.deleted -and $ev.before -ceq ('0'*40) -and
    $ev.after -ceq $env:GITHUB_SHA -and $ev.ref -ceq $env:GITHUB_REF -and $ev.repository.id -eq 1405501450 -and $ev.repository.full_name -ceq $env:GITHUB_REPOSITORY)
  $phase='source'
  $pins=@(
    @('node-provenance.ps1',37273,'bac6bf2af626fda1cafa4768029ea3bea8d66805a5c744639f3053fbb320cde1'),
    @('electron-provenance.ps1',6166,'9aabf0ef3cb2abce78b31131d94c2876c768d29281968c63e760bfcaec79c394'),
    @('build-input-admission.ps1',12074,'105a08d66271148090e9f6c6068de1f08ccfffac06ae61a2d6296cd21c18924d')
  )
  foreach($r in $pins){
    $p=Join-Path $PSScriptRoot $r[0];$item=Get-Item -LiteralPath $p -Force
    Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.Length -eq $r[1])
    $raw=[IO.File]::ReadAllBytes($p);Need ($raw.Length -eq $r[1] -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant() -ceq $r[2])
    . ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($raw)))
  }
  $root=Join-Path $env:RUNNER_TEMP ('HubRegistryTimingProvenance-'+$env:GITHUB_RUN_ID+'-1')
  $a=NewRegistryTimingBuildAdmission $root
  AdmitRegistryTimingBuildInputs $a
  # The exact signature-only diagnostic must stop in AdmitNodeBuildTool.
  throw 'signature-only-returned'
}catch{
  $signatureOnly=$false
  if($null -ne $a){
    $phase=$a.owner.phase
    $signatureOnly=($phase -ceq 'node-signature-only-verified' -and $a.owner.signatureOnlyVerified -and
      -not $a.owner.admitted -and -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and
      -not $a.owner.childPending -and -not $a.owner.homePending -and -not $a.owner.ringPending)
  }
  if(-not $signatureOnly){[Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_REFUSED phase='+$phase)}
  if($null -ne $a){
    if($a.owner.childPending -or $a.owner.homePending -or $a.owner.ringPending){Park}
    # Only known read-only handles with acknowledged disposal. Preserve private
    # data evidence; no cleanup or continuation after unknown custody.
    try{
      if($signatureOnly){
        $nodeProof=Join-Path $a.root 'node-proof'
        $expected=@((Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'),(Join-Path $nodeProof 'node-release-keyring.kbx'),
          (Join-Path $nodeProof 'SHASUMS256.txt.asc'),(Join-Path $nodeProof 'gpg-home\selected-release.gpg'),(Join-Path $nodeProof 'SHASUMS256.verified.txt'))
        Need ($a.owner.held.Count -eq $expected.Count)
        for($i=0;$i -lt $expected.Count;$i++){
          $r=$a.owner.held[$i]
          Need ($r.path -ceq $expected[$i] -and $null -ne $r.stream -and $null -ne $r.handle -and
            -not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $r.size)
          $named=PlainNodePath $r.path $false;Need ($named.Length -eq $r.size)
          $r.stream.Position=0;Need ((StreamNodeHash $r.stream $r.size 536870912) -ceq $r.sha);$r.stream.Position=0
          Need ((Get-FileHash -LiteralPath $r.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $r.sha)
          $named=PlainNodePath $r.path $false;Need ($named.Length -eq $r.size)
        }
      }
      foreach($r in $a.owner.held){
        Need ($null -ne $r.stream -and $null -ne $r.handle)
        if(-not $r.handle.IsClosed){Need (-not $r.handle.IsInvalid);$r.stream.Dispose();Need ($r.handle.IsClosed)}
      }
    }catch{Park}
  }
  if($signatureOnly){[Console]::WriteLine('HUB_REGISTRY_TIMING_SIGNATURE_ONLY_OK node_signature=true node_archive=false toolcache=false electron=false packageBuilt=false runtime=false');exit 0}
  exit 1
}
