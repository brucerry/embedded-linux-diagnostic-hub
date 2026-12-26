# Pure synthetic parser controls. No signed file, network, Node or product effects.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
function Need([bool]$ok){if(-not $ok){throw 'control-refused'}}
function Refuse($fn){$caught=$false;try{& $fn|Out-Null}catch{$caught=$true};Need $caught}
try{
  $raw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'node-provenance.ps1')))
  $tok=$null;$err=$null;$ast=[System.Management.Automation.Language.Parser]::ParseInput($raw,[ref]$tok,[ref]$err);Need ($err.Count -eq 0)
  $names=@('NeedNodeProof','ClassifyNodeSignatureFailure','ParseNodeSignatureStatus','ParseNodeShas','ValidateNodeZipName')
  $defs=[Collections.Generic.List[string]]::new()
  foreach($name in $names){
    $found=@($ast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$defs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($defs -join "`n")))
  $fp='C82FA3AE1CBEDC6BE46B9360C43CEC45C17AB93C'
  $good=("[GNUPG:] NEWSIG`n[GNUPG:] KEY_CONSIDERED "+$fp+" 0`n[GNUPG:] SIG_ID synthetic 2026-10-14 1791980000`n[GNUPG:] GOODSIG C43CEC45C17AB93C Richard Lau`n[GNUPG:] VALIDSIG "+$fp+" 2026-10-14 1791980000 0 4 0 1 8 01 "+$fp+"`n")
  ParseNodeSignatureStatus $good
  function FailureClass([string]$s){$v=[Text.Encoding]::UTF8.GetBytes($s);ClassifyNodeSignatureFailure $v $v.Length}
  Need ((FailureClass '') -ceq 'empty-status')
  Need ((FailureClass "[GNUPG:] NEWSIG`n[GNUPG:] ERRSIG private`n[GNUPG:] NO_PUBKEY private`n") -ceq 'no-public-key')
  Need ((FailureClass "[GNUPG:] BADSIG private`r`n[GNUPG:] FAILURE private`r`n") -ceq 'bad-signature')
  Need ((FailureClass "[GNUPG:] EXPKEYSIG private`n") -ceq 'expired-key-signature')
  Need ((FailureClass "[GNUPG:] REVKEYSIG private`n") -ceq 'revoked-key-signature')
  Need ((FailureClass "[GNUPG:] NODATA 1`n") -ceq 'no-data')
  Need ((FailureClass "[GNUPG:] ERRSIG private`n") -ceq 'signature-error')
  Need ((FailureClass "[GNUPG:] FAILURE private`n") -ceq 'failure-status')
  Need ((FailureClass "[GNUPG:] ERROR private`n") -ceq 'error-status')
  Need ((FailureClass "[GNUPG:] BADSIG private`n[GNUPG:] NODATA 1`n") -ceq 'multiple-status-classes')
  Need ((FailureClass "[GNUPG:] NEW_UNKNOWN private`n") -ceq 'unknown-status-tag')
  Need ((FailureClass "[GNUPG:] NO_PUBKEY private") -ceq 'invalid-frame')
  Need ((FailureClass "private`n") -ceq 'invalid-frame')
  Need ((ClassifyNodeSignatureFailure ([byte[]]@(255,10)) 2) -ceq 'invalid-frame')
  Need ((FailureClass $good) -ceq 'no-failure-status')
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
  $shas=("f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3  node-v24.22.0-win-x64.zip`n"+
    "bde54a359b563133baa3338f02d2b0d54e7d9cc7d3a9ef6b33ee72936c12ed2a  node-v24.22.0-win-x64.7z`n"+
    "ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c  win-x64/node.exe`n")
  ParseNodeShas $shas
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
