# Dormant source-only Node 24.22.0 Windows x64 build-tool provenance library.
# Dot sourcing defines functions only. No download, process, or file action at top level.
# Future reviewed same-job caller owns a private empty protected data directory.
function NeedNodeProof([bool]$ok){if(-not $ok){throw 'node-provenance-refused'}}
function HashNodeBytes([byte[]]$raw){[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant()}
function StreamNodeHash($stream,[long]$size,[long]$cap){
  NeedNodeProof ($size -ge 0 -and $size -le $cap)
  $hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
  try{
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $size){
      $n=$stream.Read($buf,0,[int][Math]::Min($buf.Length,$size-$at));NeedNodeProof ($n -gt 0)
      $hash.AppendData($buf,0,$n);$at+=$n
    }
    NeedNodeProof ($stream.ReadByte() -eq -1)
    return [Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
  }finally{$hash.Dispose()}
}
function PlainNodePath([string]$p,[bool]$dir){
  NeedNodeProof ([IO.Path]::IsPathFullyQualified($p) -and [IO.Path]::GetFullPath($p) -ceq $p)
  $i=Get-Item -LiteralPath $p -Force
  NeedNodeProof ($i.PSIsContainer -eq $dir -and -not ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $i.FullName -ceq $p)
  $q=[IO.Path]::GetDirectoryName($p)
  while($q){$parent=Get-Item -LiteralPath $q -Force;NeedNodeProof ($parent.PSIsContainer -and -not ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint));$q=[IO.Path]::GetDirectoryName($q)}
  return $i
}
function FixedNodeFetch([string]$role,[string]$root){
  # No caller-provided destination or URL. Exact public Node/NodeJS source only.
  switch -CaseSensitive ($role) {
    'keyring' {$url='https://raw.githubusercontent.com/nodejs/release-keys/aa9c60e03ede6da1e133786ee621a6083b3a5e71/gpg/pubring.kbx';$name='node-release-keyring.kbx';$cap=96390;$exact=96390}
    'signed-shas' {$url='https://nodejs.org/download/release/v24.22.0/SHASUMS256.txt.asc';$name='SHASUMS256.txt.asc';$cap=8192;$exact=0}
    'win-x64-zip' {$url='https://nodejs.org/download/release/v24.22.0/node-v24.22.0-win-x64.zip';$name='node-v24.22.0-win-x64.zip';$cap=67108864;$exact=0}
    default {throw 'node-provenance-refused'}
  }
  $null=PlainNodePath $root $true
  $path=Join-Path $root $name
  NeedNodeProof (-not (Test-Path -LiteralPath $path))
  $handler=[Net.Http.HttpClientHandler]::new();$handler.AllowAutoRedirect=$false;$handler.UseCookies=$false
  $handler.UseDefaultCredentials=$false;$handler.Credentials=$null;$handler.UseProxy=$false
  $client=[Net.Http.HttpClient]::new($handler);$client.Timeout=[TimeSpan]::FromSeconds(180)
  $cancel=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(180))
  $resp=$null;$body=$null;$f=$null
  try{
    $resp=$client.GetAsync($url,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()
    NeedNodeProof ([int]$resp.StatusCode -eq 200 -and $resp.RequestMessage.RequestUri.AbsoluteUri -ceq $url -and
      $null -eq $resp.Headers.Location -and $resp.Content.Headers.ContentEncoding.Count -eq 0)
    $size=$resp.Content.Headers.ContentLength
    NeedNodeProof ($null -ne $size -and $size -gt 0 -and $size -le $cap -and ($exact -eq 0 -or $size -eq $exact))
    $body=$resp.Content.ReadAsStreamAsync($cancel.Token).GetAwaiter().GetResult()
    $f=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $size){
      $n=$body.ReadAsync($buf,0,[int][Math]::Min($buf.Length,$size-$at),$cancel.Token).GetAwaiter().GetResult();NeedNodeProof ($n -gt 0)
      $f.Write($buf,0,$n);$at+=$n
    }
    NeedNodeProof ($body.ReadAsync($buf,0,1,$cancel.Token).GetAwaiter().GetResult() -eq 0 -and -not $cancel.IsCancellationRequested)
    $f.Flush($true);NeedNodeProof ($f.Length -eq $size);$f.Dispose();$f=$null
    return [pscustomobject]@{path=$path;bytes=[long]$size}
  }finally{
    if($null -ne $f){$f.Dispose()};if($null -ne $body){$body.Dispose()};if($null -ne $resp){$resp.Dispose()}
    $cancel.Dispose();$client.Dispose()
  }
}
function NodeProofReader($s,[int]$cap){[pscustomobject]@{stream=$s;buf=[byte[]]::new($cap+1);at=0;task=$null;done=$false}}
function PumpNodeProof($r){
  if($r.done){return}
  if($null -ne $r.task -and $r.task.IsCompleted){
    $n=$r.task.GetAwaiter().GetResult();$r.task=$null
    if($n -eq 0){$r.done=$true;return}
    $r.at+=$n;NeedNodeProof ($r.at -lt $r.buf.Length)
  }
  if($null -eq $r.task){$r.task=$r.stream.ReadAsync($r.buf,$r.at,$r.buf.Length-$r.at)}
}
# Nonzero exit diagnostics only; no status payload, key ID, error code, path,
# process output, or byte count can escape. Never used for acceptance.
function ClassifyNodeSignatureFailure([byte[]]$buf,[int]$count){
  if($count -eq 0){return 'empty-status'}
  if($count -lt 0 -or $count -gt 16384 -or $count -gt $buf.Length){return 'invalid-frame'}
  try{$status=[Text.UTF8Encoding]::new($false,$true).GetString($buf,0,$count)}catch{return 'invalid-frame'}
  $lines=$status.Replace("`r`n","`n").Split("`n")
  if($lines.Length -lt 2 -or $lines.Length -gt 257 -or $lines[-1] -cne ''){return 'invalid-frame'}
  $known=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach($line in $lines[0..($lines.Length-2)]){
    if(-not ($line -cmatch '\A\[GNUPG:\] ([A-Z_]+)(?: [^\x00-\x1f\x7f]*)?\z')){return 'invalid-frame'}
    $tag=$Matches[1]
    switch -CaseSensitive ($tag){
      'NEWSIG' {}
      'KEY_CONSIDERED' {}
      'SIG_ID' {}
      'GOODSIG' {}
      'VALIDSIG' {}
      'PLAINTEXT' {}
      'PLAINTEXT_LENGTH' {}
      'ERRSIG' {$null=$known.Add('signature-error')}
      'NO_PUBKEY' {$null=$known.Add('no-public-key')}
      'BADSIG' {$null=$known.Add('bad-signature')}
      'EXPSIG' {$null=$known.Add('expired-signature')}
      'EXPKEYSIG' {$null=$known.Add('expired-key-signature')}
      'REVKEYSIG' {$null=$known.Add('revoked-key-signature')}
      'KEYEXPIRED' {$null=$known.Add('key-expired-status')}
      'KEYREVOKED' {$null=$known.Add('key-revoked-status')}
      'NODATA' {$null=$known.Add('no-data')}
      'FAILURE' {$null=$known.Add('failure-status')}
      'ERROR' {$null=$known.Add('error-status')}
      'UNEXPECTED' {$null=$known.Add('unexpected-status')}
      default {return 'unknown-status-tag'}
    }
  }
  # GnuPG documents NO_PUBKEY following ERRSIG, not a second independent cause.
  if($known.Contains('no-public-key')){$null=$known.Remove('signature-error')}
  # Generic FAILURE/ERROR do not erase a more specific observed status class.
  $specific=@($known|Where-Object {$_ -cne 'failure-status' -and $_ -cne 'error-status'})
  if($specific.Count -gt 1){return 'multiple-status-classes'}
  if($specific.Count -eq 1){return [string]$specific[0]}
  if($known.Count -gt 1){return 'multiple-status-classes'}
  if($known.Count -eq 1){return [string](@($known)[0])}
  return 'no-failure-status'
}
# Only called after the original bounded nonzero no-public-key classifier.
# Report expected public long-ID equality and exact error LOCATION presence;
# no status payload, key ID, private path, numeric error or exit code leaves.
function NodeNoPublicKeyFacts([byte[]]$buf,[int]$count){
  if($count -le 0 -or $count -gt 16384 -or $count -gt $buf.Length){return 'id-unknown-resource-unknown-other-unknown'}
  try{$status=[Text.UTF8Encoding]::new($false,$true).GetString($buf,0,$count)}catch{return 'id-unknown-resource-unknown-other-unknown'}
  $lines=$status.Replace("`r`n","`n").Split("`n")
  if($lines.Length -lt 2 -or $lines.Length -gt 257 -or $lines[-1] -cne ''){return 'id-unknown-resource-unknown-other-unknown'}
  $id='unknown';$idCount=0;$resource='no';$other='no'
  foreach($line in $lines[0..($lines.Length-2)]){
    if(-not ($line -cmatch '\A\[GNUPG:\] ([A-Z_]+)(?: ([^\x00-\x1f\x7f]*))?\z')){return 'id-unknown-resource-unknown-other-unknown'}
    $tag=$Matches[1];$payload=if($Matches.Count -eq 3){$Matches[2]}else{''}
    if($tag -ceq 'NO_PUBKEY'){
      $idCount++
      if($idCount -eq 1 -and $payload -cmatch '\A[0-9A-F]{16}\z'){
        $id=if($payload -ceq 'C43CEC45C17AB93C'){'expected'}else{'other'}
      }else{$id='unknown'}
    }elseif($tag -ceq 'ERROR'){
      if($payload -cmatch '\A([A-Za-z0-9_]+) [0-9]+(?: [^\x00-\x1f\x7f]*)?\z'){
        if($Matches[1] -ceq 'add_keyblock_resource'){$resource='yes'}else{$other='yes'}
      }else{if($resource -ceq 'no'){$resource='unknown'};if($other -ceq 'no'){$other='unknown'}}
    }elseif($tag -ceq 'FAILURE'){$other='yes'}
  }
  if($idCount -ne 1){$id='unknown'}
  return ('id-'+$id+'-resource-'+$resource+'-other-'+$other)
}
function ParseNodeSignatureStatus([string]$status,$owner=$null){
  if($null -ne $owner){$owner.phase='node-signature-status-frame'}
  $primary='C82FA3AE1CBEDC6BE46B9360C43CEC45C17AB93C';$id=$primary.Substring(24)
  NeedNodeProof ($status.Length -gt 0 -and $status.Length -le 16384)
  $lines=$status.Replace("`r`n","`n").Split("`n");NeedNodeProof ($lines[-1] -ceq '')
  $news=0;$good=0;$valid=0;$sigId=0
  foreach($line in $lines[0..($lines.Length-2)]){
    if($null -ne $owner){$owner.phase='node-signature-status-line'}
    NeedNodeProof ($line -cmatch '\A\[GNUPG:\] ([A-Z_]+)(?: ([\x20-\x7e]*))?\z')
    $tag=$Matches[1];$payload=if($Matches.Count -gt 2){$Matches[2]}else{''}
    switch -CaseSensitive ($tag){
      'NEWSIG' {if($null -ne $owner){$owner.phase='node-signature-status-newsig'};$news++;NeedNodeProof ($news -eq 1 -and $good -eq 0 -and $valid -eq 0)}
      'KEY_CONSIDERED' {if($null -ne $owner){$owner.phase='node-signature-status-key-considered'};NeedNodeProof ($payload -cmatch ('\A'+$primary+' [0-9]+\z'))}
      'SIG_ID' {if($null -ne $owner){$owner.phase='node-signature-status-sig-id'};$sigId++;NeedNodeProof ($news -eq 1 -and $sigId -eq 1 -and $payload -cmatch '\A[\x21-\x7e]+ [0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]+\z')}
      'GOODSIG' {if($null -ne $owner){$owner.phase='node-signature-status-goodsig'};$good++;NeedNodeProof ($news -eq 1 -and $good -eq 1 -and $payload.StartsWith($id+' ',[StringComparison]::Ordinal))}
      'VALIDSIG' {
        if($null -ne $owner){$owner.phase='node-signature-status-validsig-order'}
        $valid++;NeedNodeProof ($news -eq 1 -and $good -eq 1 -and $valid -eq 1)
        if($null -ne $owner){$owner.phase='node-signature-status-validsig-fields'}
        $v=$payload.Split(' ');NeedNodeProof ($v.Length -eq 10)
        if($null -ne $owner){$owner.phase='node-signature-status-validsig-issuer'}
        NeedNodeProof ($v[0] -ceq $primary -and $v[9] -ceq $primary)
        if($null -ne $owner){$owner.phase='node-signature-status-validsig-metadata'}
        NeedNodeProof ($v[1] -cmatch '\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z' -and $v[2] -cmatch '\A[1-9][0-9]{0,19}\z' -and
          $v[3] -cmatch '\A[0-9]+\z' -and $v[4] -ceq '4' -and $v[5] -ceq '0' -and $v[6] -cmatch '\A[0-9]+\z')
        if($null -ne $owner){$owner.phase='node-signature-status-validsig-algorithm'}
        NeedNodeProof ($v[7] -ceq '8' -and $v[8] -ceq '01')
      }
      'PLAINTEXT' {if($null -ne $owner){$owner.phase='node-signature-status-plaintext'};NeedNodeProof ($payload -cmatch '\A[0-9]+ [0-9]+(?: [\x20-\x7e]*)?\z')}
      'PLAINTEXT_LENGTH' {if($null -ne $owner){$owner.phase='node-signature-status-plaintext-length'};NeedNodeProof ($payload -cmatch '\A[0-9]+\z')}
      default {if($null -ne $owner){$owner.phase='node-signature-status-unexpected'};throw 'node-provenance-refused'}
    }
  }
  if($null -ne $owner){$owner.phase='node-signature-status-count'}
  NeedNodeProof ($news -eq 1 -and $good -eq 1 -and $valid -eq 1 -and $sigId -eq 1)
}
function ParseNodeShas([string]$text,$owner=$null){
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-frame-count'}
  $lines=$text.Replace("`r`n","`n").Split("`n")
  # A complete final record may end at EOF; the cleartext signature separator
  # before the armor is not itself signed text (RFC 9580 section 7.1).
  $last=$lines.Count-1
  if($lines[-1] -ceq ''){$last--}
  NeedNodeProof ($last -ge 1 -and $last -le 126)
  $map=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  foreach($l in $lines[0..$last]){
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-row-grammar'}
    NeedNodeProof ($l -cmatch '\A([a-f0-9]{64})  ([A-Za-z0-9._/-]+)\z')
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-row-unique'}
    $map.Add($Matches[2],$Matches[1])
  }
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-zip'}
  NeedNodeProof ($map['node-v24.22.0-win-x64.zip'] -ceq 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3')
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-7z'}
  NeedNodeProof ($map['node-v24.22.0-win-x64.7z'] -ceq 'bde54a359b563133baa3338f02d2b0d54e7d9cc7d3a9ef6b33ee72936c12ed2a')
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-exe'}
  NeedNodeProof ($map['win-x64/node.exe'] -ceq 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c')
}
function HoldNodeProofFile($owner,[string]$path,[long]$size,[string]$sha,[long]$cap){
  $item=PlainNodePath $path $false;NeedNodeProof ($item.Length -eq $size)
  $row=[pscustomobject]@{path=$path;size=$size;sha=$sha;stream=$null;handle=$null}
  $owner.held.Add($row) # provisional custody; failure must retain this owner
  $row.stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $row.handle=$row.stream.SafeFileHandle;NeedNodeProof (-not $row.handle.IsClosed -and -not $row.handle.IsInvalid -and $row.stream.Length -eq $size)
  NeedNodeProof ((StreamNodeHash $row.stream $size $cap) -ceq $sha);$row.stream.Position=0;return $row
}
# Strict fixed public keybox selection; never imports keys or drops any
# packet from selected certificate. Full whole-KBX and selected keyblock hashes
# are independently pinned; KBX geometry is not a signature verification.
function NodeKbxU16([byte[]]$b,[int]$o){
  NeedNodeProof ($o -ge 0 -and $o -le $b.Length-2)
  return [long]$b[$o]*256+[long]$b[$o+1]
}
function NodeKbxU32([byte[]]$b,[int]$o){
  NeedNodeProof ($o -ge 0 -and $o -le $b.Length-4)
  return [long]$b[$o]*16777216+[long]$b[$o+1]*65536+[long]$b[$o+2]*256+[long]$b[$o+3]
}
function NodeKbxSelect([byte[]]$raw,[string]$primary,[int]$expectedRecords){
  NeedNodeProof ($raw.Length -ge 32 -and $raw.Length -le 96390 -and $primary -cmatch '\A[A-F0-9]{40}\z' -and $expectedRecords -ge 2 -and $expectedRecords -le 31)
  NeedNodeProof ((NodeKbxU32 $raw 0) -eq 32 -and $raw[4] -eq 1 -and $raw[5] -eq 1 -and (NodeKbxU16 $raw 6) -eq 2 -and
    [Text.Encoding]::ASCII.GetString($raw,8,4) -ceq 'KBXf')
  $at=32;$records=1;$selected=$null
  while($at -lt $raw.Length){
    NeedNodeProof ($records -lt $expectedRecords -and $raw.Length-$at -ge 40)
    $len=NodeKbxU32 $raw $at
    NeedNodeProof ($len -ge 40 -and $len -le $raw.Length-$at -and $raw[$at+4] -eq 2 -and $raw[$at+5] -eq 1)
    $off=NodeKbxU32 $raw ($at+8);$size=NodeKbxU32 $raw ($at+12);$n=NodeKbxU16 $raw ($at+16);$width=NodeKbxU16 $raw ($at+18)
    NeedNodeProof ($n -ge 1 -and $n -le 64 -and $width -ge 28 -and 20+$n*$width -le $off -and
      $off -le $len-20 -and $size -ge 1 -and $size -le $len-20-$off)
    $fp=[Convert]::ToHexString($raw,($at+20),20)
    if($fp -ceq $primary){
      NeedNodeProof ($null -eq $selected -and (NodeKbxU16 $raw ($at+6)) -eq 0 -and $size -le 8192)
      $selected=[byte[]]::new([int]$size);[Array]::Copy($raw,[int]($at+$off),$selected,0,[int]$size)
    }
    $at+=[int]$len;$records++
  }
  NeedNodeProof ($at -eq $raw.Length -and $records -eq $expectedRecords -and $null -ne $selected)
  return ,$selected
}
# Exact observed local KBX keyblock roster, not a general trust-packet allowance.
# Old-format CTB and body lengths only; no key/trust packet body is embedded.
function NodeSelectedPacketRole([int]$index,[int]$head,[long]$length){
  $headers=@(153,176,180,176,137,176,180,176,137,176,137,176,180,176,137,176,185,137,176)
  $lengths=@(525,12,29,12,569,6,31,12,593,6,590,6,33,12,596,6,525,566,6)
  NeedNodeProof ($index -ge 0 -and $index -lt 19 -and $head -eq $headers[$index] -and $length -eq $lengths[$index])
}
function NodeKeyblockPrimary([byte[]]$raw,[bool]$selectedExact=$false){
  NeedNodeProof ($raw.Length -ge 4 -and $raw.Length -le 8192)
  if($selectedExact){NeedNodeProof ($raw.Length -eq 4180 -and (HashNodeBytes $raw) -ceq '87639b3cc21b7de6b233aa494b461328f4b012a3d696833a045908e620887a3e')}
  $at=0;$packets=0;$primary='';$signatures=0;$uids=0
  while($at -lt $raw.Length){
    NeedNodeProof ($packets -lt 128)
    $head=[int]$raw[$at];$at++;NeedNodeProof (($head -band 128) -eq 128)
    if(($head -band 64) -ne 0){
      $tag=$head -band 63;NeedNodeProof ($at -lt $raw.Length);$first=[int]$raw[$at];$at++
      if($first -lt 192){$n=[long]$first}
      elseif($first -le 223){NeedNodeProof ($at -lt $raw.Length);$n=[long](($first-192)*256+[int]$raw[$at]+192);$at++}
      elseif($first -eq 255){$n=NodeKbxU32 $raw $at;$at+=4}
      else{throw 'node-provenance-refused'}
    }else{
      $tag=($head -shr 2) -band 15;$kind=$head -band 3
      switch($kind){
        0 {NeedNodeProof ($at -lt $raw.Length);$n=[long]$raw[$at];$at++}
        1 {$n=NodeKbxU16 $raw $at;$at+=2}
        2 {$n=NodeKbxU32 $raw $at;$at+=4}
        default {throw 'node-provenance-refused'}
      }
    }
    NeedNodeProof ($n -ge 1 -and $n -le $raw.Length-$at)
    if($selectedExact){NodeSelectedPacketRole $packets $head $n}
    else{NeedNodeProof ($tag -in @(2,6,13,14,17))}
    if($tag -eq 6){
      NeedNodeProof ($packets -eq 0 -and $primary -ceq '' -and $n -le 65535 -and $raw[$at] -eq 4)
      $framed=[byte[]]::new([int]$n+3);$framed[0]=153;$framed[1]=[byte]($n -shr 8);$framed[2]=[byte]($n -band 255)
      [Array]::Copy($raw,$at,$framed,3,[int]$n)
      $primary=[Convert]::ToHexString([Security.Cryptography.SHA1]::HashData($framed))
    }else{NeedNodeProof ($packets -gt 0 -and $primary -cne '')}
    if($tag -eq 2){$signatures++}
    if($tag -eq 13){$uids++}
    $at+=[int]$n;$packets++
  }
  NeedNodeProof ($at -eq $raw.Length -and $primary -cmatch '\A[A-F0-9]{40}\z' -and $signatures -gt 0 -and $uids -gt 0)
  if($selectedExact){NeedNodeProof ($packets -eq 19 -and $signatures -eq 5 -and $uids -eq 3)}
  return $primary
}
function NodeSelectedRingHomeFacts([string]$gpgHomePath,[string]$leaf){
  $dir=PlainNodePath $gpgHomePath $true;$items=@([IO.Directory]::EnumerateFileSystemEntries($gpgHomePath))
  NeedNodeProof ($items.Count -eq 1 -and $items[0] -ceq $leaf)
  $file=PlainNodePath $leaf $false
  $a=Get-Acl -LiteralPath $gpgHomePath;$f=Get-Acl -LiteralPath $leaf
  # Named metadata snapshots, not native directory/file object identity proof.
  return [pscustomobject]@{dirCreation=$dir.CreationTimeUtc.Ticks;dirAttributes=[int]$dir.Attributes;dirAcl=$a.Sddl;
    fileCreation=$file.CreationTimeUtc.Ticks;fileWrite=$file.LastWriteTimeUtc.Ticks;fileAttributes=[int]$file.Attributes;fileAcl=$f.Sddl}
}
function NewNodeSelectedRing($owner,[string]$gpgHomePath,$heldKbx){
  $owner.phase='node-signature-keybox-held'
  NeedNodeProof ($heldKbx.size -eq 96390 -and $heldKbx.sha -ceq '2d5a087531d38843270f5e42961fb930f67f577d9c99028c05afce1c4e2ffe21' -and
    -not $heldKbx.handle.IsClosed -and -not $heldKbx.handle.IsInvalid -and $heldKbx.stream.Length -eq 96390)
  $heldKbx.stream.Position=0;$raw=[byte[]]::new(96390);$heldKbx.stream.ReadExactly($raw,0,$raw.Length)
  NeedNodeProof ($heldKbx.stream.ReadByte() -eq -1 -and (HashNodeBytes $raw) -ceq $heldKbx.sha);$heldKbx.stream.Position=0
  $owner.phase='node-signature-keybox-selection'
  $fp='C82FA3AE1CBEDC6BE46B9360C43CEC45C17AB93C';$block=NodeKbxSelect $raw $fp 31
  NeedNodeProof ($block.Length -eq 4180 -and (HashNodeBytes $block) -ceq '87639b3cc21b7de6b233aa494b461328f4b012a3d696833a045908e620887a3e')
  $owner.phase='node-signature-keyblock-primary'
  NeedNodeProof ((NodeKeyblockPrimary $block $true) -ceq $fp)
  $owner.phase='node-signature-ring-create'
  $null=PlainNodePath $gpgHomePath $true;NeedNodeProof (@([IO.Directory]::EnumerateFileSystemEntries($gpgHomePath)).Count -eq 0)
  $leaf=Join-Path $gpgHomePath 'selected-release.gpg';NeedNodeProof (-not (Test-Path -LiteralPath $leaf) -and -not $owner.ringPending)
  # Record pending custody before the exclusive writer. Unknown open/close
  # parks; no second write or reopen to substitute an uncertain acquisition.
  $owner.ringPending=$true
  $owner.ringWriter=[IO.File]::Open($leaf,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $h=$owner.ringWriter.SafeFileHandle;NeedNodeProof (-not $h.IsClosed -and -not $h.IsInvalid)
  $owner.ringWriter.Write($block,0,$block.Length);$owner.ringWriter.Flush($true);NeedNodeProof ($owner.ringWriter.Length -eq $block.Length)
  $owner.ringWriter.Dispose();NeedNodeProof ($h.IsClosed);$owner.ringPending=$false
  $owner.phase='node-signature-ring-held'
  $ring=HoldNodeProofFile $owner $leaf 4180 '87639b3cc21b7de6b233aa494b461328f4b012a3d696833a045908e620887a3e' 4180
  return [pscustomobject]@{row=$ring;source=$heldKbx;home=$gpgHomePath;facts=(NodeSelectedRingHomeFacts $gpgHomePath $leaf)}
}
function CheckNodeSelectedRing($ring){
  $r=$ring.row;$k=$ring.source
  NeedNodeProof ($r.path -ceq (Join-Path $ring.home 'selected-release.gpg') -and $r.size -eq 4180 -and
    $r.sha -ceq '87639b3cc21b7de6b233aa494b461328f4b012a3d696833a045908e620887a3e' -and
    $k.size -eq 96390 -and $k.sha -ceq '2d5a087531d38843270f5e42961fb930f67f577d9c99028c05afce1c4e2ffe21')
  $first=NodeSelectedRingHomeFacts $ring.home $r.path
  foreach($row in @($k,$r)){
    NeedNodeProof (-not $row.handle.IsClosed -and -not $row.handle.IsInvalid -and $row.stream.Length -eq $row.size)
    $item=PlainNodePath $row.path $false;NeedNodeProof ($item.Length -eq $row.size)
    $row.stream.Position=0;NeedNodeProof ((StreamNodeHash $row.stream $row.size 96390) -ceq $row.sha);$row.stream.Position=0
    NeedNodeProof ((Get-FileHash -LiteralPath $row.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $row.sha)
    $item=PlainNodePath $row.path $false;NeedNodeProof ($item.Length -eq $row.size)
  }
  $now=NodeSelectedRingHomeFacts $ring.home $r.path
  foreach($name in @('dirCreation','dirAttributes','dirAcl','fileCreation','fileWrite','fileAttributes','fileAcl')){
    NeedNodeProof ($first.$name -ceq $ring.facts.$name -and $now.$name -ceq $ring.facts.$name)
  }
}
function VerifyNodeSignatures($owner,[string]$root,$key,$signed,[string]$verifier,[string]$verifierSHA,[long]$verifierBytes){
  $owner.phase='node-signature-verifier-bind'
  NeedNodeProof ($owner.held.Count -gt 0 -and $owner.held[0].path -ceq $verifier -and $owner.held[0].sha -ceq $verifierSHA -and $owner.held[0].size -eq $verifierBytes)
  $owner.phase='node-signature-home-path'
  $gpgHomeDir=Join-Path $root 'gpg-home'
  $owner.phase='node-signature-home-absent'
  NeedNodeProof (-not (Test-Path -LiteralPath $gpgHomeDir))
  $owner.phase='node-signature-home-create'
  $owner.homePending=$true
  $null=New-Item -ItemType Directory -Path $gpgHomeDir
  $owner.phase='node-signature-home-created'
  $owner.homePending=$false
  $owner.phase='node-signature-home-dispatch'
  $ring=NewNodeSelectedRing $owner $gpgHomeDir $key
  $owner.phase='node-signature-ring-precheck';CheckNodeSelectedRing $ring
  $clear=Join-Path $root 'SHASUMS256.verified.txt'
  $owner.phase='node-signature-config'
  $relativeRing='gpg-home/selected-release.gpg'
  NeedNodeProof ([IO.Path]::GetFullPath($relativeRing,$root) -ceq $ring.row.path)
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$verifier;$psi.WorkingDirectory=$root;$psi.UseShellExecute=$false
  $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  foreach($arg in @('--homedir',$gpgHomeDir,'--keyring',$relativeRing,'--status-fd','1','--output',$clear,$signed.path)){$psi.ArgumentList.Add($arg)}
  $psi.Environment.Clear();$sys=[Environment]::SystemDirectory;$win=[IO.Path]::GetDirectoryName($sys)
  $psi.Environment['SystemRoot']=$win;$psi.Environment['WINDIR']=$win;$psi.Environment['PATH']=([IO.Path]::GetDirectoryName($verifier)+';'+$sys+';'+$win)
  $psi.Environment['TEMP']=$root;$psi.Environment['TMP']=$root;$psi.Environment['HOME']=$gpgHomeDir;$psi.Environment['GNUPGHOME']=$gpgHomeDir
  $owner.phase='node-signature-spawn'
  $owner.childPending=$true;$p=[Diagnostics.Process]::Start($psi);NeedNodeProof ($null -ne $p)
  $owner.phase='node-signature-child-bind'
  $owner.process=$p;$h=$p.SafeHandle;NeedNodeProof (-not $h.IsClosed -and -not $h.IsInvalid);$id=$p.Id;$ptr=$h.DangerousGetHandle();$p.StandardInput.Close()
  $owner.phase='node-signature-pipes'
  $out=NodeProofReader $p.StandardOutput.BaseStream 16384;$err=NodeProofReader $p.StandardError.BaseStream 16384
  $until=[Diagnostics.Stopwatch]::GetTimestamp()+[long]([Diagnostics.Stopwatch]::Frequency*30)
  while([Diagnostics.Stopwatch]::GetTimestamp() -lt $until){$owner.phase='node-signature-stdout';PumpNodeProof $out;$owner.phase='node-signature-stderr';PumpNodeProof $err;$owner.phase='node-signature-wait';if($out.done -and $err.done -and $p.HasExited){break};Start-Sleep -Milliseconds 20}
  NeedNodeProof ([Diagnostics.Stopwatch]::GetTimestamp() -lt $until -and $out.done -and $err.done -and $p.HasExited)
  $owner.phase='node-signature-retire-bind'
  $p.WaitForExit();$code=$p.ExitCode;NeedNodeProof ($p.Id -eq $id -and $p.Handle -eq $ptr -and $h.DangerousGetHandle() -eq $ptr)
  $owner.phase='node-signature-retire-close'
  $p.StandardOutput.Close();$p.StandardError.Close();$p.Dispose();NeedNodeProof ($h.IsClosed);$owner.childPending=$false
  $owner.phase='node-signature-ring-postcheck';CheckNodeSelectedRing $ring
  $owner.phase='node-signature-exit'
  if($code -ne 0){
    $category=ClassifyNodeSignatureFailure $out.buf $out.at
    $owner.phase='node-signature-exit-'+$category
    if($category -ceq 'no-public-key'){$owner.phase+='-'+(NodeNoPublicKeyFacts $out.buf $out.at)}
  }
  NeedNodeProof ($code -eq 0)
  $owner.phase='node-signature-status-utf8'
  ParseNodeSignatureStatus ([Text.UTF8Encoding]::new($false,$true).GetString($out.buf,0,$out.at)) $owner
  # gpgv informational stderr stays private, never consumed as a success proof.
  $owner.phase='node-signature-clear-path'
  $i=PlainNodePath $clear $false;NeedNodeProof ($i.Length -gt 0 -and $i.Length -le 8192)
  $owner.phase='node-signature-clear-read'
  $raw=[IO.File]::ReadAllBytes($clear);NeedNodeProof ($raw.Length -eq $i.Length)
  $owner.phase='node-signature-clear-hold'
  $null=HoldNodeProofFile $owner $clear $raw.Length (HashNodeBytes $raw) 8192
  $owner.phase='node-signature-clear-shas'
  ParseNodeShas ([Text.UTF8Encoding]::new($false,$true).GetString($raw)) $owner
}
function ValidateNodeZipName([string]$name,$owner=$null,[string]$tarRole=''){
  if($null -ne $owner){$owner.phase='npm-tar-win-name-length'}
  NeedNodeProof ($name.Length -gt 0 -and $name.Length -le 1024)
  if($null -ne $owner){$owner.phase='npm-tar-win-name-ascii'}
  NeedNodeProof ($name -cmatch '\A[\x20-\x7e]+\z')
  if($null -ne $owner){$owner.phase='npm-tar-win-name-forbidden'}
  NeedNodeProof ($name -notmatch '[\\:"<>|?*]')
  if($null -ne $owner){$owner.phase='npm-tar-win-name-leading'}
  NeedNodeProof (-not $name.StartsWith('/'))
  if($null -ne $owner){$owner.phase='npm-tar-win-name-double'}
  NeedNodeProof (-not $name.Contains('//'))
  foreach($part in $name.TrimEnd('/').Split('/')){
    if($null -ne $owner){$owner.phase='npm-tar-win-component-empty'}
    NeedNodeProof ($part.Length -gt 0)
    if($null -ne $owner){
      $owner.phase='npm-tar-win-component-dot'
      if($tarRole -ceq 'root'){
        if($part -ceq '.'){$owner.phase='npm-tar-root-dot'}
        elseif($part -ceq '..'){$owner.phase='npm-tar-root-dotdot'}
      }elseif($tarRole -ceq 'remainder'){
        if($part -ceq '.'){$owner.phase='npm-tar-remainder-dot'}
        elseif($part -ceq '..'){$owner.phase='npm-tar-remainder-dotdot'}
      }
    }
    NeedNodeProof ($part -cne '.' -and $part -cne '..')
    if($null -ne $owner){$owner.phase='npm-tar-win-component-tail'}
    NeedNodeProof ($part -notmatch '[. ]$')
    if($null -ne $owner){$owner.phase='npm-tar-win-component-reserved'}
    NeedNodeProof ($part -notmatch '\A(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|\z)')
  }
}
function ReadNodeZipManifest($zipRow){
  $files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  $explicit=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $rootPrefix='node-v24.22.0-win-x64/';$total=[long]0
  $zip=[IO.Compression.ZipArchive]::new($zipRow.stream,[IO.Compression.ZipArchiveMode]::Read,$true)
  try{
    NeedNodeProof ($zip.Entries.Count -gt 0 -and $zip.Entries.Count -le 30000)
    foreach($entry in $zip.Entries){
      $name=$entry.FullName;ValidateNodeZipName $name
      NeedNodeProof ($name.StartsWith($rootPrefix,[StringComparison]::Ordinal) -and $explicit.Add($name))
      $isDir=$name.EndsWith('/');$attr=[uint32]([int64]$entry.ExternalAttributes -band 4294967295L);$unix=($attr -shr 16) -band 0xf000
      NeedNodeProof (($attr -band 0x400) -eq 0 -and (($attr -band 0x10) -eq 0 -or $isDir) -and ($unix -eq 0 -or ($isDir -and $unix -eq 0x4000) -or (-not $isDir -and $unix -eq 0x8000)))
      $rel=$name.Substring($rootPrefix.Length).TrimEnd('/')
      if($rel -ceq ''){NeedNodeProof ($isDir -and $entry.Length -eq 0);continue}
      $parts=$rel.Split('/');NeedNodeProof ($parts.Length -le 40)
      for($i=1;$i -lt $parts.Length;$i++){$d=($parts[0..($i-1)] -join '/');if($dirs.Add($d)){NeedNodeProof ($fold.Add($d))}}
      if($isDir){
        NeedNodeProof ($entry.Length -eq 0 -and -not $files.ContainsKey($rel))
        if($dirs.Add($rel)){NeedNodeProof ($fold.Add($rel))}
      }else{
        NeedNodeProof ($fold.Add($rel) -and $entry.Length -ge 0 -and $entry.Length -le 134217728 -and $total -le 536870912-$entry.Length)
        $total+=$entry.Length;$stream=$entry.Open()
        try{$sha=StreamNodeHash $stream $entry.Length 134217728}finally{$stream.Dispose()}
        $files.Add($rel,[pscustomobject]@{size=[long]$entry.Length;sha=$sha})
      }
    }
  }finally{$zip.Dispose();$zipRow.stream.Position=0}
  NeedNodeProof ($files.ContainsKey('node.exe') -and $files['node.exe'].sha -ceq 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c' -and
    $files.ContainsKey('node_modules/npm/bin/npm-cli.js') -and $files.Count -gt 1)
  return [pscustomobject]@{files=$files;dirs=$dirs;bytes=$total}
}
# Private disposable named custody only. No native directory object ID or
# continuous writer-to-reader file-object/hostile same-principal proof.
function NodePrivateAclFacts($acl,[string]$sid,[bool]$dir){
  NeedNodeProof ($acl.AreAccessRulesProtected -and $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ceq $sid)
  $rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  NeedNodeProof ($rules.Count -eq 2)
  $inherit=if($dir){[Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit}else{[Security.AccessControl.InheritanceFlags]::None}
  foreach($principal in @($sid,'S-1-5-18')){
    $rr=@($rules|Where-Object{$_.IdentityReference.Value -ceq $principal})
    NeedNodeProof ($rr.Count -eq 1 -and -not $rr[0].IsInherited -and $rr[0].AccessControlType -eq 'Allow' -and
      $rr[0].FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl -and
      $rr[0].InheritanceFlags -eq $inherit -and $rr[0].PropagationFlags -eq 'None')
  }
  return $acl.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Owner -bor [Security.AccessControl.AccessControlSections]::Access)
}
function NodePrivateNamedFacts([string]$p,[string]$sid,[bool]$dir){
  $i=PlainNodePath $p $dir
  $acl=NodePrivateAclFacts (Get-Acl -LiteralPath $p) $sid $dir
  $j=PlainNodePath $p $dir
  NeedNodeProof ($i.CreationTimeUtc.Ticks -eq $j.CreationTimeUtc.Ticks -and $i.Attributes -eq $j.Attributes)
  $length=if($dir){-1L}else{[long]$i.Length};$written=if($dir){-1L}else{$i.LastWriteTimeUtc.Ticks}
  if(-not $dir){NeedNodeProof ($i.Length -eq $j.Length -and $i.LastWriteTimeUtc.Ticks -eq $j.LastWriteTimeUtc.Ticks)}
  return [pscustomobject]@{path=$p;dir=$dir;created=$i.CreationTimeUtc.Ticks;attributes=$i.Attributes;acl=$acl;size=$length;written=$written}
}
function CheckNodePrivateFacts($owner,$facts){
  $now=NodePrivateNamedFacts $facts.path $owner.materializeSid $facts.dir
  foreach($name in @('path','dir','created','attributes','acl','size','written')){NeedNodeProof ($now.$name -ceq $facts.$name)}
}
function NewNodePrivateDirectory($owner,[string]$path){
  NeedNodeProof ($owner.materializePending -and -not $owner.materializeFacts.ContainsKey($path) -and -not (Test-Path -LiteralPath $path))
  $parent=[IO.Path]::GetDirectoryName($path)
  NeedNodeProof ($owner.materializeFacts.ContainsKey($parent))
  CheckNodePrivateFacts $owner $owner.materializeFacts[$parent]
  # PrivateBuildDir uses New-Item once and exact protected current-owner/SYSTEM ACL.
  # No atomic native directory identity claim; unknown outcome parks.
  $owner.materializeName=$path
  PrivateBuildDir $path
  NeedNodeProof (@([IO.Directory]::EnumerateFileSystemEntries($path)).Count -eq 0)
  $owner.materializeFacts.Add($path,(NodePrivateNamedFacts $path $owner.materializeSid $true))
  $owner.materializeName=$null
}
function MaterializeNodeToolcache($owner,$archive,[string]$dir,$manifest){
  NeedNodeProof ($owner.signatureOnlyVerified -and -not $owner.materializePending -and $null -eq $owner.materializeFacts -and
    $manifest.files.Count -gt 1 -and ($manifest.files.Count+$manifest.dirs.Count) -le 30000 -and
    $dir -ceq (Join-Path ([IO.Path]::GetDirectoryName($archive.path)) 'node-verified-24.22.0-x64') -and
    -not (Test-Path -LiteralPath $dir) -and -not (Test-Path -LiteralPath (Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64')))
  NeedNodeProof ($archive.sha -ceq 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3' -and
    -not $archive.handle.IsClosed -and -not $archive.handle.IsInvalid -and $archive.stream.Length -eq $archive.size)
  $archive.stream.Position=0;NeedNodeProof ((StreamNodeHash $archive.stream $archive.size 67108864) -ceq $archive.sha);$archive.stream.Position=0
  $owner.materializePending=$true
  $owner.materializeSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  NeedNodeProof ($owner.materializeSid -cne 'S-1-5-18')
  $owner.materializeFacts=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  $base=[IO.Path]::GetDirectoryName($dir)
  $owner.materializeFacts.Add($base,(NodePrivateNamedFacts $base $owner.materializeSid $true))
  $owner.phase='node-materialize-root'
  NewNodePrivateDirectory $owner $dir
  $owner.phase='node-materialize-directories'
  foreach($relative in @($manifest.dirs|Sort-Object @{Expression={($_.Split('/')).Length}},@{Expression={$_}})){
    ValidateNodeZipName $relative
    $path=Join-Path $dir ($relative.Replace('/','\'))
    NeedNodeProof ([IO.Path]::GetFullPath($path) -ceq $path -and $path.StartsWith($dir+'\',[StringComparison]::Ordinal))
    NewNodePrivateDirectory $owner $path
  }
  $owner.phase='node-materialize-zip-open'
  $owner.materializeZip=[IO.Compression.ZipArchive]::new($archive.stream,[IO.Compression.ZipArchiveMode]::Read,$true)
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);$prefix='node-v24.22.0-win-x64/'
  $sid=[Security.Principal.SecurityIdentifier]::new($owner.materializeSid);$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  foreach($entry in $owner.materializeZip.Entries){
    if($entry.FullName.EndsWith('/')){continue}
    $owner.phase='node-materialize-leaf-bind'
    NeedNodeProof ($entry.FullName.StartsWith($prefix,[StringComparison]::Ordinal))
    $rel=$entry.FullName.Substring($prefix.Length);ValidateNodeZipName $rel
    NeedNodeProof ($manifest.files.ContainsKey($rel) -and $seen.Add($rel))
    $facts=$manifest.files[$rel];NeedNodeProof ($entry.Length -eq $facts.size)
    $target=Join-Path $dir ($rel.Replace('/','\'));$parent=[IO.Path]::GetDirectoryName($target)
    NeedNodeProof ([IO.Path]::GetFullPath($target) -ceq $target -and $target.StartsWith($dir+'\',[StringComparison]::Ordinal) -and
      $owner.materializeFacts.ContainsKey($parent) -and -not $owner.materializeFacts.ContainsKey($target) -and -not (Test-Path -LiteralPath $target))
    CheckNodePrivateFacts $owner $owner.materializeFacts[$parent]
    $owner.materializeName=$target
    $owner.materializeInput=$entry.Open()
    $owner.materializeHash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
    # Explicit protected file owner/DACL at CreateNew, no share, no replacement.
    $sec=[Security.AccessControl.FileSecurity]::new();$sec.SetOwner($sid);$sec.SetAccessRuleProtection($true,$false)
    foreach($principal in @($sid,$system)){$sec.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'FullControl','Allow'))}
    $owner.phase='node-materialize-leaf-create'
    $rights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ReadPermissions
    $owner.materializeWriter=[IO.FileSystemAclExtensions]::Create([IO.FileInfo]::new($target),[IO.FileMode]::CreateNew,$rights,[IO.FileShare]::None,65536,[IO.FileOptions]::None,$sec)
    $owner.materializeHandle=$owner.materializeWriter.SafeFileHandle
    NeedNodeProof (-not $owner.materializeHandle.IsClosed -and -not $owner.materializeHandle.IsInvalid)
    $writerAcl=NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($owner.materializeWriter)) $owner.materializeSid $false
    $owner.phase='node-materialize-leaf-write'
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $facts.size){
      $n=$owner.materializeInput.Read($buf,0,[int][Math]::Min($buf.Length,$facts.size-$at));NeedNodeProof ($n -gt 0)
      $owner.materializeWriter.Write($buf,0,$n);$owner.materializeHash.AppendData($buf,0,$n);$at+=$n
    }
    NeedNodeProof ($owner.materializeInput.ReadByte() -eq -1 -and [Convert]::ToHexString($owner.materializeHash.GetHashAndReset()).ToLowerInvariant() -ceq $facts.sha)
    $owner.materializeWriter.Flush($true);NeedNodeProof ($owner.materializeWriter.Length -eq $facts.size)
    NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($owner.materializeWriter)) $owner.materializeSid $false) -ceq $writerAcl)
    $owner.phase='node-materialize-leaf-close'
    $owner.materializeWriter.Dispose();NeedNodeProof ($owner.materializeHandle.IsClosed)
    $owner.materializeWriter=$null;$owner.materializeHandle=$null
    $owner.materializeInput.Dispose();$owner.materializeInput=$null
    $owner.materializeHash.Dispose();$owner.materializeHash=$null
    $owner.phase='node-materialize-leaf-readback'
    $first=NodePrivateNamedFacts $target $owner.materializeSid $false
    NeedNodeProof ($first.acl -ceq $writerAcl -and $first.size -eq $facts.size)
    $held=HoldNodeProofFile $owner $target $facts.size $facts.sha 134217728
    NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($held.stream)) $owner.materializeSid $false) -ceq $first.acl)
    CheckNodePrivateFacts $owner $first;CheckNodePrivateFacts $owner $owner.materializeFacts[$parent]
    $owner.materializeFacts.Add($target,$first);$owner.materializeName=$null
  }
  $owner.phase='node-materialize-close'
  NeedNodeProof ($seen.Count -eq $manifest.files.Count)
  $owner.materializeZip.Dispose();$owner.materializeZip=$null;$archive.stream.Position=0
  NeedNodeProof ($owner.materializeFacts.Count -eq ($manifest.files.Count+$manifest.dirs.Count+2) -and
    $null -eq $owner.materializeName -and $null -eq $owner.materializeWriter -and $null -eq $owner.materializeHandle -and
    $null -eq $owner.materializeInput -and $null -eq $owner.materializeHash -and $null -eq $owner.materializeZip)
  $owner.phase='node-materialize-roster'
  MatchNodeToolcache $owner $dir $manifest $false
  foreach($row in $owner.materializeFacts.Values){CheckNodePrivateFacts $owner $row}
  $owner.materializePending=$false
}
function MatchNodeToolcache($owner,[string]$dir,$manifest,[bool]$hold){
  $seenFiles=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $seenDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $pending=[Collections.Generic.Stack[string]]::new();$pending.Push($dir)
  while($pending.Count -gt 0){
    $current=$pending.Pop();$null=PlainNodePath $current $true
    foreach($path in [IO.Directory]::EnumerateFileSystemEntries($current)){
      $relative=[IO.Path]::GetRelativePath($dir,$path).Replace('\','/');ValidateNodeZipName $relative
      $item=Get-Item -LiteralPath $path -Force;NeedNodeProof (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.FullName -ceq $path)
      if($item.PSIsContainer){
        NeedNodeProof ($manifest.dirs.Contains($relative) -and $seenDirs.Add($relative));$pending.Push($path)
      }else{
        NeedNodeProof ($manifest.files.ContainsKey($relative) -and $seenFiles.Add($relative))
        if($hold){$f=$manifest.files[$relative];$null=HoldNodeProofFile $owner $path $f.size $f.sha 134217728}
      }
    }
  }
  NeedNodeProof ($seenFiles.Count -eq $manifest.files.Count -and $seenDirs.Count -eq $manifest.dirs.Count)
}
function NewNodeProvenanceOwner {
  [pscustomobject]@{held=[Collections.Generic.List[object]]::new();childPending=$false;homePending=$false;ringPending=$false;ringWriter=$null;process=$null;materializePending=$false;materializeName=$null;materializeSid=$null;materializeFacts=$null;materializeZip=$null;materializeWriter=$null;materializeHandle=$null;materializeInput=$null;materializeHash=$null;electronData=$null;npmData=$null;npmTarData=$null;signatureOnlyVerified=$false;admitted=$false;released=$false;manifest=$null;toolRoot=$null;phase='initial'}
}
function AdmitNodeBuildTool($owner,[string]$root,[string]$toolRoot,[string]$mode,[string]$verifier,[string]$verifierSHA,[long]$verifierBytes){
  NeedNodeProof (-not $owner.admitted -and -not $owner.released -and $owner.held.Count -eq 0 -and -not $owner.childPending -and -not $owner.homePending -and -not $owner.ringPending)
  $expected=Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64'
  $private=Join-Path $root 'node-verified-24.22.0-x64'
  NeedNodeProof (($mode -ceq 'existing' -and $toolRoot -ceq $expected) -or ($mode -ceq 'private' -and $toolRoot -ceq $private))
  if($mode -ceq 'existing'){$null=PlainNodePath $toolRoot $true}else{NeedNodeProof (-not (Test-Path -LiteralPath $toolRoot) -and -not (Test-Path -LiteralPath $expected))}
  $null=PlainNodePath $root $true;NeedNodeProof (@([IO.Directory]::EnumerateFileSystemEntries($root)).Count -eq 0)
  $owner.phase='node-verifier';$fixed=Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'
  NeedNodeProof ($verifier -ceq $fixed -and $verifierSHA -cmatch '\A[a-f0-9]{64}\z' -and $verifierBytes -gt 0 -and $verifierBytes -le 536870912)
  # Admit the existing runner verifier before any request; no installation or fallback.
  $null=HoldNodeProofFile $owner $verifier $verifierBytes $verifierSHA 536870912
  $owner.phase='node-keyring';$key=FixedNodeFetch 'keyring' $root;$keyRaw=[IO.File]::ReadAllBytes($key.path)
  NeedNodeProof ($keyRaw.Length -eq 96390)
  $prefix=[Text.Encoding]::ASCII.GetBytes("blob 96390"+[char]0)
  NeedNodeProof ([Convert]::ToHexString([Security.Cryptography.SHA1]::HashData([byte[]]($prefix+$keyRaw))).ToLowerInvariant() -ceq '98360eda8f3320c64b6d1a4b0de430d292b81cc0')
  $heldKey=HoldNodeProofFile $owner $key.path $key.bytes '2d5a087531d38843270f5e42961fb930f67f577d9c99028c05afce1c4e2ffe21' 96390
  $owner.phase='node-shas';$signed=FixedNodeFetch 'signed-shas' $root;$signedRaw=[IO.File]::ReadAllBytes($signed.path)
  $null=HoldNodeProofFile $owner $signed.path $signed.bytes (HashNodeBytes $signedRaw) 8192
  $owner.phase='node-signature';VerifyNodeSignatures $owner $root $heldKey $signed $verifier $verifierSHA $verifierBytes
  # This same live verifier result is required before the previously selected ZIP.
  # The historical flag refers only to signature completion, not tool admission.
  $owner.phase='node-signature-only-verified';$owner.signatureOnlyVerified=$true
  # This independently verifies the equivalent official ZIP, not a claim that
  # actions/setup-node downloaded ZIP (x64 Windows uses 7z or existing cache).
  $owner.phase='node-archive';$zip=FixedNodeFetch 'win-x64-zip' $root
  $archive=HoldNodeProofFile $owner $zip.path $zip.bytes 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3' 67108864
  $owner.phase='node-inventory';$manifest=ReadNodeZipManifest $archive
  if($mode -ceq 'private'){$owner.phase='node-materialize';MaterializeNodeToolcache $owner $archive $toolRoot $manifest}
  $owner.phase='node-toolcache';MatchNodeToolcache $owner $toolRoot $manifest ($mode -ceq 'existing')
  $owner.manifest=$manifest;$owner.toolRoot=$toolRoot;$owner.admitted=$true
}
function RecheckNodeBuildTool($owner){
  NeedNodeProof ($owner.admitted -and -not $owner.released -and -not $owner.childPending -and -not $owner.homePending -and -not $owner.ringPending)
  NeedNodeProof (-not $owner.materializePending)
  MatchNodeToolcache $owner $owner.toolRoot $owner.manifest $false
  if($null -ne $owner.materializeFacts){foreach($facts in $owner.materializeFacts.Values){CheckNodePrivateFacts $owner $facts}}
  foreach($row in $owner.held){
    NeedNodeProof ($null -ne $row.stream -and -not $row.handle.IsClosed -and -not $row.handle.IsInvalid -and $row.stream.Length -eq $row.size)
    $item=PlainNodePath $row.path $false;NeedNodeProof ($item.Length -eq $row.size)
    $row.stream.Position=0;NeedNodeProof ((StreamNodeHash $row.stream $row.size 536870912) -ceq $row.sha)
    NeedNodeProof ((Get-FileHash -LiteralPath $row.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $row.sha);$row.stream.Position=0
    if($null -ne $owner.materializeFacts -and $owner.materializeFacts.ContainsKey($row.path)){
      $facts=$owner.materializeFacts[$row.path];NeedNodeProof (-not $facts.dir -and (NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($row.stream)) $owner.materializeSid $false) -ceq $facts.acl)
      CheckNodePrivateFacts $owner $facts
    }
  }
  if($null -ne $owner.materializeFacts){foreach($facts in $owner.materializeFacts.Values){CheckNodePrivateFacts $owner $facts}}
}
function ReleaseNodeBuildTool($owner){
  RecheckNodeBuildTool $owner
  foreach($row in $owner.held){$row.stream.Dispose();NeedNodeProof ($row.handle.IsClosed)}
  $owner.released=$true
}
