# Pure synthetic parser controls. No signed file, network, Node or product effects.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
function Need([bool]$ok){if(-not $ok){throw 'control-refused'}}
function Refuse($fn){$caught=$false;try{& $fn|Out-Null}catch{$caught=$true};Need $caught}
try{
  $raw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'node-provenance.ps1')))
  $tok=$null;$err=$null;$ast=[System.Management.Automation.Language.Parser]::ParseInput($raw,[ref]$tok,[ref]$err);Need ($err.Count -eq 0)
  $names=@('NeedNodeProof','HashNodeBytes','NodeKeyboxResource','ClassifyNodeSignatureNonzero','ParseNodeSignatureStatus','ParseNodeShas','ValidateNodeZipName')
  $defs=[Collections.Generic.List[string]]::new()
  foreach($name in $names){
    $found=@($ast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$defs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($defs -join "`n")))
  $buildRaw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'build-input-admission.ps1')))
  $buildTok=$null;$buildErr=$null;$buildAst=[System.Management.Automation.Language.Parser]::ParseInput($buildRaw,[ref]$buildTok,[ref]$buildErr);Need ($buildErr.Count -eq 0)
  $failureDefs=@($buildAst.FindAll({param($x)$x -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -ceq 'ResolveElectronCacheFailure'},$false))
  Need ($failureDefs.Count -eq 1);. ([scriptblock]::Create($failureDefs[0].Extent.Text))
  $marker=[Text.Encoding]::UTF8.GetBytes('HUB_ELECTRON_CACHE_RESOLVE_REFUSED phase=stock-cache-path')
  Need ((ResolveElectronCacheFailure $marker $marker.Length) -ceq 'child-refused-stock-cache-path')
  $marker=[Text.Encoding]::UTF8.GetBytes('HUB_ELECTRON_CACHE_RESOLVE_REFUSED phase=builder-source-import-bindings')
  Need ((ResolveElectronCacheFailure $marker $marker.Length) -ceq 'child-refused-builder-source-import-bindings')
  $marker=[Text.Encoding]::UTF8.GetBytes('HUB_ELECTRON_CACHE_RESOLVE_REFUSED phase=private-path')
  Need ((ResolveElectronCacheFailure $marker $marker.Length) -ceq 'child-exit-unknown')
  $marker=[Text.Encoding]::UTF8.GetBytes("HUB_ELECTRON_CACHE_RESOLVE_REFUSED phase=entry`n")
  Need ((ResolveElectronCacheFailure $marker $marker.Length) -ceq 'child-exit-unknown')
  Need ((ResolveElectronCacheFailure ([byte[]](255)) 1) -ceq 'child-exit-unknown')
  # Lexical only; no paths created and no verifier launched.
  $syntheticRoot='C:\hub resource control';$syntheticKey='C:\hub resource control\node-release-keyring.kbx'
  Need ((NodeKeyboxResource $syntheticRoot $syntheticKey) -ceq 'gnupg-kbx:./node-release-keyring.kbx')
  Refuse {NodeKeyboxResource $syntheticRoot 'D:\hub resource control\node-release-keyring.kbx'}
  Refuse {NodeKeyboxResource $syntheticRoot 'C:\hub resource control\other.kbx'}
  Refuse {NodeKeyboxResource $syntheticRoot 'C:\hub resource control\..\node-release-keyring.kbx'}
  Refuse {NodeKeyboxResource 'relative' $syntheticKey}
  $fp='C82FA3AE1CBEDC6BE46B9360C43CEC45C17AB93C'
  $good=("[GNUPG:] NEWSIG`n[GNUPG:] KEY_CONSIDERED "+$fp+" 0`n[GNUPG:] SIG_ID synthetic 2026-10-14 1791980000`n[GNUPG:] GOODSIG C43CEC45C17AB93C Richard Lau`n[GNUPG:] VALIDSIG "+$fp+" 2026-10-14 1791980000 0 4 0 1 8 01 "+$fp+"`n")
  ParseNodeSignatureStatus $good
  $owner=[pscustomobject]@{phase='initial'}
  ParseNodeSignatureStatus $good $owner;Need ($owner.phase -ceq 'node-signature-status-count')
  Refuse {ParseNodeSignatureStatus ($good.Replace(' 1 8 01 ',' 1 2 01 ')) $owner};Need ($owner.phase -ceq 'node-signature-status-validsig-algorithm')
  Refuse {ParseNodeSignatureStatus ($good.Replace('VALIDSIG '+$fp,'VALIDSIG '+('A'*40))) $owner};Need ($owner.phase -ceq 'node-signature-status-validsig-issuer')
  Refuse {ParseNodeSignatureStatus ($good+"[GNUPG:] BADSIG signer`n") $owner};Need ($owner.phase -ceq 'node-signature-status-unexpected')
  Refuse {ParseNodeSignatureStatus ($good.TrimEnd("`n")) $owner};Need ($owner.phase -ceq 'node-signature-status-frame')
  Refuse {ParseNodeSignatureStatus ($good.Replace(' 1 8 01 ',' 1 2 01 '))}
  Refuse {ParseNodeSignatureStatus ($good.Replace($fp,('A'*40)))}
  Refuse {ParseNodeSignatureStatus ($good+"[GNUPG:] BADSIG signer`n")}
  Refuse {ParseNodeSignatureStatus ($good+$good)}
  Refuse {ParseNodeSignatureStatus ($good.Replace('GOODSIG','ERRSIG'))}
  Refuse {ParseNodeSignatureStatus ($good.TrimEnd("`n"))}
  $missing="[GNUPG:] NEWSIG`n[GNUPG:] ERRSIG synthetic`n[GNUPG:] NO_PUBKEY synthetic`n"
  Need ((ClassifyNodeSignatureNonzero $missing '') -ceq 'tag-no-pubkey')
  Need ((ClassifyNodeSignatureNonzero $missing "gpgv: keyblock resource 'private': sample`n") -ceq 'keyblock-resource-no-pubkey')
  Need ((ClassifyNodeSignatureNonzero $missing "gpgv: invalid key resource URL 'private'`n") -ceq 'key-resource-url-no-pubkey')
  Need ((ClassifyNodeSignatureNonzero '' "gpgv: can't open 'private': sample`n") -ceq 'stderr-file-open')
  Need ((ClassifyNodeSignatureNonzero "[GNUPG:] BADARMOR`n" '') -ceq 'tag-badarmor')
  Need ((ClassifyNodeSignatureNonzero ($missing+"[GNUPG:] BADSIG synthetic`n") '') -ceq 'mixed-known-s11000000-e0000')
  Need ((ClassifyNodeSignatureNonzero $missing "gpgv: invalid key resource URL 'private'`ngpgv: keyblock resource 'private': sample`n") -ceq 'mixed-known-s10000000-e1100')
  Need ((ClassifyNodeSignatureNonzero "[GNUPG:] NODATA synthetic`n" "gpgv: can't open 'private': sample`ngpgv: verify signatures failed: sample`n") -ceq 'mixed-known-s00000100-e0011')
  Need ((ClassifyNodeSignatureNonzero '' "gpgv: invalid key resource URL 'private'`ngpgv: can't open 'private': sample`ngpgv: verify signatures failed: sample`n") -ceq 'mixed-known-s00000000-e1011')
  Need ((ClassifyNodeSignatureNonzero '' "gpgv: can't open 'private': sample`ngpgv: verify signatures failed: sample`n") -ceq 'stderr-file-open')
  Need ((ClassifyNodeSignatureNonzero '[GNUPG:] NO_PUBKEY synthetic' '') -ceq 'status-frame-unknown')
  Need ((ClassifyNodeSignatureNonzero "[GNUPG:] SECRET synthetic`n" '') -ceq 'status-tag-unknown')
  Need ((ClassifyNodeSignatureNonzero '' 'unknown raw text') -ceq 'status-empty')
  Need ((ClassifyNodeSignatureNonzero $good '') -ceq 'unclassified')
  Need ((ClassifyNodeSignatureNonzero ('x'*16385) '') -ceq 'bounded-output-unknown')
  $shas=("f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3  node-v24.22.0-win-x64.zip`n"+
    "bde54a359b563133baa3338f02d2b0d54e7d9cc7d3a9ef6b33ee72936c12ed2a  node-v24.22.0-win-x64.7z`n"+
    "ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c  win-x64/node.exe`n")
  ParseNodeShas $shas
  ParseNodeShas $shas $owner;Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  ParseNodeShas ($shas.Replace("`n","`r`n")) $owner;Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  $extra=(@(1..31|ForEach-Object{('a'*64)+'  synthetic/item'+$_+'.zip'}) -join "`n")+"`n"
  ParseNodeShas ($extra+$shas) $owner;Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  # Exact 34 public checksums from the official .txt and .asc body, normalized
  # solely for the narrow no-final-LF proof control; not signature evidence.
  $officialRows=@(
    'cbb1d625fbfa61b23fd4a949ea41c9b08bb7905fbc75403bb11d4bcca73a5566  node-v24.22.0-aix-ppc64.tar.gz',
    '3161e384f52d95e80bbc85c7ec6fe675528790647b7a3ec71e6ea6d53ce66b29  node-v24.22.0-arm64.msi',
    '6a9724d9b50a5f22b4816cded441b5a8d9ddae546191a5e5b7efa5a5e2ee26d5  node-v24.22.0-darwin-arm64.tar.gz',
    '75ddfb875bbd868ebe57536f4442225f54dd10f6d2178dd439de869a5c648dc3  node-v24.22.0-darwin-arm64.tar.xz',
    '495e3f273c645f3c4677d438304cdfc701729ea5dec5728f5c8e76a2dece4b91  node-v24.22.0-darwin-x64.tar.gz',
    'b890d687983ddc811641f6739c3ce99d2912c58f9e44b68aa25944037b425305  node-v24.22.0-darwin-x64.tar.xz',
    '00e9f08b9057f9f5428387a5ffd496e53f274565b40b144b7ba876700755352a  node-v24.22.0-headers.tar.gz',
    '23485102f0159fe0aa9a485840f35ce59300a765542b71af1ecdb1f2272ef4f8  node-v24.22.0-headers.tar.xz',
    'b7e7991d5407815adfa74a2a9cd4db683552c8ce32ff4a295c22e972849c3f5d  node-v24.22.0-linux-arm64.tar.gz',
    'fef00bb4d36e1c50104a9775a10359beee98f162b4104dd12472c75065c6a143  node-v24.22.0-linux-arm64.tar.xz',
    '8cba7bbf689a9b58a65e5811146ea8d01e49d07e71f7b8462e4f6ffcd7d2e7fd  node-v24.22.0-linux-ppc64le.tar.gz',
    'edfc950d84a74b4fb4fedc8d2a569976682f6bbbf182961a4e916b7aad856013  node-v24.22.0-linux-ppc64le.tar.xz',
    '5901718f551ffaa76e2509f2d612d5be16fa89cddfbe2d601325c10e27f2d2b6  node-v24.22.0-linux-s390x.tar.gz',
    'ee3a16f7700188d62cd87b50fde39f8cbd8ab82f25611114e5ed6ef00d914431  node-v24.22.0-linux-s390x.tar.xz',
    'a95a0faf28d6f7c493036f0559d6d32b7b8c79aa06e415b12782f96946844484  node-v24.22.0-linux-x64-musl.tar.gz',
    'a8d2897df6cd50beb83b34f958b2ca32628389225b41841f2b157d83d317a867  node-v24.22.0-linux-x64-musl.tar.xz',
    '28ea0a438de9a13bd7891fd758eee6c7819ee8af5442dfd8d45bd65e56d4228c  node-v24.22.0-linux-x64.tar.gz',
    'cc2f601cee82d9a5a233302fe307abc600727035fd7d2c3a3571755989e95008  node-v24.22.0-linux-x64.tar.xz',
    '905ddb9b5cd66fc537cdeb149fafbe526b95915781a588be96632c01a106bfa5  node-v24.22.0.pkg',
    '9010e34b40beb69ee5eb8c0ee22e08da6a6c7bff16c6f8be7904638970a66c91  node-v24.22.0.tar.gz',
    '41f97cff2c666f1f8293dc5f85c65e8dd605c16b43fd9febd49ede32ee1e0329  node-v24.22.0.tar.xz',
    '43f6bca62fb4a8c2377d4b99dd212f613d95b04c6a0b9013440880197a6eee1d  node-v24.22.0-win-arm64.7z',
    '3a5c209a5bc59e65b3bc0fa13ed5e166a26bd3d55332847f498b76b037408d61  node-v24.22.0-win-arm64.zip',
    'bde54a359b563133baa3338f02d2b0d54e7d9cc7d3a9ef6b33ee72936c12ed2a  node-v24.22.0-win-x64.7z',
    'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3  node-v24.22.0-win-x64.zip',
    '97ebad47ad35da4b59182a5fbe9fad2b1a1836f1042b4833ff5b4b9571175088  node-v24.22.0-x64.msi',
    'df4b0e71e4e4d022bf8582fbe75f6061feb9c4a111a86f3fec6300d24b6fe5e0  win-arm64/node.exe',
    '2c0c3215d59c09d7c136da4949696dae121a299e9bdfc64cd9130a58610af63d  win-arm64/node.lib',
    '8b2980b4de5b7e1de222ca08e2247653364d93009a1b0139f4dbe0c1d9e23a82  win-arm64/node_pdb.7z',
    'ddf11b66f879396e3c8977e5503c3e2db13c8fd8bcc88509dc787d298a39c8ba  win-arm64/node_pdb.zip',
    'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c  win-x64/node.exe',
    'a0a84aa03917b578d286010b7521837e9ff1136ffb2e4a406c14316c33fd06f7  win-x64/node.lib',
    'd214942d0afd485966667969cf1b57598389aa86cc018608a083bb8fb4a5850b  win-x64/node_pdb.7z',
    '60bf42213661a8b42328e93b08585ee8f55f9f47c94a1d71650c5978fcd034bd  win-x64/node_pdb.zip'
  )
  $officialNoLF=$officialRows -join "`n"
  Need ($officialNoLF.Length -eq 3170 -and (HashNodeBytes ([Text.UTF8Encoding]::new($false,$true).GetBytes($officialNoLF))) -ceq 'fc3c15fef58026a7ff5193053fabc2f37fb92bc32e5e505d38d4fcd3e86e4b85')
  ParseNodeShas $officialNoLF $owner;Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  ParseNodeShas ($officialNoLF.Replace("`n","`r`n")) $owner;Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  ParseNodeShas ($officialNoLF+"`n") $owner;Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  Refuse {ParseNodeShas ($officialNoLF.Substring(0,$officialNoLF.Length-1)) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-content')
  Refuse {ParseNodeShas ($officialNoLF.Replace('win-x64/node_pdb.zip','win-x64/node_pdb.zi')) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-content')
  Refuse {ParseNodeShas ($officialNoLF.Replace('60bf42213661a8b42328e93b08585ee8f55f9f47c94a1d71650c5978fcd034bd',('0'*64))) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-content')
  Refuse {ParseNodeShas ($officialNoLF.Replace('node-v24.22.0-arm64.msi','node-v24.22.0-other.msi')) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-content')
  Refuse {ParseNodeShas ($officialRows[1..33] -join "`n") $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-count')
  Refuse {ParseNodeShas ($officialNoLF+"`r") $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-content')
  Refuse {ParseNodeShas (($extra+$shas).TrimEnd("`n")) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-content')
  Refuse {ParseNodeShas "synthetic`n" $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-count')
  Refuse {ParseNodeShas ($shas.TrimEnd("`n")) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail-nolf-count')
  Refuse {ParseNodeShas ("`n"+$shas) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-row-empty')
  Refuse {ParseNodeShas ([string][char]0xFEFF+$shas) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-row-bom')
  Refuse {ParseNodeShas ("`r"+$shas) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-row-cr')
  Refuse {ParseNodeShas ($shas.Replace('  win-x64/node.exe',' *win-x64/node.exe')) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-row-shape')
  Refuse {ParseNodeShas ($shas+$shas) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-row-duplicate')
  Refuse {ParseNodeShas ($shas.Replace('node-v24.22.0-win-x64.zip','unexpected.zip')) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-zip-missing')
  Refuse {ParseNodeShas ($shas.Replace('f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3',('0'*64))) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-zip-digest')
  Refuse {ParseNodeShas ($shas.Replace('node-v24.22.0-win-x64.7z','unexpected.7z')) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-7z-missing')
  Refuse {ParseNodeShas ($shas.Replace('bde54a359b563133baa3338f02d2b0d54e7d9cc7d3a9ef6b33ee72936c12ed2a',('0'*64))) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-7z-digest')
  Refuse {ParseNodeShas ($shas.Replace('win-x64/node.exe','unexpected.exe')) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-exe-missing')
  Refuse {ParseNodeShas ($shas.Replace('ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c',('0'*64))) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-exe-digest')
  Refuse {ParseNodeShas ($shas+$shas)}
  Refuse {ParseNodeShas ($shas.Replace('f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3',('0'*64)))}
  Refuse {ParseNodeShas ($shas.Replace('  win-x64/node.exe',' *win-x64/node.exe'))}
  ValidateNodeZipName 'node-v24.22.0-win-x64/node_modules/npm/bin/npm-cli.js'
  ValidateNodeZipName 'node-v24.22.0-win-x64/'
  Refuse {ValidateNodeZipName '../node.exe'}
  Refuse {ValidateNodeZipName 'node-v24.22.0-win-x64//node.exe'}
  Refuse {ValidateNodeZipName 'node-v24.22.0-win-x64/NUL.txt'}
  Refuse {ValidateNodeZipName 'node-v24.22.0-win-x64/node.exe:alternate'}
  Refuse {ValidateNodeZipName 'node-v24.22.0-win-x64/node.exe.'}
  [Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_PURE_OK effects=false')
}catch{[Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_PURE_REFUSED');exit 1}
