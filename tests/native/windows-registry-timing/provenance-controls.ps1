# Pure synthetic parser controls. No signed file, network, Node or product effects.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
function Need([bool]$ok){if(-not $ok){throw 'control-refused'}}
function Refuse($fn){$caught=$false;try{& $fn|Out-Null}catch{$caught=$true};Need $caught}
try{
  $raw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'node-provenance.ps1')))
  $tok=$null;$err=$null;$ast=[System.Management.Automation.Language.Parser]::ParseInput($raw,[ref]$tok,[ref]$err);Need ($err.Count -eq 0)
  $names=@('NeedNodeProof','NodeKeyboxResource','ClassifyNodeSignatureNonzero','ParseNodeSignatureStatus','ParseNodeShas','ValidateNodeZipName')
  $defs=[Collections.Generic.List[string]]::new()
  foreach($name in $names){
    $found=@($ast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$defs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($defs -join "`n")))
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
  Refuse {ParseNodeShas "synthetic`n" $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-count')
  Refuse {ParseNodeShas ($shas.TrimEnd("`n")) $owner};Need ($owner.phase -ceq 'node-signature-clear-shas-frame-tail')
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
