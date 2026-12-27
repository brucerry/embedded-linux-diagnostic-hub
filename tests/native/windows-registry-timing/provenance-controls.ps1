# Pure synthetic parser controls. No signed file, network, Node or product effects.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
function Need([bool]$ok){if(-not $ok){throw 'control-refused'}}
function Refuse($fn){$caught=$false;try{& $fn|Out-Null}catch{$caught=$true};Need $caught}
try{
  $raw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'node-provenance.ps1')))
  $tok=$null;$err=$null;$ast=[System.Management.Automation.Language.Parser]::ParseInput($raw,[ref]$tok,[ref]$err);Need ($err.Count -eq 0)
  $names=@('NeedNodeProof','HashNodeBytes','NodeKbxU16','NodeKbxU32','NodeKbxSelect','NodeSelectedPacketRole','NodeKeyblockPrimary','ClassifyNodeSignatureFailure','NodeNoPublicKeyFacts','ParseNodeSignatureStatus','ParseNodeShas','ValidateNodeZipName')
  $defs=[Collections.Generic.List[string]]::new()
  foreach($name in $names){
    $found=@($ast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$defs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($defs -join "`n")))
  $fp='C82FA3AE1CBEDC6BE46B9360C43CEC45C17AB93C'
  $good=("[GNUPG:] NEWSIG`n[GNUPG:] KEY_CONSIDERED "+$fp+" 0`n[GNUPG:] SIG_ID synthetic 2026-10-14 1791980000`n[GNUPG:] GOODSIG C43CEC45C17AB93C Richard Lau`n[GNUPG:] VALIDSIG "+$fp+" 2026-10-14 1791980000 0 4 0 1 8 01 "+$fp+"`n")
  ParseNodeSignatureStatus $good
  # Pure bounded packet and KBX geometry controls; synthetic bytes only.
  $packet=[byte[]]@(0x98,1,4,0xb4,1,65,0x88,1,1)
  $testfp=[Convert]::ToHexString([Security.Cryptography.SHA1]::HashData([byte[]]@(153,0,1,4)))
  Need ((NodeKeyblockPrimary $packet) -ceq $testfp)
  # Exact role-only synthetic controls: no actual key material or trust bytes.
  $roles=@(@(153,525),@(176,12),@(180,29),@(176,12),@(137,569),@(176,6),@(180,31),@(176,12),@(137,593),@(176,6),@(137,590),@(176,6),@(180,33),@(176,12),@(137,596),@(176,6),@(185,525),@(137,566),@(176,6))
  for($j=0;$j -lt $roles.Count;$j++){
    NodeSelectedPacketRole $j $roles[$j][0] $roles[$j][1]
    Refuse {NodeSelectedPacketRole $j ($roles[$j][0] -bxor 1) $roles[$j][1]}
    Refuse {NodeSelectedPacketRole $j $roles[$j][0] ($roles[$j][1]+1)}
  }
  Refuse {NodeSelectedPacketRole -1 153 525}
  Refuse {NodeSelectedPacketRole 19 176 6}
  Refuse {NodeKeyblockPrimary ([byte[]]@(0x98,1,4,0xb0,1,0,0xb4,1,65,0x88,1,1))}
  Refuse {NodeKeyblockPrimary $packet $true}
  Refuse {NodeKeyblockPrimary ([byte[]]@(0x98,1,4,0xb4,1,65))}
  Refuse {NodeKeyblockPrimary ([byte[]]@(0x98,1,4,0xb4,1,65,0x88,1,1,0x98,1,4))}
  Refuse {NodeKeyblockPrimary ([byte[]]@(0x98,1,4,0xb4,1,65,0x88,2,1))}
  Refuse {NodeKeyblockPrimary ([byte[]]@(0x98,1,3,0xb4,1,65,0x88,1,1))}
  Refuse {NodeKeyblockPrimary ([byte[]]@(0x98,1,4,0xb4,1,65,0x94,1,1))}
  $kb=[byte[]]::new(109);$kb[3]=32;$kb[4]=1;$kb[5]=1;$kb[7]=2
  [Array]::Copy([Text.Encoding]::ASCII.GetBytes('KBXf'),0,$kb,8,4)
  $kb[35]=77;$kb[36]=2;$kb[37]=1;$kb[43]=48;$kb[47]=9;$kb[49]=1;$kb[51]=28
  [Array]::Copy([Convert]::FromHexString($testfp),0,$kb,52,20);[Array]::Copy($packet,0,$kb,80,9)
  $selected=NodeKbxSelect $kb $testfp 2
  Need ([Convert]::ToHexString($selected) -ceq [Convert]::ToHexString($packet))
  Refuse {NodeKbxSelect $kb ('F'*40) 2}
  Refuse {NodeKbxSelect $kb $testfp 3}
  $bad=[byte[]]$kb.Clone();$bad[39]=1;Refuse {NodeKbxSelect $bad $testfp 2}
  $bad=[byte[]]$kb.Clone();$bad[43]=47;Refuse {NodeKbxSelect $bad $testfp 2}
  $bad=[byte[]]$kb.Clone();$bad[47]=10;Refuse {NodeKbxSelect $bad $testfp 2}
  $bad=[byte[]]$kb.Clone();$bad[37]=2;Refuse {NodeKbxSelect $bad $testfp 2}
  function NoKeyFacts([string]$s){$v=[Text.Encoding]::UTF8.GetBytes($s);NodeNoPublicKeyFacts $v $v.Length}
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY C43CEC45C17AB93C`n") -ceq 'id-expected-resource-no-other-no')
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY AAAAAAAAAAAAAAAA`n[GNUPG:] ERROR add_keyblock_resource 1`n") -ceq 'id-other-resource-yes-other-no')
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY C43CEC45C17AB93C`r`n[GNUPG:] ERROR unrelated 5`r`n[GNUPG:] FAILURE synthetic 5`r`n") -ceq 'id-expected-resource-no-other-yes')
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY invalid`n[GNUPG:] ERROR invalid`n") -ceq 'id-unknown-resource-unknown-other-unknown')
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY C43CEC45C17AB93C`n[GNUPG:] NO_PUBKEY C43CEC45C17AB93C`n") -ceq 'id-unknown-resource-no-other-no')
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY C43CEC45C17AB93C`n[GNUPG:] ERROR add_keyblock_resource 1`n[GNUPG:] ERROR unrelated 2`n") -ceq 'id-expected-resource-yes-other-yes')
  Need ((NoKeyFacts "[GNUPG:] NO_PUBKEY C43CEC45C17AB93C") -ceq 'id-unknown-resource-unknown-other-unknown')
  Need ((NoKeyFacts '') -ceq 'id-unknown-resource-unknown-other-unknown')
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
  # Complete exact final row at EOF is equivalent to one final LF/CRLF.
  $atEof=$shas.Substring(0,$shas.Length-1)
  ParseNodeShas $atEof
  ParseNodeShas ($atEof.Replace("`n","`r`n"))
  ParseNodeShas ($shas.Replace("`n","`r`n"))
  Refuse {ParseNodeShas ($atEof.Substring(0,$atEof.Length-1))}
  Refuse {ParseNodeShas ($atEof+' trailing')}
  Refuse {ParseNodeShas ($atEof+"`r")}
  Refuse {ParseNodeShas ($atEof+"`t")}
  Refuse {ParseNodeShas ($shas+"`n")}
  Refuse {ParseNodeShas ($shas+$atEof)}
  $limit=$shas
  for($r=0;$r -lt 124;$r++){$limit+=('0'*64)+'  synthetic-'+$r+".txt`n"}
  ParseNodeShas $limit
  ParseNodeShas ($limit.Substring(0,$limit.Length-1))
  $over=$limit+('0'*64)+"  synthetic-over.txt`n"
  Refuse {ParseNodeShas $over}
  Refuse {ParseNodeShas ($over.Substring(0,$over.Length-1))}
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

  # In-memory physical prefix geometry only; no actual package/archive read.
  $buildRaw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'build-input-admission.ps1')))
  $btok=$null;$berr=$null;$bast=[System.Management.Automation.Language.Parser]::ParseInput($buildRaw,[ref]$btok,[ref]$berr);Need ($berr.Count -eq 0)
  $bdefs=[Collections.Generic.List[string]]::new()
  foreach($name in @('NpmTarZero','NpmTarAscii','NpmTarOctal','NpmTarTimestamp','NpmTarPrefix','CheckNpmTarDirSpelling','NpmTarProjectPath','NpmTarProjectPathDiagnostic','CheckNpmTarAliasFilePath','CompareNpmTarAliasMetadata','CompareNpmTarAliasExactHeader','ReadNpmTarMemberDigest','ClassifyNpmTarGlobalPax','CheckNpmTarFirstCommentPosition','CheckNpmTarFirstCommentHeader','TestNpmTarOldGnuMagic','GetNpmTarOldGnuBaseName','NewNpmRenameFoldedManifest','GetNpmRenameBuiltinCategory','CheckNpmRenameCjsRoute','CheckNpmRenameExactSequence','CheckNpmRenameExactEnvironment','GetNpmRenameFixedArgs','GetNpmRenameOptionPins','NpmTarProjectPathRenameDiagnostic','NewNpmTarRenameManifest','CheckNpmTarRenameManifest')){
    $found=@($bast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$bdefs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($bdefs -join "`n")))
  $h=[byte[]]::new(512)
  Need ((NpmTarPrefix $h) -ceq '')
  [Array]::Copy([Text.Encoding]::ASCII.GetBytes('synthetic'),0,$h,345,9)
  Need ((NpmTarPrefix $h) -ceq 'synthetic')
  $full=[byte[]]::new(512);$long='a'*155
  [Array]::Copy([Text.Encoding]::ASCII.GetBytes($long),0,$full,345,155)
  Need ((NpmTarPrefix $full) -ceq $long)
  $old=[byte[]]($h.Clone())
  [Array]::Copy([Text.Encoding]::ASCII.GetBytes('0000000001 '),0,$old,476,11)
  Need ((NpmTarPrefix $old) -ceq 'synthetic')
  [Array]::Copy([Text.Encoding]::ASCII.GetBytes('37777777777'),0,$old,488,11)
  Need ((NpmTarPrefix $old) -ceq 'synthetic')
  $bad=[byte[]]($old.Clone());$bad[475]=65;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[355]=65;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[345]=0x80;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[476]=0x80;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[477]=56;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[487]=65;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[488]=52;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[478]=32;Refuse {NpmTarPrefix $bad}
  $bad=[byte[]]($old.Clone());$bad[489]=0;Refuse {NpmTarPrefix $bad}
  $phaseOwner=[pscustomobject]@{phase='initial'};$bad=[byte[]]($old.Clone());$bad[487]=65
  Refuse {NpmTarPrefix $bad $phaseOwner};Need ($phaseOwner.phase -ceq 'npm-tar-prefix-timestamp-atime')
  $bad=[byte[]]($old.Clone());$bad[499]=65
  Refuse {NpmTarPrefix $bad $phaseOwner};Need ($phaseOwner.phase -ceq 'npm-tar-prefix-timestamp-ctime')
  # Pure projected root controls; no real archive bytes.
  function RootModel{[pscustomobject]@{rootName=$null;rootSeen=$false;projection=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)}}
  $m=RootModel
  $p=NpmTarProjectPath $m 'synthetic/package.json' $false 1 $phaseOwner
  Need (-not $p.rootEntry -and $p.relative -ceq 'package.json' -and $m.rootName -ceq 'synthetic')
  $p=NpmTarProjectPath $m 'synthetic/sub/' $true 0 $phaseOwner
  Need (-not $p.rootEntry -and $p.relative -ceq 'sub')
  $p=NpmTarProjectPath $m 'synthetic/' $true 0 $phaseOwner
  Need ($p.rootEntry -and $p.relative -ceq '' -and $m.rootSeen)
  Refuse {NpmTarProjectPath $m 'synthetic' $true 0 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'mixed/package.json' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'Synthetic/package.json' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'synthetic/../escape' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'synthetic//escape' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'synthetic/node_modules/x' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'synthetic/sub//' $true 0 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'synthetic/sub/' $false 0 $phaseOwner}
  $m=RootModel
  $p=NpmTarProjectPath $m 'other' $true 0 $phaseOwner
  Need ($p.rootEntry -and $m.rootSeen -and $m.rootName -ceq 'other')
  $p=NpmTarProjectPath $m 'other/package.json' $false 1 $phaseOwner
  Need (-not $p.rootEntry -and $p.relative -ceq 'package.json')
  foreach($badRoot in @('/package.json','./package.json','../package.json','NUL/package.json','trailing./package.json','bad:root/package.json','bad\root/package.json',('a'*256+'/package.json'))){
    $m=RootModel;Refuse {NpmTarProjectPath $m $badRoot $false 1 $phaseOwner}
  }
  $m=RootModel;Refuse {NpmTarProjectPath $m 'other' $false 0 $phaseOwner}
  $m=RootModel;Refuse {NpmTarProjectPath $m 'other/' $false 0 $phaseOwner}
  $m=RootModel;Refuse {NpmTarProjectPath $m 'other/' $true 1 $phaseOwner}
  $m=RootModel;Refuse {NpmTarProjectPath $m 'other//' $true 0 $phaseOwner}
  # Synthetic literal-dot projection. Exact raw prefix spelling is retained.
  $m=RootModel
  $p=NpmTarProjectPath $m 'other/./a/b' $false 1 $phaseOwner
  Need ($p.relative -ceq 'a/b' -and $m.projection.Count -eq 2 -and $m.projection['a'].spelling -ceq './a')
  $p=NpmTarProjectPath $m 'other/./a/c' $false 1 $phaseOwner
  Need ($p.relative -ceq 'a/c' -and $m.projection.Count -eq 3)
  $p=NpmTarProjectPath $m 'other/a/d' $false 1 $phaseOwner
  Need ($p.relative -ceq 'a/d')
  Refuse {NpmTarProjectPath $m 'other/./A/d' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/./a/b/c' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/./a/b' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/./a' $false 1 $phaseOwner}
  $m=RootModel
  $p=NpmTarProjectPath $m 'other/a/./b/' $true 0 $phaseOwner
  Need ($p.relative -ceq 'a/b' -and $m.projection['a'].spelling -ceq 'a/.' -and $m.projection['a/b'].directory)
  $p=NpmTarProjectPath $m 'other/a/./b/c' $false 1 $phaseOwner
  Need ($p.relative -ceq 'a/b/c')
  $p=NpmTarProjectPath $m 'other/a/d' $false 1 $phaseOwner
  Need ($p.relative -ceq 'a/d')
  $p=NpmTarProjectPath $m 'other/a/b/d' $false 1 $phaseOwner
  Need ($p.relative -ceq 'a/b/d')
  Refuse {NpmTarProjectPath $m 'other/a/./b' $false 1 $phaseOwner}
  foreach($bad in @('other/.','other/./.','other/a/.','other/a/./','other/../a','other/a/../b','other/.//a','other/./NUL','other/./node_modules/b','other/.\a/b','other/./a:ads','other/./a.','other/./a ')){
    $m=RootModel;Refuse {NpmTarProjectPath $m $bad $true 0 $phaseOwner}
  }
  $m=RootModel;Refuse {NpmTarProjectPath $m ('other/'+('./'*40)+'a') $false 1 $phaseOwner}
  $m=RootModel;Refuse {NpmTarProjectPath $m ('other/./'+('a'*1023)) $false 1 $phaseOwner}
  # Independently revalidate the old and new directory prefix spellings.
  CheckNpmTarDirSpelling './a/.' 'a' $true
  CheckNpmTarDirSpelling 'a' 'a' $false
  Refuse {CheckNpmTarDirSpelling 'a/.' 'a' $false}
  Refuse {CheckNpmTarDirSpelling 'a/../b' 'b' $true}
  Refuse {CheckNpmTarDirSpelling 'A/.' 'a' $true}
  Refuse {CheckNpmTarDirSpelling 'a/./b' 'a' $true}
  Refuse {CheckNpmTarDirSpelling './node_modules/.' 'node_modules' $true}
  Refuse {CheckNpmTarDirSpelling './.' 'a' $true}
  Refuse {CheckNpmTarDirSpelling 'a//.' 'a' $true}
  $m=RootModel
  $p=NpmTarProjectPath $m 'other/a/./b' $false 1 $phaseOwner
  Need ($m.projection['a'].implied -and -not $m.projection['a'].explicitSeen)
  $p=NpmTarProjectPath $m 'other/a/' $true 0 $phaseOwner
  Need ($p.relative -ceq 'a' -and $m.projection['a'].explicitSeen -and $m.projection['a'].implied -and $m.projection['a'].spelling -ceq 'a/.')
  Refuse {NpmTarProjectPath $m 'other/./a/' $true 0 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/a/./b' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/a/b' $false 1 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/a/.' $true 0 $phaseOwner}
  $m=RootModel
  $p=NpmTarProjectPath $m 'other/a/./b' $false 1 $phaseOwner
  $m.projection['a'].implied=$false
  Refuse {NpmTarProjectPath $m 'other/a/c' $false 1 $phaseOwner}
  $m=RootModel
  $p=NpmTarProjectPath $m 'other/./a/b' $false 1 $phaseOwner
  $m.projection['a'].spelling='different'
  Refuse {NpmTarProjectPath $m 'other/a/c' $false 1 $phaseOwner}
  # Diagnostic-only projection sentinel; original strict helper still rejects.
  $m=RootModel
  $p=NpmTarProjectPathDiagnostic $m 'other/./a/b' $false 3 $phaseOwner
  Need (-not $p.duplicateDiagnostic -and $p.relative -ceq 'a/b')
  $priorCount=$m.projection.Count
  $p=NpmTarProjectPathDiagnostic $m 'other/a/b' $false 3 $phaseOwner
  Need ($p.duplicateDiagnostic -and -not $p.sameSpelling -and $p.relative -ceq 'a/b' -and $p.spelling -ceq 'a/b' -and $m.projection.Count -eq $priorCount)
  $p=NpmTarProjectPathDiagnostic $m 'other/./a/b' $false 3 $phaseOwner
  Need ($p.duplicateDiagnostic -and $p.sameSpelling -and $m.projection.Count -eq $priorCount)
  Refuse {NpmTarProjectPathDiagnostic $m 'other/./A/b' $false 3 $phaseOwner}
  Refuse {NpmTarProjectPathDiagnostic $m 'other/./a/b/' $true 0 $phaseOwner}
  Refuse {NpmTarProjectPathDiagnostic $m 'other/a/../b' $false 3 $phaseOwner}
  Refuse {NpmTarProjectPath $m 'other/a/b' $false 3 $phaseOwner}
  function Header([string]$name){$h=[byte[]]::new(512);$h[156]=48;$bytes=[Text.Encoding]::ASCII.GetBytes($name);[Array]::Copy($bytes,0,$h,0,$bytes.Length);return ,$h}
  $left=Header 'other/./a/b';$right=Header 'other/a/b'
  CheckNpmTarAliasFilePath $left 'other/./a/b' 'other' 'a/b' './a/b'
  CheckNpmTarAliasFilePath $right 'other/a/b' 'other' 'a/b' 'a/b'
  Refuse {CheckNpmTarAliasFilePath $right 'other/a/b' 'other' 'a/B' 'a/b'}
  Refuse {CheckNpmTarAliasFilePath $right 'other/a/b' 'other' 'a/b' './a/b'}
  Refuse {CheckNpmTarAliasFilePath (Header 'other/a/.') 'other/a/.' 'other' 'a' 'a/.'}
  Refuse {CheckNpmTarAliasFilePath (Header 'other/a/../b') 'other/a/../b' 'other' 'b' 'a/../b'}
  Need (CompareNpmTarAliasMetadata $left $right)
  Need (-not (CompareNpmTarAliasExactHeader $left $right))
  Need (CompareNpmTarAliasExactHeader $left ([byte[]]$left.Clone()))
  $changed=[byte[]]$right.Clone();$changed[148]=5
  Need (CompareNpmTarAliasMetadata $left $changed)
  $changed=[byte[]]$right.Clone();$changed[124]=49
  Need (-not (CompareNpmTarAliasMetadata $left $changed))
  $changed=[byte[]]$right.Clone();$changed[156]=0
  Need (-not (CompareNpmTarAliasMetadata $left $changed))
  $short=[byte[]]$left.Clone();$short[476]=49
  Need (-not (CompareNpmTarAliasMetadata $left $short))
  $short2=[byte[]]$right.Clone();$short2[476]=49
  Need (CompareNpmTarAliasMetadata $short $short2)
  $long=[byte[]]$left.Clone();$long[475]=65
  $long2=[byte[]]$right.Clone();$long2[475]=66
  Need (CompareNpmTarAliasMetadata $long $long2)
  Need (-not (CompareNpmTarAliasMetadata $long $right))
  $long2[265]=49;Need (-not (CompareNpmTarAliasMetadata $long $long2))
  # Pure in-memory body reader substitute tests the shared diagnostic member
  # helper's digest and exact padding, not actual gzip/custody or OS behavior.
  function NpmTarRead($a,$context,[byte[]]$buf,[int]$count,[bool]$eofAllowed){
    Need ($count -gt 0 -and $count -le $buf.Length -and $context.at -le $context.bytes.Length-$count)
    [Array]::Copy($context.bytes,$context.at,$buf,0,$count);$context.at+=$count;return $count
  }
  $body=[byte[]]::new(512);$body[0]=1;$body[1]=2;$body[2]=3
  $cx=[pscustomobject]@{bytes=$body;at=0};$scratch=[byte[]]::new(65536)
  $computed=ReadNpmTarMemberDigest $null $cx $scratch 3 $phaseOwner
  Need ($computed -ceq [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([byte[]]@(1,2,3))).ToLowerInvariant() -and $cx.at -eq 512)
  $badBody=[byte[]]$body.Clone();$badBody[511]=1;$cx=[pscustomobject]@{bytes=$badBody;at=0}
  Refuse {ReadNpmTarMemberDigest $null $cx $scratch 3 $phaseOwner}
  $cx=[pscustomobject]@{bytes=[byte[]]@(1,2);at=0}
  Refuse {ReadNpmTarMemberDigest $null $cx $scratch 3 $phaseOwner}
  # Synthetic PAX record framing/categories only. No actual archive value.
  function SyntheticPax([string]$key,[string]$value){
    $tail=' '+$key+'='+$value+"`n";$n=$tail.Length+1
    while($n -ne ($tail.Length+([string]$n).Length)){$n=$tail.Length+([string]$n).Length}
    return ,([Text.Encoding]::ASCII.GetBytes(([string]$n)+$tail))
  }
  $comment=SyntheticPax 'comment' 'synthetic'
  $charset=SyntheticPax 'charset' 'UTF-8'
  Need ((ClassifyNpmTarGlobalPax $comment) -ceq 'comment-only')
  Need ((ClassifyNpmTarGlobalPax $charset) -ceq 'charset-only')
  Need ((ClassifyNpmTarGlobalPax ([byte[]]($comment+$charset))) -ceq 'comment-charset')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'size' '123')) -ceq 'size')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'linkpath' 'synthetic')) -ceq 'path-link')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'mode' '644')) -ceq 'type-mode')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'SCHILY.ino' '123')) -ceq 'identity')
  foreach($pair in @(@('dev','SCHILY.dev'),@('ino','SCHILY.ino'),@('nlink','SCHILY.nlink'))){
    $one=SyntheticPax $pair[0] '123';$two=SyntheticPax $pair[1] '456'
    Need ((ClassifyNpmTarGlobalPax ([byte[]]($one+$two))) -ceq 'malformed')
    Need ((ClassifyNpmTarGlobalPax ([byte[]]($two+$one))) -ceq 'malformed')
  }
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'SCHILY.devExtra' '123')) -ceq 'unknown')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'SCHILY.inox' '123')) -ceq 'unknown')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'SCHILY.nlink.extra' '123')) -ceq 'unknown')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'mtime' '123.5')) -ceq 'timestamps')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'synthetic' 'value')) -ceq 'unknown')
  Need ((ClassifyNpmTarGlobalPax ([byte[]]($comment+(SyntheticPax 'size' '123')))) -ceq 'mixed')
  Need ((ClassifyNpmTarGlobalPax ([byte[]]($comment+$comment))) -ceq 'malformed')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'comment' '')) -ceq 'malformed')
  Need ((ClassifyNpmTarGlobalPax (SyntheticPax 'comment' "bad`nvalue")) -ceq 'malformed')
  $badPax=[byte[]]$comment.Clone();$badPax[-1]=0
  Need ((ClassifyNpmTarGlobalPax $badPax) -ceq 'malformed')
  $badPax=[byte[]]$comment.Clone();$badPax[0]=48
  Need ((ClassifyNpmTarGlobalPax $badPax) -ceq 'malformed')
  $badPax=[byte[]]$comment.Clone();$badPax[-2]=255
  Need ((ClassifyNpmTarGlobalPax $badPax) -ceq 'malformed')
  Need ((ClassifyNpmTarGlobalPax ([byte[]]::new(65537))) -ceq 'malformed')
  # First-global metadata role controls; synthetic arrays only.
  $empty=@{};$m=[pscustomobject]@{rootName=$null;rootSeen=$false;files=$empty;dirs=$empty;explicitDirs=$empty;fold=$empty;projection=$empty}
  CheckNpmTarFirstCommentPosition $m $empty $false 20 21
  Refuse {CheckNpmTarFirstCommentPosition $m $empty $true 20 21}
  Refuse {CheckNpmTarFirstCommentPosition $m $empty $false 20 22}
  $m.rootName='synthetic';Refuse {CheckNpmTarFirstCommentPosition $m $empty $false 20 21};$m.rootName=$null
  $m.rootSeen=$true;Refuse {CheckNpmTarFirstCommentPosition $m $empty $false 20 21};$m.rootSeen=$false
  $one=@{synthetic=1};Refuse {CheckNpmTarFirstCommentPosition $m $one $false 20 21}
  $m.files=$one;Refuse {CheckNpmTarFirstCommentPosition $m $empty $false 20 21}
  $metaHeader=Header 'pax_global_header';$metaHeader[156]=103
  CheckNpmTarFirstCommentHeader $metaHeader
  [Array]::Copy([Text.Encoding]::ASCII.GetBytes('0000644'),0,$metaHeader,100,7)
  CheckNpmTarFirstCommentHeader $metaHeader
  $badMeta=[byte[]]$metaHeader.Clone();$badMeta[100]=128;Refuse {CheckNpmTarFirstCommentHeader $badMeta}
  $badMeta=[byte[]]$metaHeader.Clone();$badMeta[108]=56;Refuse {CheckNpmTarFirstCommentHeader $badMeta}
  $badMeta=[byte[]]$metaHeader.Clone();$badMeta[265]=255;Refuse {CheckNpmTarFirstCommentHeader $badMeta}
  $badMeta=[byte[]]$metaHeader.Clone();$badMeta[157]=65;Refuse {CheckNpmTarFirstCommentHeader $badMeta}
  $badMeta=Header '../pax_global_header';$badMeta[156]=103;Refuse {CheckNpmTarFirstCommentHeader $badMeta}
  $badMeta=Header 'pax_global_header/';$badMeta[156]=103;Refuse {CheckNpmTarFirstCommentHeader $badMeta}
  # Exact oldGNU base-only header/alias controls, no archive data or IO.
  function OldGnuHeader([string]$name,[int]$type=48){
    $h=Header $name;$h[156]=[byte]$type
    [Array]::Copy([byte[]]@(117,115,116,97,114,32,32,0),0,$h,257,8)
    return ,$h
  }
  $oldA=OldGnuHeader 'other/./a/b';$oldB=OldGnuHeader 'other/a/b'
  Need (TestNpmTarOldGnuMagic $oldA)
  Need ((GetNpmTarOldGnuBaseName $oldA) -ceq 'other/./a/b')
  Need ((GetNpmTarOldGnuBaseName (OldGnuHeader 'other/a/' 53)) -ceq 'other/a/')
  Need ((GetNpmTarOldGnuBaseName (OldGnuHeader 'other/a' 0)) -ceq 'other/a')
  CheckNpmTarAliasFilePath $oldA 'other/./a/b' 'other' 'a/b' './a/b'
  CheckNpmTarAliasFilePath $oldB 'other/a/b' 'other' 'a/b' 'a/b'
  Need (CompareNpmTarAliasMetadata $oldA $oldB)
  Need (CompareNpmTarAliasExactHeader $oldA ([byte[]]$oldA.Clone()))
  $canonical=[byte[]]$oldB.Clone();$canonical[262]=0;$canonical[263]=48;$canonical[264]=48
  Need (-not (TestNpmTarOldGnuMagic $canonical))
  Need (-not (CompareNpmTarAliasMetadata $oldA $canonical))
  Refuse {GetNpmTarOldGnuBaseName $canonical}
  foreach($at in @(345,369,386,482,494,500,511)){
    $bad=[byte[]]$oldA.Clone();$bad[$at]=1
    Refuse {GetNpmTarOldGnuBaseName $bad}
    Need (-not (CompareNpmTarAliasMetadata $oldA $bad))
  }
  foreach($type in @(49,50,71,75,76,83,103,120)){
    Refuse {GetNpmTarOldGnuBaseName (OldGnuHeader 'other/a' $type)}
  }
  Refuse {GetNpmTarOldGnuBaseName (OldGnuHeader 'other/a/' 48)}
  $bad=[byte[]]$oldA.Clone();$bad[157]=65;Refuse {GetNpmTarOldGnuBaseName $bad}
  $bad=[byte[]]$oldA.Clone();$bad[100]=128;Refuse {GetNpmTarOldGnuBaseName $bad}
  $bad=[byte[]]$oldA.Clone();$bad[265]=255;Refuse {GetNpmTarOldGnuBaseName $bad}
  $bad=[byte[]]$oldA.Clone();$bad[329]=56;Refuse {GetNpmTarOldGnuBaseName $bad}
  $bad=[byte[]]$oldA.Clone();$bad[0]=0;Refuse {GetNpmTarOldGnuBaseName $bad}
  # Pure new documented-rename source/config and roster guards only.
  Need ((GetNpmRenameOptionPins).Count -eq 31)
  $fm=[pscustomobject]@{files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)}
  $call='node_modules/npm/lib/npm.js';$base='node_modules/npm/node_modules/@npmcli/config'
  $fm.files.Add($call,[pscustomobject]@{size=1;sha=('a'*64)});$null=$fm.dirs.Add($base)
  $ff=NewNpmRenameFoldedManifest $fm
  CheckNpmRenameCjsRoute $fm $ff $call '@npmcli/config'
  Need ((GetNpmRenameBuiltinCategory $fm $ff) -ceq 'absent')
  $rc='node_modules/npm/npmrc';$fm.files.Add($rc,[pscustomobject]@{size=0;sha='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'})
  $ff=NewNpmRenameFoldedManifest $fm;Need ((GetNpmRenameBuiltinCategory $fm $ff) -ceq 'empty')
  $fm.files[$rc].size=1;Need ((GetNpmRenameBuiltinCategory $fm $ff) -ceq 'unsupported');$fm.files[$rc].size=0
  $ff=NewNpmRenameFoldedManifest $fm;$null=$ff.Add('node_modules/npm/lib/node_modules/@npmcli/config.JS')
  Refuse {CheckNpmRenameCjsRoute $fm $ff $call '@npmcli/config'}
  $ff=NewNpmRenameFoldedManifest $fm;$null=$ff.Add($base+'.node')
  Refuse {CheckNpmRenameCjsRoute $fm $ff $call '@npmcli/config'}
  $fg=NewNpmRenameFoldedManifest $fm;$fm.files.Add('NODE_MODULES/npm/npmrc',[pscustomobject]@{size=0;sha=('a'*64)})
  Refuse {NewNpmRenameFoldedManifest $fm};$null=$fm.files.Remove('NODE_MODULES/npm/npmrc')
  $fake=[pscustomobject]@{npm='C:\Hub\node_modules\npm\bin\npm-cli.js';usercfg='C:\Hub\user.npmrc';globalcfg='C:\Hub\global.npmrc';npmCache='C:\Hub\cache'}
  $fixed=GetNpmRenameFixedArgs $fake 'C:\Hub\npm-project';Need ($fixed[-1] -ceq '--prefix=C:\Hub\npm-project')
  CheckNpmRenameExactSequence $fixed ([string[]]$fixed.Clone())
  Refuse {CheckNpmRenameExactSequence $fixed[0..($fixed.Count-2)] $fixed}
  Refuse {GetNpmRenameFixedArgs $fake 'C:\Hub\${X}'}
  CheckNpmRenameExactEnvironment ([ordered]@{a='x';b='y'}) ([ordered]@{a='x';b='y'})
  Refuse {CheckNpmRenameExactEnvironment ([ordered]@{a='x';b='y';NODE_OPTIONS='z'}) ([ordered]@{a='x';b='y'})}
  Refuse {CheckNpmRenameExactEnvironment ([ordered]@{A='x';b='y'}) ([ordered]@{a='x';b='y'})}
  function RenameModel{
    [pscustomobject]@{rootName=$null;rootSeen=$false;
      files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
      dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);
      fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase);
      projection=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase);
      unsafeRenameDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)}
  }
  function AddRenameSyntheticFile($m,[string]$raw){
    $v=NpmTarProjectPathRenameDiagnostic $m $raw $false 3 $phaseOwner
    Need (-not $v.rootEntry -and -not $v.duplicateDiagnostic)
    $parts=$v.relative.Split('/')
    for($i=1;$i -lt $parts.Length;$i++){
      $dir=$parts[0..($i-1)] -join '/'
      if($m.dirs.Add($dir)){Need ($m.fold.Add($dir))}
    }
    Need ($m.fold.Add($v.relative))
    $m.files.Add($v.relative,[pscustomobject]@{size=3;sha=('b'*64)})
  }
  $rm=RenameModel
  AddRenameSyntheticFile $rm 'pkg/.gitignore';AddRenameSyntheticFile $rm 'pkg/a/.gitignore';AddRenameSyntheticFile $rm 'pkg/a/x'
  $ren=NewNpmTarRenameManifest $rm
  Need ($ren.mapped -eq 2 -and $ren.files.Count -eq 3 -and $ren.files.ContainsKey('.npmignore') -and
    $ren.files.ContainsKey('a/.npmignore') -and $ren.files.ContainsKey('a/x') -and -not $ren.fold.Contains('a/.gitignore') -and
    $rm.files.ContainsKey('a/.gitignore') -and -not $rm.files.ContainsKey('a/.npmignore'))
  CheckNpmTarRenameManifest $rm $ren
  $ren.files['a/.npmignore'].sha='c'*64;Refuse {CheckNpmTarRenameManifest $rm $ren}
  $rm=RenameModel;AddRenameSyntheticFile $rm 'pkg/a/.gitignore';AddRenameSyntheticFile $rm 'pkg/a/./x'
  Need ($rm.unsafeRenameDirs.Contains('a'));Refuse {NewNpmTarRenameManifest $rm}
  $rm=RenameModel;AddRenameSyntheticFile $rm 'pkg/./.gitignore';Refuse {NewNpmTarRenameManifest $rm}
  $rm=RenameModel;AddRenameSyntheticFile $rm 'pkg/a/.gitignore';AddRenameSyntheticFile $rm 'pkg/a/.NPMIGNORE';Refuse {NewNpmTarRenameManifest $rm}
  $rm=RenameModel;AddRenameSyntheticFile $rm 'pkg/a/.gitignore';AddRenameSyntheticFile $rm 'pkg/a/.npmignore/x';Refuse {NewNpmTarRenameManifest $rm}
  # Extract only fixed pure role-audit definitions from dormant runner AST.
  $rrraw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'provenance-preflight.ps1')))
  $rtok=$null;$rerr=$null;$rast=[System.Management.Automation.Language.Parser]::ParseInput($rrraw,[ref]$rtok,[ref]$rerr);Need ($rerr.Count -eq 0)
  $rdefs=[Collections.Generic.List[string]]::new()
  foreach($name in @('GetNpmSourceRoleCrlfCandidates','CheckNpmSourceRoleExpected','ClassifyNpmSourceRoleMetadata','GetNpmSourceRoleMetadataVector','CheckNpmSourceRoleAuditStage','GetNpmSignedWindowsRenameOptionPins','CheckNpmSignedWindowsRenameManifest')){
    $found=@($rast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$rdefs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($rdefs -join "`n")))
  $roles=GetNpmRenameOptionPins;$variants=GetNpmSourceRoleCrlfCandidates;CheckNpmSourceRoleExpected $roles $variants
  Need ($roles.Count -eq 31 -and $variants.Count -eq 31 -and $variants[1].size -eq 10718 -and $variants[23].size -eq 3200 -and $variants[31].size -eq 632)
  $wrong=[object[]]$roles.Clone();$wrong[1]=$wrong[0];Refuse {CheckNpmSourceRoleExpected $wrong $variants}
  $badVariants=GetNpmSourceRoleCrlfCandidates;$null=$badVariants.Remove(1);Refuse {CheckNpmSourceRoleExpected $roles $badVariants}
  $badVariants=GetNpmSourceRoleCrlfCandidates;$badVariants[1].size++;Refuse {CheckNpmSourceRoleExpected $roles $badVariants}
  function SourceRoleModel{
    [pscustomobject]@{files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
      dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)}
  }
  function AddRoleParents($model,[string]$rel){
    $parts=$rel.Split('/')
    for($j=1;$j -lt $parts.Length;$j++){$null=$model.dirs.Add(($parts[0..($j-1)] -join '/'))}
  }
  $model=SourceRoleModel
  foreach($p in $roles){AddRoleParents $model $p[0];$model.files.Add($p[0],[pscustomobject]@{size=$p[1];sha=$p[2]})}
  $v=GetNpmSourceRoleMetadataVector $model
  Need ($v.exact -eq 31 -and $v.crlf -eq 0 -and $v.other -eq 0 -and $v.vector -ceq ((@('exact')*31) -join ','))
  $p1=$roles[0];$leaf=$p1[0]
  $model.files[$leaf].size=$variants[1].size;$model.files[$leaf].sha=$variants[1].sha
  $v=GetNpmSourceRoleMetadataVector $model;Need ($v.exact -eq 30 -and $v.crlf -eq 1 -and $v.other -eq 0 -and $v.vector.StartsWith('crlf-candidate,'))
  $model.files[$leaf].sha='0'*64;$v=GetNpmSourceRoleMetadataVector $model;Need ($v.other -eq 1 -and $v.vector.StartsWith('size,'))
  $model.files[$leaf].size=$p1[1];$v=GetNpmSourceRoleMetadataVector $model;Need ($v.other -eq 1 -and $v.vector.StartsWith('digest,'))
  $model.files[$leaf].sha=$p1[2];$model.files[$roles[22][0]].size++;$v=GetNpmSourceRoleMetadataVector $model
  Need ($v.other -eq 1 -and $v.vector.Split(',')[22] -ceq 'size')
  for($j=0;$j -lt 31;$j++){
    $alt=$variants[$j+1];$model.files[$roles[$j][0]].size=$alt.size;$model.files[$roles[$j][0]].sha=$alt.sha
  }
  $v=GetNpmSourceRoleMetadataVector $model
  Need ($v.exact -eq 0 -and $v.crlf -eq 31 -and $v.other -eq 0 -and $v.vector -ceq ((@('crlf-candidate')*31) -join ','))
  $missing=SourceRoleModel;AddRoleParents $missing $leaf;$fold=NewNpmRenameFoldedManifest $missing
  Need ((ClassifyNpmSourceRoleMetadata $missing $fold $p1 $variants[1]) -ceq 'missing')
  $null=$missing.dirs.Add($leaf);$fold=NewNpmRenameFoldedManifest $missing
  Need ((ClassifyNpmSourceRoleMetadata $missing $fold $p1 $variants[1]) -ceq 'kind')
  $null=$missing.dirs.Remove($leaf);$alias=$leaf.ToUpperInvariant();$missing.files.Add($alias,[pscustomobject]@{size=1;sha=('a'*64)})
  $fold=NewNpmRenameFoldedManifest $missing;Need ((ClassifyNpmSourceRoleMetadata $missing $fold $p1 $variants[1]) -ceq 'fold')
  $missing=SourceRoleModel;$fold=NewNpmRenameFoldedManifest $missing
  Need ((ClassifyNpmSourceRoleMetadata $missing $fold $p1 $variants[1]) -ceq 'parent-missing')
  $missing.files.Add('node_modules',[pscustomobject]@{size=1;sha=('a'*64)});$fold=NewNpmRenameFoldedManifest $missing
  Need ((ClassifyNpmSourceRoleMetadata $missing $fold $p1 $variants[1]) -ceq 'parent-kind')
  $missing=SourceRoleModel;$null=$missing.dirs.Add('NODE_MODULES');$fold=NewNpmRenameFoldedManifest $missing
  Need ((ClassifyNpmSourceRoleMetadata $missing $fold $p1 $variants[1]) -ceq 'parent-fold')
  $own=[pscustomobject]@{signatureOnlyVerified=$true;admitted=$true;released=$false;childPending=$false;homePending=$false;ringPending=$false;materializePending=$false;
    electronData=$null;npmData=$null;npmTarData=$null}
  $stage=[pscustomobject]@{owner=$own;admitted=$false;builderStarted=$false;builderClosed=$false;nodePath=$null;npm=$null;local=$null;roam=$null;temp=$null;
    usercfg=$null;globalcfg=$null;npmCache=$null;cachePath=$null;archive=$null}
  CheckNpmSourceRoleAuditStage $stage $false
  $own.childPending=$true;Refuse {CheckNpmSourceRoleAuditStage $stage $false};$own.childPending=$false
  $own.npmData=@{};Refuse {CheckNpmSourceRoleAuditStage $stage $false};$own.npmData=$null
  $stage.nodePath='synthetic';Refuse {CheckNpmSourceRoleAuditStage $stage $false};$stage.nodePath=$null
  $own.released=$true;Refuse {CheckNpmSourceRoleAuditStage $stage $false};CheckNpmSourceRoleAuditStage $stage $true
  # Exact separate representation diagnostic: no LF/mixed fallback.
  $zipSha='f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3'
  $fixedCrlf=GetNpmSignedWindowsRenameOptionPins
  Need ($fixedCrlf.Count -eq 31)
  for($j=0;$j -lt 31;$j++){
    $p=$fixedCrlf[$j];$alt=$variants[$j+1]
    Need ($p[0] -ceq $roles[$j][0] -and $p[1] -eq $alt.size -and $p[2] -ceq $alt.sha)
  }
  CheckNpmSignedWindowsRenameManifest $model $zipSha
  Refuse {CheckNpmSignedWindowsRenameManifest $model ('0'*64)}
  $model.files[$leaf].size=$p1[1];$model.files[$leaf].sha=$p1[2]
  Refuse {CheckNpmSignedWindowsRenameManifest $model $zipSha}
  foreach($p in $roles){$model.files[$p[0]].size=$p[1];$model.files[$p[0]].sha=$p[2]}
  Refuse {CheckNpmSignedWindowsRenameManifest $model $zipSha}
  foreach($p in $fixedCrlf){$model.files[$p[0]].size=$p[1];$model.files[$p[0]].sha=$p[2]}
  $model.files[$leaf].sha='0'*64;Refuse {CheckNpmSignedWindowsRenameManifest $model $zipSha}
  $model.files[$leaf].sha=$variants[1].sha
  $null=$model.files.Remove($leaf);Refuse {CheckNpmSignedWindowsRenameManifest $model $zipSha}
  # Exact separate public source-table transport pure data controls only.
  $helperRaw=[Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'getter-source-ciphertext.ps1')))
  $htok=$null;$herr=$null;$hast=[System.Management.Automation.Language.Parser]::ParseInput($helperRaw,[ref]$htok,[ref]$herr);Need ($herr.Count -eq 0)
  $hdefs=[Collections.Generic.List[string]]::new()
  foreach($name in @('GetGetterRecipientDer','ParseGetterSpkiGeometry','AssertGetterJsonTree','GetGetterStrictText','CheckGetterDescriptor','GetterWriteBytes','GetterWriteLength','GetterAscii','CheckGetterTarCore')){
    $found=@($hast.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$false))
    Need ($found.Count -eq 1);$hdefs.Add($found[0].Extent.Text)
  }
  . ([scriptblock]::Create(($hdefs -join [char]10)))
  $pub=GetGetterRecipientDer;$params=ParseGetterSpkiGeometry $pub
  Need ($params.Modulus.Length -eq 384 -and [Convert]::ToHexString($params.Exponent) -ceq '010001' -and $null -eq $params.D)
  foreach($badAt in @(0,9,19,24,29,32,33,416,417,421)){
    $bad=[byte[]]$pub.Clone()
    if($badAt -eq 33){$bad[$badAt]=$bad[$badAt] -band 127}
    elseif($badAt -eq 416){$bad[$badAt]=$bad[$badAt] -band 254}
    else{$bad[$badAt]=$bad[$badAt] -bxor 1}
    Refuse {ParseGetterSpkiGeometry $bad}
  }
  Refuse {ParseGetterSpkiGeometry ([byte[]]$pub[0..420])}
  CheckGetterDescriptor (GetterAscii '{"name":"@electron/get","version":"3.1.0"}')
  Refuse {CheckGetterDescriptor (GetterAscii '{"name":"@electron/get","name":"@electron/get","version":"3.1.0"}')}
  Refuse {CheckGetterDescriptor (GetterAscii '{"name":"@electron/get","version":"3.1.1"}')}
  Refuse {GetGetterStrictText ([byte[]]@(239,187,191,65))}
  Refuse {GetGetterStrictText ([byte[]]@(65,0,66))}
  Refuse {GetGetterStrictText ([byte[]]@(255))}
  $mem=[IO.MemoryStream]::new()
  try{
    GetterWriteLength $mem 66051;Need ([Convert]::ToHexString($mem.ToArray()) -ceq '00010203')
    Refuse {GetterWriteLength $mem -1};Refuse {GetterWriteLength $mem 2097153}
  }finally{$mem.Dispose()}
  Refuse {GetterAscii ([string][char]13)}
  $coreHeader=[byte[]]::new(512);CheckGetterTarCore $coreHeader
  $coreHeader[100]=56;Refuse {CheckGetterTarCore $coreHeader};$coreHeader[100]=0
  $coreHeader[265]=127;Refuse {CheckGetterTarCore $coreHeader};$coreHeader[265]=0
  $coreHeader[337]=120;Refuse {CheckGetterTarCore $coreHeader};$coreHeader[337]=0
  CheckGetterTarCore $coreHeader
  [Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_PURE_OK effects=false')
}catch{[Console]::WriteLine('HUB_REGISTRY_TIMING_PROVENANCE_PURE_REFUSED');exit 1}
