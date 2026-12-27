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
# Separate fixed signed-Windows artifact representation, diagnostic only.
# No source text rewriting, mixed representation or literal gate fallback.
function GetNpmSignedWindowsRenameOptionPins{
  $literal=GetNpmRenameOptionPins;$alternates=GetNpmSourceRoleCrlfCandidates
  CheckNpmSourceRoleExpected $literal $alternates
  $rows=[Collections.Generic.List[object]]::new()
  for($i=0;$i -lt 31;$i++){
    $p=$literal[$i];$alt=$alternates[$i+1]
    $rows.Add(@($p[0],$alt.size,$alt.sha))
  }
  NeedNodeProof ($rows.Count -eq 31)
  return ,$rows.ToArray()
}
function CheckNpmSignedWindowsRenameManifest($manifest,[string]$archiveSha){
  NeedNodeProof ($archiveSha -ceq 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3')
  $v=GetNpmSourceRoleMetadataVector $manifest
  NeedNodeProof ($v.exact -eq 0 -and $v.crlf -eq 31 -and $v.other -eq 0 -and $v.vector -ceq ((@('crlf-candidate')*31) -join ','))
}
function CheckNpmSignedWindowsRenameOptionSource($a,[bool]$post){
  $owner=$a.owner;$manifest=$owner.manifest
  $stage=if($post){'post'}else{'pre'}
  $prefix='npm-rename-signed-crlf-'+$stage+'-'
  $owner.phase=$prefix+'source-roster'
  NeedNodeProof ($owner.admitted -and $owner.signatureOnlyVerified -and -not $owner.released -and -not $owner.childPending -and
    $null -ne $owner.materializeFacts -and -not $owner.materializePending)
  $owner.phase=$prefix+'archive'
  $archivePath=Join-Path (Join-Path $a.root 'node-proof') 'node-v24.22.0-win-x64.zip'
  $archiveRows=@($owner.held|Where-Object{$_.path -ceq $archivePath})
  NeedNodeProof ($archiveRows.Count -eq 1 -and $archiveRows[0].size -gt 0 -and $archiveRows[0].size -le 67108864 -and
    $null -ne $archiveRows[0].stream -and $null -ne $archiveRows[0].handle -and -not $archiveRows[0].handle.IsClosed -and -not $archiveRows[0].handle.IsInvalid -and
    $archiveRows[0].stream.Length -eq $archiveRows[0].size)
  CheckNpmSignedWindowsRenameManifest $manifest $archiveRows[0].sha
  $fold=NewNpmRenameFoldedManifest $manifest
  $root=Join-Path $owner.toolRoot 'node_modules\npm'
  NeedNodeProof ($owner.materializeFacts.ContainsKey($root));CheckNodePrivateFacts $owner $owner.materializeFacts[$root]
  $owner.phase=$prefix+'source-resolution'
  foreach($route in @(
    @('node_modules/npm/lib/npm.js','@npmcli/config'),
    @('node_modules/npm/lib/commands/ci.js','@npmcli/arborist'),
    @('node_modules/npm/node_modules/@npmcli/arborist/lib/arborist/reify.js','pacote'),
    @('node_modules/npm/node_modules/pacote/lib/fetcher.js','tar')
  )){CheckNpmRenameCjsRoute $manifest $fold $route[0] $route[1]}
  $definitions='node_modules/npm/node_modules/@npmcli/config/lib/definitions'
  NeedNodeProof ($manifest.dirs.Contains($definitions) -and -not $fold.Contains($definitions+'/package.json'))
  foreach($suffix in @('.js','.json','.node')){NeedNodeProof (-not $fold.Contains($definitions+$suffix))}
  $owner.phase=$prefix+'source-pin'
  $pins=GetNpmSignedWindowsRenameOptionPins;NeedNodeProof ($pins.Count -eq 31)
  $ordinal=0
  foreach($p in $pins){
    $ordinal++;$owner.phase=$prefix+'source-pin-'+$ordinal
    BuildInputLive $a;$rel=$p[0];NeedNodeProof ($manifest.files.ContainsKey($rel))
    $f=$manifest.files[$rel];NeedNodeProof ($f.size -eq $p[1] -and $f.sha -ceq $p[2])
    $path=Join-Path $owner.toolRoot ($rel.Replace('/','\'))
    NeedNodeProof ($path.StartsWith($root+'\',[StringComparison]::Ordinal) -and $owner.materializeFacts.ContainsKey($path))
    $row=GetNpmRenameHeldRow $owner $path $p[1] $p[2];$facts=$owner.materializeFacts[$path]
    NeedNodeProof (-not $facts.dir -and (NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($row.stream)) $owner.materializeSid $false) -ceq $facts.acl)
    CheckNodePrivateFacts $owner $facts
  }
  $owner.phase=$prefix+'builtin'
  $category=GetNpmRenameBuiltinCategory $manifest $fold
  if($category -ceq 'unsupported'){$owner.phase=$prefix+'builtin-unpinned';NeedNodeProof $false}
  NeedNodeProof ($category -ceq 'absent' -or $category -ceq 'empty')
  $builtinMatches=0;$count=0
  foreach($member in [IO.Directory]::EnumerateFileSystemEntries($root)){
    $count++;NeedNodeProof ($count -le 256)
    if([string]::Equals([IO.Path]::GetFileName($member),'npmrc',[StringComparison]::OrdinalIgnoreCase)){
      NeedNodeProof ([IO.Path]::GetFileName($member) -ceq 'npmrc');$builtinMatches++
    }
  }
  if($category -ceq 'empty'){
    NeedNodeProof ($builtinMatches -eq 1)
    $path=Join-Path $root 'npmrc';NeedNodeProof ($owner.materializeFacts.ContainsKey($path))
    $row=GetNpmRenameHeldRow $owner $path 0 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    $facts=$owner.materializeFacts[$path]
    NeedNodeProof (-not $facts.dir -and (NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($row.stream)) $owner.materializeSid $false) -ceq $facts.acl)
    CheckNodePrivateFacts $owner $facts
  }else{NeedNodeProof ($builtinMatches -eq 0)}
  CheckNodePrivateFacts $owner $owner.materializeFacts[$root]
  return $category
}
function ObserveNpmSignedWindowsRenameDataOnly($a){
  $owner=$a.owner
  NeedNodeProof ($owner.admitted -and $owner.signatureOnlyVerified -and -not $owner.released -and -not $owner.childPending -and
    $null -eq $owner.npmData -and $owner.electronData.verified -and -not $owner.electronData.pending)
  RecheckNodeBuildTool $owner;CheckRegistryTimingElectronZipData $owner $true;BuildInputLive $a
  $owner.phase='npm-data-root'
  $project=Join-Path $a.root 'npm-project'
  $d=[pscustomobject]@{pending=$true;verified=$false;project=$project;dirFacts=[Collections.Generic.List[object]]::new();sourceFacts=[Collections.Generic.List[object]]::new();
    metadata=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    archives=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    present=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);writer=$null;handle=$null;
    configFacts=[Collections.Generic.List[object]]::new();renameOptionsPre=$false;renameOptionsPost=$false;renameInvocationBound=$false;renameBuiltin=$null}
  $owner.npmData=$d
  $a.nodePath=Join-Path $owner.toolRoot 'node.exe';$a.npm=Join-Path $owner.toolRoot 'node_modules\npm\bin\npm-cli.js'
  foreach($p in @($a.nodePath,$a.npm)){NeedNodeProof (@($owner.held|Where-Object{$_.path -ceq $p -and -not $_.handle.IsClosed -and -not $_.handle.IsInvalid}).Count -eq 1)}
  $a.local=Join-Path $a.root 'local-appdata';$a.roam=Join-Path $a.root 'roaming-appdata';$a.temp=Join-Path $a.root 'temp';$a.npmCache=Join-Path $a.root 'npm-cache'
  foreach($dir in @($project,$a.local,$a.roam,$a.temp,$a.npmCache)){
    PrivateBuildDir $dir;$d.dirFacts.Add((NodePrivateNamedFacts $dir $owner.materializeSid $true))
  }
  $a.usercfg=Join-Path $a.root 'user.npmrc';$a.globalcfg=Join-Path $a.root 'global.npmrc'
  # New documented diagnostic fixture only: explicit protected zero-byte
  # project/user/global configs created once and held across npm retirement.
  $projectConfig=Join-Path $project '.npmrc'
  $sid=[Security.Principal.SecurityIdentifier]::new($owner.materializeSid)
  $system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  foreach($p in @($a.usercfg,$a.globalcfg,$projectConfig)){
    $owner.phase='npm-rename-config-create'
    NeedNodeProof (-not (Test-Path -LiteralPath $p))
    $sec=[Security.AccessControl.FileSecurity]::new();$sec.SetOwner($sid);$sec.SetAccessRuleProtection($true,$false)
    foreach($principal in @($sid,$system)){$sec.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'FullControl','Allow'))}
    $rights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ReadPermissions
    $d.writer=[IO.FileSystemAclExtensions]::Create([IO.FileInfo]::new($p),[IO.FileMode]::CreateNew,$rights,[IO.FileShare]::None,65536,[IO.FileOptions]::None,$sec)
    $d.handle=$d.writer.SafeFileHandle
    NeedNodeProof (-not $d.handle.IsClosed -and -not $d.handle.IsInvalid -and $d.writer.Length -eq 0)
    $acl=NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($d.writer)) $owner.materializeSid $false
    $d.writer.Dispose();NeedNodeProof ($d.handle.IsClosed);$d.writer=$null;$d.handle=$null
    $facts=NodePrivateNamedFacts $p $owner.materializeSid $false
    NeedNodeProof ($facts.size -eq 0 -and $facts.acl -ceq $acl)
    $row=HoldNodeProofFile $owner $p 0 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' 0
    NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($row.stream)) $owner.materializeSid $false) -ceq $facts.acl)
    CheckNodePrivateFacts $owner $facts;$d.configFacts.Add($facts)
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
  NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $project 'node_modules')))
  $owner.phase='npm-rename-signed-crlf-pre-config';CheckNpmRenameConfigs $a $false
  $d.renameBuiltin=CheckNpmSignedWindowsRenameOptionSource $a $false
  $d.renameOptionsPre=$true
  $owner.phase='npm-data-ci'
  RunAdmittedRenameBuildNode $a (GetNpmRenameFixedArgs $a $project) $false $project
  $owner.phase='npm-rename-signed-crlf-post-config';CheckNpmRenameConfigs $a $false
  NeedNodeProof ($d.renameInvocationBound -and (CheckNpmSignedWindowsRenameOptionSource $a $true) -ceq $d.renameBuiltin)
  $d.renameOptionsPost=$true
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
  NeedNodeProof ($d.renameOptionsPre -and $d.renameInvocationBound -and $d.renameOptionsPost)
  $d.verified=$true;CheckNpmDataOnly $a $true
  RecheckNodeBuildTool $owner;CheckRegistryTimingElectronZipData $owner $true;BuildInputLive $a
}
$a=$null;$phase='context';$releasePending=$false
try{
  Need ($env:GITHUB_REPOSITORY -ceq 'brucerry/embedded-linux-diagnostic-hub' -and $env:GITHUB_REPOSITORY_ID -ceq '1405501450' -and
    $env:GITHUB_REF -ceq 'refs/heads/ci/v060-windows-registry-timing-provenance-npm-tar-signed-crlf-rename-tree-guard-20261227' -and $env:GITHUB_ACTOR -ceq 'brucerry' -and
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
  ObserveNpmSignedWindowsRenameDataOnly $a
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
  [Console]::WriteLine('HUB_REGISTRY_TIMING_NPM_TAR_DOCUMENTED_RENAME_DIAGNOSTIC_COMPLETE physicalComplete=true currentNamedBytesEquivalent=false documentedTransformCompleteMatch=true signedWindowsSourceRepresentation=true literalSourceOptionAdmitted=false physicalRows='+$d.physicalRows+' duplicateRows='+$d.duplicateRows+' dotAliasRows='+$d.dotAliasRows+' sameRawRows='+$d.sameRawRows+' uniqueRegularRows='+$d.uniqueRegularRows+' explicitDirectoryRows='+$d.explicitDirectoryRows+' rootDirectoryRows='+$d.rootDirectoryRows+' ignoredCommentMetadataRows='+$d.ignoredCommentMetadataRows+' oldGnuRows='+$d.oldGnuRows+' installedFiles='+$d.installedFiles+' mappedFileRows='+$d.mappedFileRows+' unchangedFileRows='+($d.installedFiles-$d.mappedFileRows)+' fileUniqueness=false qualified=false codeAdmission=false release=false')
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
