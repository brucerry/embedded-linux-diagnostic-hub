# Exact conditional data-only provenance preflight. No builder, app, registry or account.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$PSNativeCommandUseErrorActionPreference=$false
$ownerRegistryTimingProvenanceApproved=$true
if(-not $ownerRegistryTimingProvenanceApproved){[Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_DISABLED');exit 1}
function Need([bool]$ok){if(-not $ok){throw 'provenance-refused'}}
function Park{while($true){Start-Sleep -Seconds 10}}
# Pure fixed source-role metadata classifier. No additional file or process IO.
function GetNpmSourceRoleCrlfCandidates{
  $rows=@(
    @(1,322,10718,'8831de13a88a297abe0dc4c9953fa68bffc1f858e6e3161df9bf5eed4368a7ea'),
    @(2,1034,33119,'6c62d0afd091ad34f1236c468924b7cc9d789ffd925e52408f5ea28875df418f'),
    @(3,526,17535,'8dfbacbc0f7289665efef10cc3cd07cd0b4722abc110eeb7a53b34bc54153436'),
    @(4,88,2835,'17d5e29267c8ee308c7869662c92109b40a0a27730974fe48a646248f572e601'),
    @(5,23,831,'0a8954a06b19dd4ddbe73f3c36bfe2d94928d4b665b1e690b014f6c1bdc46f5c'),
    @(6,373,15031,'6c3a6632f03bba618cd20ef5e43f157cadee9e4fd2ba69c00cf74e92f3bce986'),
    @(7,89,2750,'10be530370ec8776dad6fa8ebc49910f2b196f8368181af08ed1590b83a7caa0'),
    @(8,2,56,'3ce7cba6f5128dd5f54c98b6a5036b0f850496878cc2e21044b675fe3c594e3e'),
    @(9,12,419,'d97a2b1a2170d6094625956d6ad5ba5d5edfce26bc3787c51447c9737b6afc2d'),
    @(10,72,3063,'a039e99fff29fa35a5f329ee293a197af39cead94d65cbd9790a0e2501173ffe'),
    @(11,113,3874,'d283d0baf0200bbb23afcbb956a63163c0d73ae67bf31e1dc5647bfa0c5ab6fc'),
    @(12,255,6952,'2c075846e81dba93d811714fd4058733554869923a9c547b861b85ed1c97574e'),
    @(13,259,6856,'d5b859b88af16e893fbc2d28819db601a8543b241f8c80459f70898be2777c12'),
    @(14,2711,94431,'6b5b2a453284d60a99c3a6d84bb7db548ac25aea001abea6a3692bafcdd8252f'),
    @(15,138,4989,'7bfa03db762f1c0f98ef317082db423a9947ccc881cf36aa635ca5fdd5619e16'),
    @(16,2023,81616,'9d92e2d4f25d60ac3c94b88487a2b49df1df27e768cf7e6c0eb1037cedfd3616'),
    @(17,519,18310,'2ccfb7ff753e5cf5301029868952ffad3d8f8e13f6abaa444faa4e4a706761d4'),
    @(18,931,37345,'55c7246186909a0b37aafc2025a67fc4f27f82fa0aae2010cf9baa81b1ab12c4'),
    @(19,57,1496,'275224c1263dede4f6751b933ec440ab557b364197dc68ce7305c2f7f91e9f52'),
    @(20,99,2889,'8b88c29ed63376298cd30145f84bd90ab740fec1520a621bf89b2728f5a13cf6'),
    @(21,80,2036,'f5f5f5c08f8480bb5b734a5ab5fa8de623cfd577527e2c25a0b891650f59cf10'),
    @(22,298,8137,'95c2b5f991679a566e2492169bb26a584b49fd1c61f5d173becc5f09dbdf923f'),
    @(23,63,3200,'83eb0daab4f9156e153292f263952eef9bf5386af8dc7b8f2d2c3a57a96ba45a'),
    @(24,87,3534,'0043163442a18c24b20eb24a76b3ddc3f112659693c2115026283d613e6b9c23'),
    @(25,347,14441,'3b32cadfb060ef0e5edffe79d70bcfff902725c272b13de8a9749ac94cd770c8'),
    @(26,654,25260,'9516e7bc2266aad5307b81d5cd2d3e0c1cb6cdd8187d6b352277a1a785ada7da'),
    @(27,135,4529,'24a949d86f43f66fe0dbc2fd177765787a9e1511a610ed6f5c8c29dc64e77237'),
    @(28,4,102757,'15a5346068f288e7a319d1a9bea8a492598c5170602e2234b63afcec3d518bcc'),
    @(29,6,279,'bc8edb93b1878cf69d5338be92a67b6d28726d8f954790f258a3898ecab9c64a'),
    @(30,86,2315,'5ea7f66b8afaeb7d1dc00eb80ba7cf4a9dea3c46670dfd0208c78c72318e7552'),
    @(31,16,632,'c60ea0332bdfa351cd156b636e263c0c6b22dfde396aa68142aec10a02a05af9')
  )
  $d=[Collections.Generic.Dictionary[int,object]]::new()
  foreach($r in $rows){$d.Add([int]$r[0],[pscustomobject]@{lf=[int]$r[1];size=[long]$r[2];sha=[string]$r[3]})}
  return ,$d
}
function CheckNpmSourceRoleExpected($pins,$alts){
  NeedNodeProof ($pins.Count -eq 31 -and $alts.Count -eq 31)
  $ord=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  for($i=0;$i -lt 31;$i++){
    $p=$pins[$i];NeedNodeProof ($p.Count -eq 3 -and $p[0] -is [string] -and
      $p[0].StartsWith('node_modules/npm/',[StringComparison]::Ordinal) -and $p[1] -gt 0 -and $p[1] -le 1048576 -and
      $p[2] -cmatch '\A[a-f0-9]{64}\z' -and $ord.Add($p[0]) -and $fold.Add($p[0]))
    ValidateNodeZipName $p[0]
    $n=$i+1
    NeedNodeProof ($alts.ContainsKey($n))
    $alt=$alts[$n];NeedNodeProof ($alt.lf -gt 0 -and $alt.size -eq ($p[1]+$alt.lf) -and
      $alt.size -le 1048576 -and $alt.sha -cmatch '\A[a-f0-9]{64}\z' -and $alt.sha -cne $p[2])
  }
}
function ClassifyNpmSourceRoleMetadata($manifest,$fold,$p,$alt){
  $rel=$p[0]
  if(-not $manifest.files.ContainsKey($rel)){
    if($manifest.dirs.Contains($rel)){return 'kind'}
    if($fold.Contains($rel)){return 'fold'}
    $parts=$rel.Split('/')
    for($i=1;$i -lt $parts.Length;$i++){
      $parent=$parts[0..($i-1)] -join '/'
      if(-not $manifest.dirs.Contains($parent)){
        if($manifest.files.ContainsKey($parent)){return 'parent-kind'}
        if($fold.Contains($parent)){return 'parent-fold'}
        return 'parent-missing'
      }
    }
    return 'missing'
  }
  $f=$manifest.files[$rel]
  NeedNodeProof ($f.size -ge 0 -and $f.size -le 134217728 -and $f.sha -cmatch '\A[a-f0-9]{64}\z' -and $fold.Contains($rel))
  if($f.size -eq $p[1] -and $f.sha -ceq $p[2]){return 'exact'}
  # Reviewed hypothetical CRLF identity only; no normalization or admission.
  if($null -ne $alt -and $f.size -eq $alt.size -and $f.sha -ceq $alt.sha){return 'crlf-candidate'}
  if($f.size -ne $p[1]){return 'size'}
  return 'digest'
}
function GetNpmSourceRoleMetadataVector($manifest){
  $pins=GetNpmRenameOptionPins;$alts=GetNpmSourceRoleCrlfCandidates
  CheckNpmSourceRoleExpected $pins $alts
  $fold=NewNpmRenameFoldedManifest $manifest
  $vector=[Collections.Generic.List[string]]::new();$exact=0;$crlf=0;$other=0
  for($i=0;$i -lt 31;$i++){
    $alt=$null;if($alts.ContainsKey($i+1)){$alt=$alts[$i+1]}
    $c=ClassifyNpmSourceRoleMetadata $manifest $fold $pins[$i] $alt
    NeedNodeProof ($c -cmatch '\A(?:exact|crlf-candidate|kind|fold|parent-kind|parent-fold|parent-missing|missing|size|digest)\z')
    $vector.Add($c)
    if($c -ceq 'exact'){$exact++}elseif($c -ceq 'crlf-candidate'){$crlf++}else{$other++}
  }
  NeedNodeProof ($vector.Count -eq 31 -and $exact+$crlf+$other -eq 31)
  return [pscustomobject]@{vector=($vector -join ',');exact=$exact;crlf=$crlf;other=$other}
}
function CheckNpmSourceRoleAuditStage($a,[bool]$retired){
  $owner=$a.owner
  NeedNodeProof ($owner.signatureOnlyVerified -and $owner.admitted -and $owner.released -eq $retired -and
    -not $owner.childPending -and -not $owner.homePending -and -not $owner.ringPending -and -not $owner.materializePending -and
    -not $a.admitted -and -not $a.builderStarted -and -not $a.builderClosed -and
    $null -eq $a.nodePath -and $null -eq $a.npm -and $null -eq $a.local -and $null -eq $a.roam -and $null -eq $a.temp -and
    $null -eq $a.usercfg -and $null -eq $a.globalcfg -and $null -eq $a.npmCache -and $null -eq $a.cachePath -and $null -eq $a.archive -and
    $null -eq $owner.electronData -and $null -eq $owner.npmData -and $null -eq $owner.npmTarData)
}
$a=$null;$phase='context';$releasePending=$false
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-provenance-node-option-role-crlf-metadata-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
  $a.owner.phase='node-option-role-live-recheck';RecheckNodeBuildTool $a.owner;BuildInputLive $a
  CheckNpmSourceRoleAuditStage $a $false
  $a.owner.phase='node-option-role-metadata'
  $audit=GetNpmSourceRoleMetadataVector $a.owner.manifest
  Need ($audit.exact -ge 0 -and $audit.crlf -ge 0 -and $audit.other -ge 0 -and $audit.exact+$audit.crlf+$audit.other -eq 31)
  CheckNpmSourceRoleAuditStage $a $false;BuildInputLive $a
  $a.owner.phase='node-option-role-release';$releasePending=$true
  ReleaseNodeBuildTool $a.owner
  Need ($a.owner.released)
  foreach($r in $a.owner.held){Need ($null -ne $r.handle -and $r.handle.IsClosed)}
  $releasePending=$false;BuildInputLive $a
  foreach($facts in $a.owner.materializeFacts.Values){CheckNodePrivateFacts $a.owner $facts}
  Need (-not (Test-Path -LiteralPath (Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64')))
  CheckNpmSourceRoleAuditStage $a $true
  $a.owner.phase='node-option-role-final'
  Need ($audit.vector -cmatch '\A(?:exact|crlf-candidate|kind|fold|parent-kind|parent-fold|parent-missing|missing|size|digest)(?:,(?:exact|crlf-candidate|kind|fold|parent-kind|parent-fold|parent-missing|missing|size|digest)){30}\z')
  $cats=$audit.vector.Split(',')
  Need (@($cats|Where-Object{$_ -ceq 'exact'}).Count -eq $audit.exact -and
    @($cats|Where-Object{$_ -ceq 'crlf-candidate'}).Count -eq $audit.crlf -and
    @($cats|Where-Object{$_ -cne 'exact' -and $_ -cne 'crlf-candidate'}).Count -eq $audit.other)
  [Console]::WriteLine('HUB_REGISTRY_TIMING_NODE_OPTION_ROLE_METADATA_COMPLETE metadataComplete=true roles=31 exact='+$audit.exact+' crlfCandidate='+$audit.crlf+' other='+$audit.other+' vector='+$audit.vector+' sourceOptionAdmitted=false nodeExecuted=false npmExecuted=false electronFetched=false registry=false qualified=false codeAdmission=false release=false')
  if($audit.exact -eq 31){exit 0}
  exit 1
}catch{
  if($null -ne $a){$phase=$a.owner.phase}
  if($null -ne $a){
    if($releasePending -or $a.owner.childPending -or $a.owner.homePending -or $a.owner.ringPending -or $a.owner.materializePending -or
      $null -ne $a.owner.electronData -or $null -ne $a.owner.npmData -or $null -ne $a.owner.npmTarData){
      [Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_REFUSED phase=held-retirement')
      Park
    }
    # Same known read-only retirement: never continue or emit a role vector on uncertainty.
    try{
      foreach($r in $a.owner.held){
        Need ($null -ne $r.stream -and $null -ne $r.handle)
        if(-not $r.handle.IsClosed){Need (-not $r.handle.IsInvalid);$r.stream.Dispose();Need ($r.handle.IsClosed)}
      }
    }catch{
      [Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_REFUSED phase=held-retirement')
      Park
    }
  }
  if($phase -cnotmatch '\A[a-z0-9-]{1,100}\z'){$phase='unknown'}
  [Console]::WriteLine('HUB_REGISTRY_TIMING_BUILD_INPUTS_REFUSED phase='+$phase)
  exit 1
}
