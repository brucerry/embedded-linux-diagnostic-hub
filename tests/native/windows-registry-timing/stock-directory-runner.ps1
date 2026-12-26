# Dormant frozen-product stock --dir build diagnostic, no setup/worker/runtime.
# Fresh same-job provenance admission only; prior CI receipt not live custody.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerStockDirectoryApproved=$false
if(-not $ownerStockDirectoryApproved){[Console]::WriteLine('HUB_STOCK_DIRECTORY_DORMANT');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'stock-directory-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
# HOLD: these fixed local functions must be implemented and reviewed as exact
# source before activation. No bypass through data-only receipt or caller args.
function AdmitStockDirectorySource([string]$workspace,[string]$commit){throw 'stock-source-custody-unimplemented'}
function RecheckStockDirectorySource($source){throw 'stock-source-custody-unimplemented'}
function RunStockDirectoryAdmittedChild($a,[string[]]$argv,[bool]$metadata){throw 'stock-build-process-tree-custody-unimplemented'}
function PrepareStockDirectoryInspector($source,$a){throw 'stock-inspector-selection-unimplemented'}
function AdmitStockDirectoryPackagePostimage($source,$a){throw 'stock-package-custody-unimplemented'}
function RecheckStockDirectoryPackagePostimage($package,$inspection){throw 'stock-package-custody-unimplemented'}
function ReleaseStockDirectoryProof($source,$package){throw 'stock-source-package-custody-unimplemented'}
$a=$null;$source=$null;$package=$null;$phase='context'
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-stock-directory-dormant-20261226' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
    $env:GITHUB_EVENT_NAME -ceq 'push' -and $env:GITHUB_RUN_ATTEMPT -ceq '1' -and $env:RUNNER_ENVIRONMENT -ceq 'github-hosted' -and
    $env:RUNNER_OS -ceq 'Windows' -and $env:RUNNER_ARCH -ceq 'X64' -and $env:GITHUB_SHA -cmatch '\A[a-f0-9]{40}\z' -and
    $env:GITHUB_WORKFLOW_SHA -ceq $env:GITHUB_SHA -and $env:GITHUB_RUN_ID -cmatch '\A[1-9][0-9]*\z' -and
    $env:GITHUB_WORKFLOW_REF -ceq ($env:GITHUB_REPOSITORY+'/.github/workflows/v060-windows-registry-timing-stock-directory.yml@'+$env:GITHUB_REF) -and
    (Get-Location).Path -ceq $env:GITHUB_WORKSPACE)
  $event=Get-Content -LiteralPath $env:GITHUB_EVENT_PATH -Raw|ConvertFrom-Json
  Need ($event.created -is [bool] -and $event.created -and $event.deleted -is [bool] -and -not $event.deleted -and $event.before -ceq ('0'*40) -and
    $event.after -ceq $env:GITHUB_SHA -and $event.ref -ceq $env:GITHUB_REF -and $event.repository.id -eq 1405501450 -and $event.repository.full_name -ceq $env:GITHUB_REPOSITORY -and
    $event.repository.private -is [bool] -and -not $event.repository.private)
  $phase='source-libraries'
  $pins=@(
    @('node-provenance.ps1',33731,'bdefd6d0413a0e013365c645c892a6d49c6332e32dc63db7a7a1a0595d950ddd'),
    @('electron-provenance.ps1',6694,'957a128ab1536ba57f16866e662c8f360a68d554f4f3ca694f0bfdd7ce698d8e'),
    @('build-input-admission.ps1',15853,'0a852f8a99030d8da9113ca0a09f2dec1f0a04359da107d6916ac5a272ef7a3e'))
  foreach($pin in $pins){
    $file=Join-Path $PSScriptRoot $pin[0];$item=Get-Item -LiteralPath $file -Force
    Need (-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.Length -eq $pin[1])
    $raw=[IO.File]::ReadAllBytes($file);Need ($raw.Length -eq $pin[1] -and [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant() -ceq $pin[2])
    . ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($raw)))
  }
  $phase='source-custody'
  $source=AdmitStockDirectorySource $env:GITHUB_WORKSPACE $env:GITHUB_SHA
  Need ($null -ne $source -and $source.admitted -is [bool] -and $source.admitted -and -not $source.released -and
    $source.commit -ceq $env:GITHUB_SHA -and $source.tree -cmatch '\A[a-f0-9]{40}\z' -and $source.workspace -ceq $env:GITHUB_WORKSPACE)
  RecheckStockDirectorySource $source
  foreach($rel in @('electron\registry-timing-private.ts','electron-builder.env','node_modules','release','dist','dist-electron')){
    Need (-not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE $rel)))
  }
  $phase='fresh-inputs';$root=Join-Path $env:RUNNER_TEMP ('HubRegistryTimingStockDirectory-'+$env:GITHUB_RUN_ID+'-1')
  $a=NewRegistryTimingBuildAdmission $root
  AdmitRegistryTimingBuildInputs $a
  Need ($a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and $a.owner.admitted -and -not $a.owner.released -and -not $a.owner.childPending)
  RecheckNodeBuildTool $a.owner;BuildInputLive $a;RecheckStockDirectorySource $source
  foreach($rel in @('electron\registry-timing-private.ts','electron-builder.env','release','dist','dist-electron')){
    Need (-not (Test-Path -LiteralPath (Join-Path $env:GITHUB_WORKSPACE $rel)))
  }
  # The stock frozen product has no derivative provider. Do not invoke the
  # existing private-provider BuildStockRegistryTimingPayload boundary.
  $a.builderStarted=$true
  $a.owner.phase='stock-directory-build'
  RunStockDirectoryAdmittedChild $a @($a.npm,'run','build') $false
  $a.owner.phase='stock-directory-package'
  RunStockDirectoryAdmittedChild $a @('scripts/package-windows-portable.mjs','--dir') $false
  $a.owner.phase='stock-directory-cache-recheck'
  $verified=RunStockDirectoryAdmittedChild $a @('--import','tsx','tests/native/windows-registry-timing/electron-cache-entry.mts','verify',$a.cachePath) $true
  $v=$verified|ConvertFrom-Json -AsHashtable
  Need ($v.Count -eq 6 -and $v.cachePath -ceq $a.cachePath -and $v.sha256 -ceq $a.archive.sha256 -and $v.bytes -eq $a.archive.bytes -and
    $v.nestedGetter -ceq '3.1.0' -and $v.cacheValidated -is [bool] -and $v.cacheValidated -and $v.productRuntime -is [bool] -and -not $v.productRuntime)
  RecheckNodeBuildTool $a.owner;BuildInputLive $a;RecheckStockDirectorySource $source;$a.builderClosed=$true
  Need ($a.builderStarted -and $a.builderClosed -and -not $a.owner.childPending)
  $a.owner.phase='stock-directory-inspector-selection'
  $inspector=PrepareStockDirectoryInspector $source $a
  Need ($null -ne $inspector -and $inspector.sourceCommit -ceq $source.commit -and $inspector.sourceTree -ceq $source.tree -and
    $inspector.dormantSHA256 -ceq '97da13648069e981a2b5fb3252e5c9e87aedb77ff8dd344f3b3339568898a1ee' -and $inspector.activeSHA256 -cmatch '\A[a-f0-9]{64}\z' -and
    $inspector.activeSHA256 -cne $inspector.dormantSHA256)
  # PrepareStockDirectoryInspector must independently validate exact two literal
  # activation changes, exact held private source/cwd and admitted Node, and
  # scoped TypeScript noEmit via the reviewed bounded build child.
  $a.owner.phase='stock-directory-package-custody'
  $package=AdmitStockDirectoryPackagePostimage $source $a
  Need ($null -ne $package -and $package.admitted -is [bool] -and $package.admitted -and -not $package.released)
  $a.owner.phase='stock-directory-inspection'
  $metadata=RunStockDirectoryAdmittedChild $a @('--import','tsx',$inspector.path) $true
  $inspection=$metadata|ConvertFrom-Json -AsHashtable
  Need ($inspection.Count -eq 14 -and $inspection.schema -ceq 'hub-stock-directory-inspection-v1' -and
    $inspection.sourceCommit -ceq $source.commit -and $inspection.sourceTree -ceq $source.tree -and $inspection.version -ceq '0.6.0' -and
    $inspection.payloadFiles -gt 0 -and $inspection.payloadFiles -le 20000 -and $inspection.payloadBytes -gt 0 -and $inspection.payloadBytes -le 2147483648 -and
    $inspection.inMemoryManifestBytes -gt 0 -and $inspection.inMemoryManifestBytes -le 4194304 -and $inspection.inMemoryManifestSHA256 -cmatch '\A[a-f0-9]{64}\z' -and
    $inspection.stockBundlesMatch -is [bool] -and $inspection.stockBundlesMatch -and
    $inspection.descriptorWritten -is [bool] -and -not $inspection.descriptorWritten -and
    $inspection.installerBuilt -is [bool] -and -not $inspection.installerBuilt -and
    $inspection.workerStarted -is [bool] -and -not $inspection.workerStarted -and
    $inspection.runtimeExecuted -is [bool] -and -not $inspection.runtimeExecuted -and
    $inspection.releaseAcceptance -is [bool] -and -not $inspection.releaseAcceptance)
  $a.owner.phase='stock-directory-postimage'
  RecheckStockDirectoryPackagePostimage $package $inspection
  RecheckStockDirectorySource $source;RecheckNodeBuildTool $a.owner;BuildInputLive $a
  Need (-not $a.owner.childPending -and $a.builderClosed)
  ReleaseStockDirectoryProof $source $package
  Need ($source.released -is [bool] -and $source.released -and $package.released -is [bool] -and $package.released)
  ReleaseNodeBuildTool $a.owner
  Need ($a.owner.released -and -not $a.owner.childPending)
  [Console]::WriteLine('HUB_STOCK_DIRECTORY_BUILD_INPUTS_OK node=true electron=true stock_directory=true bundle_match=true inventory=true descriptor=false installer=false worker=false runtime=false release=false')
  exit 0
}catch{
  if($null -ne $a){$phase=$a.owner.phase}
  [Console]::WriteLine('HUB_STOCK_DIRECTORY_BUILD_REFUSED phase='+$phase)
  # No generic cleanup or process termination after unknown custody.
  if($null -ne $source -or $null -ne $package -or $null -ne $a){Park}
  exit 1
}
