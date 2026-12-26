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
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-provenance-keyblock-roster-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
    @('node-provenance.ps1',34518,'126a7b7d4f8f69d145f4c3f0d30a45074bde935c0ea0e5fa83724324bfee76bf'),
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
  # Deliberate proof-only boundary. No worker provider activation or package builder.
  Need ($a.admitted -and -not $a.builderStarted -and -not $a.builderClosed)
  ReleaseNodeBuildTool $a.owner
  Need ($a.owner.released -and -not $a.owner.childPending)
  [Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_OK node_signature=true node_archive=true complete_toolcache=true electron_exact=true stock_cache=true packageBuilt=false runtime=false')
  exit 0
}catch{
  if($null -ne $a){$phase=$a.owner.phase}
  [Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_REFUSED phase='+$phase)
  if($null -ne $a){
    if($a.owner.childPending -or $a.owner.homePending -or $a.owner.ringPending){Park}
    # Only known read-only handles with acknowledged disposal. Preserve private
    # data evidence; no cleanup or continuation after unknown custody.
    try{
      foreach($r in $a.owner.held){
        Need ($null -ne $r.stream -and $null -ne $r.handle)
        if(-not $r.handle.IsClosed){Need (-not $r.handle.IsInvalid);$r.stream.Dispose();Need ($r.handle.IsClosed)}
      }
    }catch{Park}
  }
  exit 1
}
