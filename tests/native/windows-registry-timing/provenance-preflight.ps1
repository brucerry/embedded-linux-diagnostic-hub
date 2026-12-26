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
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-provenance-electron-builder-imports-20261226' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
    @('node-provenance.ps1',30792,'0bea1656166504919ac5e332c615813f82ce82981a85138deca165dba118be4f'),
    @('electron-provenance.ps1',6694,'957a128ab1536ba57f16866e662c8f360a68d554f4f3ca694f0bfdd7ce698d8e'),
    @('build-input-admission.ps1',14910,'68ea88eb482e3dd62c950caae8cfe6e6f6d7e8cbd98e338155bc6586a2fdbcd8')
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
    if($a.owner.childPending){Park}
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
