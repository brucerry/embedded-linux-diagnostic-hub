# Exact conditional data-only provenance preflight. No builder, app, registry or account.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerRegistryTimingProvenanceApproved=$true
if(-not $ownerRegistryTimingProvenanceApproved){[Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'provenance-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
$a=$null;$phase='context';$releasePending=$false
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-provenance-npm-tar-documented-rename-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
    @('node-provenance.ps1',46896,'dbe60618fd8498e52a1467da285c9e5b1532beb95cbb23cc3ecdf57b7f0c9552'),
    @('electron-provenance.ps1',15907,'37e710ba7f68faae6201349a52d04736f05894e262b9177363db8943131f0e4b'),
    @('build-input-admission.ps1',150417,'258b7422e958024eec5b462b9901091fdaaab350f850d71622f58749ec8c2609')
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
  Need ($a.owner.phase -ceq 'node-data-only-verified' -and $a.owner.signatureOnlyVerified -and
    $a.owner.admitted -and -not $a.owner.released -and -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and
    -not $a.owner.childPending -and -not $a.owner.homePending -and -not $a.owner.ringPending -and -not $a.owner.materializePending -and
    $null -eq $a.nodePath -and $null -eq $a.npm -and $null -eq $a.cachePath -and $null -eq $a.archive)
  $a.owner.phase='node-data-only-roster'
  $nodeProof=Join-Path $a.root 'node-proof'
  $toolRoot=Join-Path $nodeProof 'node-verified-24.22.0-x64'
  Need ($a.owner.toolRoot -ceq $toolRoot -and $null -ne $a.owner.manifest -and $a.owner.manifest.files.Count -gt 1 -and
    -not (Test-Path -LiteralPath (Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64')) -and
    $null -ne $a.owner.materializeFacts -and $a.owner.materializeFacts.Count -eq ($a.owner.manifest.files.Count+$a.owner.manifest.dirs.Count+2))
  $expected=@((Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'),(Join-Path $nodeProof 'node-release-keyring.kbx'),
    (Join-Path $nodeProof 'SHASUMS256.txt.asc'),(Join-Path $nodeProof 'gpg-home\selected-release.gpg'),(Join-Path $nodeProof 'SHASUMS256.verified.txt'),
    (Join-Path $nodeProof 'node-v24.22.0-win-x64.zip'))
  Need ($a.owner.held.Count -eq ($expected.Count+$a.owner.manifest.files.Count))
  for($i=0;$i -lt $expected.Count;$i++){Need ($a.owner.held[$i].path -ceq $expected[$i])}
  Need ($a.owner.held[5].sha -ceq 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3')
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  for($i=$expected.Count;$i -lt $a.owner.held.Count;$i++){
    $row=$a.owner.held[$i];$rel=[IO.Path]::GetRelativePath($toolRoot,$row.path).Replace('\','/')
    ValidateNodeZipName $rel
    Need ($a.owner.manifest.files.ContainsKey($rel) -and $seen.Add($rel) -and $row.path -ceq (Join-Path $toolRoot ($rel.Replace('/','\'))))
    $f=$a.owner.manifest.files[$rel];Need ($row.size -eq $f.size -and $row.sha -ceq $f.sha)
  }
  Need ($seen.Count -eq $a.owner.manifest.files.Count)
  foreach($facts in $a.owner.materializeFacts.Values){CheckNodePrivateFacts $a.owner $facts}
  $a.owner.phase='node-data-only-before-electron';RecheckNodeBuildTool $a.owner;BuildInputLive $a
  $nodeRows=$a.owner.held.Count
  ObserveRegistryTimingElectronZipData $a.owner $a.root
  $a.owner.phase='electron-data-only-roster';BuildInputLive $a
  Need ($a.owner.held.Count -eq $nodeRows+1 -and [object]::ReferenceEquals($a.owner.held[$nodeRows],$a.owner.electronData.row) -and
    -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and -not $a.owner.childPending)
  CheckRegistryTimingElectronZipData $a.owner $true
  $a.owner.phase='npm-data-only-start';BuildInputLive $a
  $beforeNpmRows=$a.owner.held.Count
  ObserveNpmRenameDataOnly $a
  $a.owner.phase='npm-data-only-retire';BuildInputLive $a
  Need ($a.owner.held.Count -eq $beforeNpmRows+5 -and $a.owner.npmData.renameOptionsPre -and $a.owner.npmData.renameInvocationBound -and $a.owner.npmData.renameOptionsPost -and $a.owner.npmData.verified -and -not $a.owner.npmData.pending -and
    -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and -not $a.owner.childPending)
  $beforeTarRows=$a.owner.held.Count
  ObserveNpmTarDocumentedRenameDiagnostic $a
  $a.owner.phase='npm-tar-diagnostic-retire';BuildInputLive $a
  $d=$a.owner.npmTarData
  Need ($a.owner.held.Count -eq $beforeTarRows+$d.installedFiles -and $d.diagnosticMode -and -not $d.verified -and
    $d.physicalComplete -and $d.renameDiagnosticMode -and -not $d.currentNamedBytesEquivalent -and $d.documentedTransformCompleteMatch -and -not $d.pending -and $null -eq $d.context -and
    -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and -not $a.owner.childPending)
  CheckNpmTarCurrentDocumentedRenameDiagnostic $a;CheckNpmDataOnly $a $true;CheckRegistryTimingElectronZipData $a.owner $true
  RecheckNodeBuildTool $a.owner;BuildInputLive $a
  CheckNpmTarCurrentDocumentedRenameDiagnostic $a
  $a.owner.phase='npm-rename-option-final-held';CheckNpmRenameConfigs $a $false
  ReleaseNpmDataOnly $a
  $a.owner.phase='node-data-only-release';BuildInputLive $a
  $releasePending=$true
  ReleaseNodeBuildTool $a.owner
  Need ($a.owner.released)
  foreach($r in $a.owner.held){Need ($null -ne $r.handle -and $r.handle.IsClosed)}
  $releasePending=$false;BuildInputLive $a
  foreach($facts in $a.owner.materializeFacts.Values){CheckNodePrivateFacts $a.owner $facts}
  Need (-not (Test-Path -LiteralPath (Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64')))
  CheckRegistryTimingElectronZipData $a.owner $false
  CheckNpmDataOnly $a $false
  $a.owner.phase='npm-rename-config-retired';CheckNpmRenameConfigs $a $true
  $a.owner.phase='npm-tar-diagnostic-final'
  Need ($d.diagnosticMode -and -not $d.verified -and $d.physicalComplete -and $d.renameDiagnosticMode -and -not $d.currentNamedBytesEquivalent -and $d.documentedTransformCompleteMatch -and
    $d.physicalRows -gt 0 -and $d.physicalRows -le 60000 -and $d.duplicateRows -gt 0 -and $d.duplicateRows -eq ($d.dotAliasRows+$d.sameRawRows) -and
    $d.mappedFileRows -gt 0 -and $d.mappedFileRows -eq $d.expectedMappedFileRows -and $d.mappedFileRows -le $d.installedFiles -and
    $a.owner.npmData.renameOptionsPre -and $a.owner.npmData.renameInvocationBound -and $a.owner.npmData.renameOptionsPost -and
    $d.ignoredCommentMetadataRows -gt 0 -and $d.ignoredCommentMetadataRows -le $a.owner.npmData.archives.Count -and
    $d.oldGnuRows -gt 0 -and $d.oldGnuRows -le ($d.uniqueRegularRows+$d.explicitDirectoryRows+$d.rootDirectoryRows+$d.duplicateRows) -and
    $d.physicalRows -eq ($d.uniqueRegularRows+$d.explicitDirectoryRows+$d.rootDirectoryRows+$d.duplicateRows+$d.ignoredCommentMetadataRows) -and
    -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and -not $a.owner.childPending -and $a.owner.released)
  [Console]::WriteLine('HUB_REGISTRY_TIMING_NPM_TAR_DOCUMENTED_RENAME_DIAGNOSTIC_COMPLETE physicalComplete=true currentNamedBytesEquivalent=false documentedTransformCompleteMatch=true physicalRows='+$d.physicalRows+' duplicateRows='+$d.duplicateRows+' dotAliasRows='+$d.dotAliasRows+' sameRawRows='+$d.sameRawRows+' uniqueRegularRows='+$d.uniqueRegularRows+' explicitDirectoryRows='+$d.explicitDirectoryRows+' rootDirectoryRows='+$d.rootDirectoryRows+' ignoredCommentMetadataRows='+$d.ignoredCommentMetadataRows+' oldGnuRows='+$d.oldGnuRows+' installedFiles='+$d.installedFiles+' mappedFileRows='+$d.mappedFileRows+' unchangedFileRows='+($d.installedFiles-$d.mappedFileRows)+' fileUniqueness=false qualified=false codeAdmission=false release=false')
  # Distinct diagnostic job result only, never normal TAR admission.
  exit 0
}catch{
  if($null -ne $a){$phase=$a.owner.phase}
  $diagnosticRefusal=$null -ne $a -and $null -ne $a.owner.npmTarData -and $a.owner.npmTarData.diagnosticMode
  if(-not $diagnosticRefusal){[Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_REFUSED phase='+$phase)}
  if($null -ne $a){
    if($releasePending -or $a.owner.childPending -or $a.owner.homePending -or $a.owner.ringPending -or $a.owner.materializePending -or ($null -ne $a.owner.electronData -and $a.owner.electronData.pending) -or ($null -ne $a.owner.npmData -and $a.owner.npmData.pending) -or ($null -ne $a.owner.npmTarData -and $a.owner.npmTarData.pending)){
      if($diagnosticRefusal){[Console]::WriteLine('HUB_REGISTRY_TIMING_NPM_TAR_DOCUMENTED_RENAME_DIAGNOSTIC_REFUSED phase=held-retirement physicalComplete=false currentNamedBytesEquivalent=false documentedTransformCompleteMatch=false qualified=false codeAdmission=false release=false')}
      Park
    }
    # Only known read-only handles with acknowledged disposal. Preserve private
    # data evidence; no cleanup or continuation after unknown custody.
    try{
      if($null -ne $a.owner.npmData){
        foreach($r in $a.owner.npmData.archives.Values){
          Need ($null -ne $r.stream -and $null -ne $r.handle)
          if(-not $r.handle.IsClosed){Need (-not $r.handle.IsInvalid);$r.stream.Dispose();Need ($r.handle.IsClosed)}
        }
      }
      foreach($r in $a.owner.held){
        Need ($null -ne $r.stream -and $null -ne $r.handle)
        if(-not $r.handle.IsClosed){Need (-not $r.handle.IsInvalid);$r.stream.Dispose();Need ($r.handle.IsClosed)}
      }
    }catch{
      if($diagnosticRefusal){[Console]::WriteLine('HUB_REGISTRY_TIMING_NPM_TAR_DOCUMENTED_RENAME_DIAGNOSTIC_REFUSED phase=held-retirement physicalComplete=false currentNamedBytesEquivalent=false documentedTransformCompleteMatch=false qualified=false codeAdmission=false release=false')}
      Park
    }
  }
  if($diagnosticRefusal){
    if($phase -cnotmatch '\A[a-z0-9-]{1,100}\z'){$phase='unknown'}
    $physical=if($a.owner.npmTarData.physicalComplete -is [bool] -and $a.owner.npmTarData.physicalComplete){'true'}else{'false'}
    [Console]::WriteLine('HUB_REGISTRY_TIMING_NPM_TAR_DOCUMENTED_RENAME_DIAGNOSTIC_REFUSED phase='+$phase+' physicalComplete='+$physical+' currentNamedBytesEquivalent=false documentedTransformCompleteMatch=false qualified=false codeAdmission=false release=false')
  }
  exit 1
}
