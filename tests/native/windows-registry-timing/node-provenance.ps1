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
function FixedNodeFetch([string]$role,[string]$root,$owner=$null){
  # No caller-provided destination or URL. Exact public Node/NodeJS source only.
  $keyDiag=$null -ne $owner -and $role -ceq 'keyring'
  if($keyDiag){$owner.phase='node-keyring-fetch-role'}
  switch -CaseSensitive ($role) {
    'keyring' {$url='https://api.github.com/repos/nodejs/release-keys/git/blobs/98360eda8f3320c64b6d1a4b0de430d292b81cc0';$name='node-release-keyring.kbx';$cap=96390;$exact=96390}
    'signed-shas' {$url='https://nodejs.org/download/release/v24.22.0/SHASUMS256.txt.asc';$name='SHASUMS256.txt.asc';$cap=8192;$exact=0}
    'win-x64-zip' {$url='https://nodejs.org/download/release/v24.22.0/node-v24.22.0-win-x64.zip';$name='node-v24.22.0-win-x64.zip';$cap=67108864;$exact=0}
    default {throw 'node-provenance-refused'}
  }
  if($keyDiag){$owner.phase='node-keyring-fetch-root'}
  $null=PlainNodePath $root $true
  $path=Join-Path $root $name
  if($keyDiag){$owner.phase='node-keyring-fetch-destination'}
  NeedNodeProof (-not (Test-Path -LiteralPath $path))
  if($keyDiag){$owner.phase='node-keyring-fetch-client'}
  $handler=[Net.Http.HttpClientHandler]::new();$handler.AllowAutoRedirect=$false;$handler.UseCookies=$false
  $handler.UseDefaultCredentials=$false;$handler.Credentials=$null;$handler.UseProxy=$false
  $client=[Net.Http.HttpClient]::new($handler);$client.Timeout=[TimeSpan]::FromSeconds(180)
  if($role -ceq 'keyring'){
    $client.DefaultRequestHeaders.Accept.ParseAdd('application/vnd.github.raw+json')
    $client.DefaultRequestHeaders.UserAgent.ParseAdd('Diagnostic-Hub-Node-Provenance/1.0')
    $client.DefaultRequestHeaders.Add('X-GitHub-Api-Version','2026-03-10')
  }
  $cancel=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(180))
  $resp=$null;$body=$null;$f=$null
  try{
    if($keyDiag){$owner.phase='node-keyring-fetch-request'}
    try{$resp=$client.GetAsync($url,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()}catch{
      if($keyDiag){
        $ex=$_.Exception
        for($i=0;$i -lt 4 -and $null -ne $ex;$i++){
          if($ex -is [OperationCanceledException]){$owner.phase='node-keyring-fetch-request-cancelled';break}
          if($ex -is [Net.Http.HttpRequestException]){$owner.phase='node-keyring-fetch-request-http'}
          $ex=$ex.InnerException
        }
      }
      throw
    }
    if($keyDiag){
      $owner.phase='node-keyring-fetch-status'
      $status=[int]$resp.StatusCode
      if($status -ge 300 -and $status -lt 400){$owner.phase='node-keyring-fetch-status-redirect'}
      elseif($status -eq 429){$owner.phase='node-keyring-fetch-status-rate'}
      elseif($status -in @(401,403)){$owner.phase='node-keyring-fetch-status-denied'}
      elseif($status -eq 404){$owner.phase='node-keyring-fetch-status-missing'}
      elseif($status -ge 500 -and $status -le 599){$owner.phase='node-keyring-fetch-status-server'}
    }
    NeedNodeProof ([int]$resp.StatusCode -eq 200)
    if($keyDiag){$owner.phase='node-keyring-fetch-uri'}
    NeedNodeProof ($resp.RequestMessage.RequestUri.AbsoluteUri -ceq $url)
    if($keyDiag){$owner.phase='node-keyring-fetch-location'}
    NeedNodeProof ($null -eq $resp.Headers.Location)
    if($keyDiag){$owner.phase='node-keyring-fetch-encoding'}
    NeedNodeProof ($resp.Content.Headers.ContentEncoding.Count -eq 0)
    if($keyDiag){$owner.phase='node-keyring-fetch-length'}
    $size=$resp.Content.Headers.ContentLength
    NeedNodeProof ($null -ne $size -and $size -gt 0 -and $size -le $cap -and ($exact -eq 0 -or $size -eq $exact))
    if($keyDiag){$owner.phase='node-keyring-fetch-body-stream'}
    $body=$resp.Content.ReadAsStreamAsync($cancel.Token).GetAwaiter().GetResult()
    if($keyDiag){$owner.phase='node-keyring-fetch-file-create'}
    $f=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $size){
      if($keyDiag){$owner.phase='node-keyring-fetch-body-read'}
      $n=$body.ReadAsync($buf,0,[int][Math]::Min($buf.Length,$size-$at),$cancel.Token).GetAwaiter().GetResult()
      if($keyDiag){$owner.phase='node-keyring-fetch-body-short'}
      NeedNodeProof ($n -gt 0)
      if($keyDiag){$owner.phase='node-keyring-fetch-file-write'}
      $f.Write($buf,0,$n);$at+=$n
    }
    if($keyDiag){$owner.phase='node-keyring-fetch-body-eof'}
    NeedNodeProof ($body.ReadAsync($buf,0,1,$cancel.Token).GetAwaiter().GetResult() -eq 0)
    if($keyDiag){$owner.phase='node-keyring-fetch-time'}
    NeedNodeProof (-not $cancel.IsCancellationRequested)
    if($keyDiag){$owner.phase='node-keyring-fetch-file-flush'}
    $f.Flush($true)
    if($keyDiag){$owner.phase='node-keyring-fetch-file-length'}
    NeedNodeProof ($f.Length -eq $size)
    if($keyDiag){$owner.phase='node-keyring-fetch-file-close'}
    $f.Dispose();$f=$null
    return [pscustomobject]@{path=$path;bytes=[long]$size}
  }finally{
    try{
      if($null -ne $f){$f.Dispose()};if($null -ne $body){$body.Dispose()};if($null -ne $resp){$resp.Dispose()}
      $cancel.Dispose();$client.Dispose()
    }catch{
      if($keyDiag){$owner.phase='node-keyring-fetch-dispose'}
      throw
    }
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
# Refusal-only classification of existing bounded, EOF-drained child output.
# No raw text, status arguments, key IDs, path, or numeric error code is emitted.
function ClassifyNodeSignatureNonzero([string]$status,[string]$diagnostic){
  if($status.Length -gt 16384 -or $diagnostic.Length -gt 16384){return 'bounded-output-unknown'}
  $tags=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  if($status.Length -gt 0){
    $lines=$status.Replace("`r`n","`n").Split("`n")
    if($lines[-1] -cne '' -or $lines.Count -gt 257){return 'status-frame-unknown'}
    foreach($line in $lines[0..($lines.Length-2)]){
      if($line -cnotmatch '\A\[GNUPG:\] ([A-Z_]+)(?: [\x20-\x7e]*)?\z'){return 'status-frame-unknown'}
      $tag=$Matches[1]
      if(@('NEWSIG','KEY_CONSIDERED','SIG_ID','GOODSIG','VALIDSIG','PLAINTEXT','PLAINTEXT_LENGTH','NO_PUBKEY','ERRSIG','BADSIG','EXPSIG','EXPKEYSIG','REVKEYSIG','KEYEXPIRED','KEYREVOKED','NODATA','UNEXPECTED','BADARMOR','ERROR','FAILURE','WARNING','NOTE','SUCCESS') -cnotcontains $tag){return 'status-tag-unknown'}
      $null=$tags.Add($tag)
    }
  }
  # Known, source-defined English GnuPG messages. These are observations only.
  # Unknown/localized messages remain unclassified, never accepted.
  $stderrKinds=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach($line in $diagnostic.Replace("`r`n","`n").Split("`n")){
    if($line -cmatch "\Agpgv: invalid key resource URL '[^\r\n]+'\z"){$null=$stderrKinds.Add('stderr-key-resource-url')}
    elseif($line -cmatch "\Agpgv: keyblock resource '[^\r\n]+': [^\r\n]+\z"){$null=$stderrKinds.Add('stderr-keyblock-resource')}
    elseif($line -cmatch "\Agpgv: can't open '[^\r\n]+': [^\r\n]+\z"){$null=$stderrKinds.Add('stderr-file-open')}
    elseif($line -cmatch '\Agpgv: verify signatures failed: [^\r\n]+\z'){$null=$stderrKinds.Add('stderr-verify-failed')}
  }
  # Fixed category-presence bits only; no payloads or numeric exit/error values.
  # Status order: NO_PUBKEY BADSIG EXPSIG EXPKEYSIG REVKEYSIG NODATA BADARMOR UNEXPECTED.
  # Stderr order: key-resource-url keyblock-resource file-open verify-failed.
  # Snapshot before the original verify-failed suppression, for mixed cases only.
  $statusBits=@(foreach($item in @('NO_PUBKEY','BADSIG','EXPSIG','EXPKEYSIG','REVKEYSIG','NODATA','BADARMOR','UNEXPECTED')){
    if($tags.Contains($item)){'1'}else{'0'}
  }) -join ''
  $stderrBits=@(foreach($item in @('stderr-key-resource-url','stderr-keyblock-resource','stderr-file-open','stderr-verify-failed')){
    if($stderrKinds.Contains($item)){'1'}else{'0'}
  }) -join ''
  $mixedKind='mixed-known-s'+$statusBits+'-e'+$stderrBits
  $specific=[Collections.Generic.List[string]]::new()
  foreach($item in @('NO_PUBKEY','BADSIG','EXPSIG','EXPKEYSIG','REVKEYSIG','NODATA','BADARMOR','UNEXPECTED')){
    if($tags.Contains($item)){$specific.Add($item.ToLowerInvariant().Replace('_','-'))}
  }
  $keyResource=$stderrKinds.Contains('stderr-key-resource-url') -or $stderrKinds.Contains('stderr-keyblock-resource')
  if($keyResource -and $specific.Count -eq 1 -and $specific[0] -ceq 'no-pubkey'){
    if($stderrKinds.Contains('stderr-key-resource-url') -and -not $stderrKinds.Contains('stderr-keyblock-resource')){return 'key-resource-url-no-pubkey'}
    if($stderrKinds.Contains('stderr-keyblock-resource') -and -not $stderrKinds.Contains('stderr-key-resource-url')){return 'keyblock-resource-no-pubkey'}
    return $mixedKind
  }
  if($specific.Count -gt 1){return $mixedKind}
  if($specific.Count -eq 1){
    if($keyResource -or $stderrKinds.Contains('stderr-file-open')){return $mixedKind}
    return ('tag-'+$specific[0])
  }
  if($stderrKinds.Count -gt 1 -and $stderrKinds.Contains('stderr-verify-failed')){$null=$stderrKinds.Remove('stderr-verify-failed')}
  if($stderrKinds.Count -gt 1){return $mixedKind}
  if($stderrKinds.Count -eq 1){foreach($kind in $stderrKinds){return $kind}}
  foreach($item in @('ERRSIG','ERROR','FAILURE')){
    if($tags.Contains($item)){return ('tag-'+$item.ToLowerInvariant())}
  }
  if($status.Length -eq 0){return 'status-empty'}
  return 'unclassified'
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
# Finite failure labels only; preserve all authenticated plaintext predicates.
function ParseNodeShas([string]$text,$owner=$null){
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-frame'}
  $normalized=$text.Replace("`r`n","`n");$lines=$normalized.Split("`n")
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-frame-count'}
  NeedNodeProof ($lines.Count -ge 3 -and $lines.Count -le 128)
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-frame-tail'}
  if($lines[-1] -cne ''){
    # RFC 9580 section 7.1 excludes the separator before the armored signature
    # from the signed message digest. The actual verifier output had no final LF.
    # Admit only the exact complete official v24.22.0 34-row canonical text in
    # this exceptional case, not arbitrary grammar-valid or truncated last rows.
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-frame-tail-nolf-count'}
    NeedNodeProof ($lines.Count -eq 34)
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-frame-tail-nolf-content'}
    $canonical=[Text.UTF8Encoding]::new($false,$true).GetBytes($normalized)
    NeedNodeProof ($canonical.Length -eq 3170 -and (HashNodeBytes $canonical) -ceq 'fc3c15fef58026a7ff5193053fabc2f37fb92bc32e5e505d38d4fcd3e86e4b85')
    $lines=@($lines)+@('') # parser-only sentinel; held authenticated file never changed
  }
  NeedNodeProof ($lines[-1] -ceq '')
  $map=[Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
  foreach($l in $lines[0..($lines.Count-2)]){
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-row-shape'}
    if(-not ($l -cmatch '\A([a-f0-9]{64})  ([A-Za-z0-9._/-]+)\z')){
      if($null -ne $owner){
        if($l.Length -eq 0){$owner.phase='node-signature-clear-shas-row-empty'}
        elseif($l.IndexOf([char]0xFEFF) -ge 0){$owner.phase='node-signature-clear-shas-row-bom'}
        elseif($l.Contains("`r")){$owner.phase='node-signature-clear-shas-row-cr'}
      }
      throw 'node-provenance-refused'
    }
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-row-duplicate'}
    NeedNodeProof (-not $map.ContainsKey($Matches[2]))
    if($null -ne $owner){$owner.phase='node-signature-clear-shas-map-add'}
    $map.Add($Matches[2],$Matches[1])
  }
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-zip-missing'}
  NeedNodeProof ($map.ContainsKey('node-v24.22.0-win-x64.zip'))
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-zip-digest'}
  NeedNodeProof ($map['node-v24.22.0-win-x64.zip'] -ceq 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3')
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-7z-missing'}
  NeedNodeProof ($map.ContainsKey('node-v24.22.0-win-x64.7z'))
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-7z-digest'}
  NeedNodeProof ($map['node-v24.22.0-win-x64.7z'] -ceq 'bde54a359b563133baa3338f02d2b0d54e7d9cc7d3a9ef6b33ee72936c12ed2a')
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-exe-missing'}
  NeedNodeProof ($map.ContainsKey('win-x64/node.exe'))
  if($null -ne $owner){$owner.phase='node-signature-clear-shas-exe-digest'}
  NeedNodeProof ($map['win-x64/node.exe'] -ceq 'ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c')
}
function HoldNodeProofFile($owner,[string]$path,[long]$size,[string]$sha,[long]$cap){
  $keyDiag=$owner.phase -ceq 'node-keyring-hold'
  if($keyDiag){$owner.phase='node-keyring-hold-path'}
  $item=PlainNodePath $path $false
  if($keyDiag){$owner.phase='node-keyring-hold-length'}
  NeedNodeProof ($item.Length -eq $size)
  $row=[pscustomobject]@{path=$path;size=$size;sha=$sha;stream=$null;handle=$null}
  $owner.held.Add($row) # provisional custody; failure must retain this owner
  if($keyDiag){$owner.phase='node-keyring-hold-open'}
  $row.stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  if($keyDiag){$owner.phase='node-keyring-hold-handle'}
  $row.handle=$row.stream.SafeFileHandle;NeedNodeProof (-not $row.handle.IsClosed -and -not $row.handle.IsInvalid -and $row.stream.Length -eq $size)
  if($keyDiag){$owner.phase='node-keyring-hold-hash'}
  NeedNodeProof ((StreamNodeHash $row.stream $size $cap) -ceq $sha)
  if($keyDiag){$owner.phase='node-keyring-hold-position'}
  $row.stream.Position=0;return $row
}
# Exact GnuPG keydb resource syntax: explicit keybox type; relative slash path
# resolved from the already bound protected WorkingDirectory, not the GPG home.
# A native drive-letter path was rejected as a resource URL by the actual verifier.
function NodeKeyboxResource([string]$root,[string]$keyPath){
  NeedNodeProof ([IO.Path]::IsPathFullyQualified($root) -and [IO.Path]::GetFullPath($root) -ceq $root)
  NeedNodeProof ([IO.Path]::GetFullPath('./node-release-keyring.kbx',$root) -ceq $keyPath)
  return 'gnupg-kbx:./node-release-keyring.kbx'
}
function VerifyNodeSignatures($owner,[string]$root,$key,$signed,[string]$verifier,[string]$verifierSHA,[long]$verifierBytes){
  $owner.phase='node-signature-verifier-bind'
  NeedNodeProof ($owner.held.Count -gt 0 -and $owner.held[0].path -ceq $verifier -and $owner.held[0].sha -ceq $verifierSHA -and $owner.held[0].size -eq $verifierBytes)
  $owner.phase='node-signature-home'
  $gpgHomeDir=Join-Path $root 'gpg-home';NeedNodeProof (-not (Test-Path -LiteralPath $gpgHomeDir));$null=New-Item -ItemType Directory -Path $gpgHomeDir
  $clear=Join-Path $root 'SHASUMS256.verified.txt'
  $owner.phase='node-signature-config'
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$verifier;$psi.WorkingDirectory=$root;$psi.UseShellExecute=$false
  $psi.RedirectStandardInput=$true;$psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true
  $owner.phase='node-signature-keybox-resource'
  NeedNodeProof ($owner.held.Count -eq 3 -and $owner.held[1].path -ceq $key.path -and $owner.held[1].size -eq $key.bytes -and
    -not $owner.held[1].handle.IsClosed -and -not $owner.held[1].handle.IsInvalid -and $psi.WorkingDirectory -ceq $root)
  $null=PlainNodePath $psi.WorkingDirectory $true
  $keyInfo=PlainNodePath $key.path $false
  NeedNodeProof ($keyInfo.Length -eq $key.bytes -and $owner.held[1].stream.Length -eq $key.bytes)
  $keyResource=NodeKeyboxResource $psi.WorkingDirectory $key.path
  $owner.phase='node-signature-config'
  foreach($arg in @('--homedir',$gpgHomeDir,'--keyring',$keyResource,'--status-fd','1','--output',$clear,$signed.path)){$psi.ArgumentList.Add($arg)}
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
  $owner.phase='node-signature-exit'
  if($code -ne 0){
    $kind='output-encoding-unknown'
    try{$kind=ClassifyNodeSignatureNonzero ([Text.UTF8Encoding]::new($false,$true).GetString($out.buf,0,$out.at)) ([Text.UTF8Encoding]::new($false,$true).GetString($err.buf,0,$err.at))}catch{}
    $owner.phase='node-signature-exit-'+$kind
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
  $owner.phase='node-signature-clear-shas-utf8'
  ParseNodeShas ([Text.UTF8Encoding]::new($false,$true).GetString($raw)) $owner
}
function ValidateNodeZipName([string]$name){
  NeedNodeProof ($name.Length -gt 0 -and $name.Length -le 1024 -and $name -cmatch '\A[\x20-\x7e]+\z' -and $name -notmatch '[\\:"<>|?*]' -and -not $name.StartsWith('/') -and -not $name.Contains('//'))
  foreach($part in $name.TrimEnd('/').Split('/')){
    NeedNodeProof ($part.Length -gt 0 -and $part -cne '.' -and $part -cne '..' -and $part -notmatch '[. ]$' -and
      $part -notmatch '\A(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|\z)')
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
function MaterializeNodeToolcache($archive,[string]$dir,$manifest){
  NeedNodeProof (-not (Test-Path -LiteralPath $dir))
  $null=New-Item -ItemType Directory -Path $dir;$null=PlainNodePath $dir $true
  foreach($relative in @($manifest.dirs|Sort-Object @{Expression={($_.Split('/')).Length}},@{Expression={$_}})){
    ValidateNodeZipName $relative
    $path=Join-Path $dir ($relative.Replace('/','\'));NeedNodeProof (-not (Test-Path -LiteralPath $path))
    $null=New-Item -ItemType Directory -Path $path;$null=PlainNodePath $path $true
  }
  $zip=[IO.Compression.ZipArchive]::new($archive.stream,[IO.Compression.ZipArchiveMode]::Read,$true)
  try{
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);$prefix='node-v24.22.0-win-x64/'
    foreach($entry in $zip.Entries){
      if($entry.FullName.EndsWith('/')){continue}
      NeedNodeProof ($entry.FullName.StartsWith($prefix,[StringComparison]::Ordinal))
      $rel=$entry.FullName.Substring($prefix.Length);NeedNodeProof ($manifest.files.ContainsKey($rel) -and $seen.Add($rel))
      $facts=$manifest.files[$rel];NeedNodeProof ($entry.Length -eq $facts.size)
      $target=Join-Path $dir ($rel.Replace('/','\'));$null=PlainNodePath ([IO.Path]::GetDirectoryName($target)) $true
      $inputStream=$entry.Open();$out=$null;$hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
      try{
        $out=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        $buf=[byte[]]::new(65536);$at=[long]0
        while($at -lt $facts.size){
          $n=$inputStream.Read($buf,0,[int][Math]::Min($buf.Length,$facts.size-$at));NeedNodeProof ($n -gt 0)
          $out.Write($buf,0,$n);$hash.AppendData($buf,0,$n);$at+=$n
        }
        NeedNodeProof ($inputStream.ReadByte() -eq -1 -and [Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant() -ceq $facts.sha)
        $out.Flush($true);NeedNodeProof ($out.Length -eq $facts.size)
      }finally{if($null -ne $out){$out.Dispose()};$inputStream.Dispose();$hash.Dispose()}
    }
    NeedNodeProof ($seen.Count -eq $manifest.files.Count)
  }finally{$zip.Dispose();$archive.stream.Position=0}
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
  [pscustomobject]@{held=[Collections.Generic.List[object]]::new();childPending=$false;process=$null;admitted=$false;released=$false;manifest=$null;toolRoot=$null;phase='initial'}
}
function AdmitNodeBuildTool($owner,[string]$root,[string]$toolRoot,[string]$mode,[string]$verifier,[string]$verifierSHA,[long]$verifierBytes){
  NeedNodeProof (-not $owner.admitted -and -not $owner.released -and $owner.held.Count -eq 0 -and -not $owner.childPending)
  $expected=Join-Path $env:RUNNER_TOOL_CACHE 'node\24.22.0\x64'
  $private=Join-Path $root 'node-verified-24.22.0-x64'
  NeedNodeProof (($mode -ceq 'existing' -and $toolRoot -ceq $expected) -or ($mode -ceq 'private' -and $toolRoot -ceq $private))
  if($mode -ceq 'existing'){$null=PlainNodePath $toolRoot $true}else{NeedNodeProof (-not (Test-Path -LiteralPath $toolRoot) -and -not (Test-Path -LiteralPath $expected))}
  $null=PlainNodePath $root $true;NeedNodeProof (@([IO.Directory]::EnumerateFileSystemEntries($root)).Count -eq 0)
  $owner.phase='node-verifier';$fixed=Join-Path $env:ProgramFiles 'Git\usr\bin\gpgv.exe'
  NeedNodeProof ($verifier -ceq $fixed -and $verifierSHA -cmatch '\A[a-f0-9]{64}\z' -and $verifierBytes -gt 0 -and $verifierBytes -le 536870912)
  # Admit the existing runner verifier before any request; no installation or fallback.
  $null=HoldNodeProofFile $owner $verifier $verifierBytes $verifierSHA 536870912
  $owner.phase='node-keyring';$key=FixedNodeFetch 'keyring' $root $owner
  $owner.phase='node-keyring-file-read';$keyRaw=[IO.File]::ReadAllBytes($key.path)
  $owner.phase='node-keyring-file-length';NeedNodeProof ($keyRaw.Length -eq 96390)
  $owner.phase='node-keyring-git-blob'
  $prefix=[Text.Encoding]::ASCII.GetBytes("blob 96390"+[char]0)
  NeedNodeProof ([Convert]::ToHexString([Security.Cryptography.SHA1]::HashData([byte[]]($prefix+$keyRaw))).ToLowerInvariant() -ceq '98360eda8f3320c64b6d1a4b0de430d292b81cc0')
  $owner.phase='node-keyring-file-sha256';$keySHA256=HashNodeBytes $keyRaw
  $owner.phase='node-keyring-hold';$null=HoldNodeProofFile $owner $key.path $key.bytes $keySHA256 96390
  $owner.phase='node-shas';$signed=FixedNodeFetch 'signed-shas' $root;$signedRaw=[IO.File]::ReadAllBytes($signed.path)
  $null=HoldNodeProofFile $owner $signed.path $signed.bytes (HashNodeBytes $signedRaw) 8192
  $owner.phase='node-signature';VerifyNodeSignatures $owner $root $key $signed $verifier $verifierSHA $verifierBytes
  # This independently verifies the equivalent official ZIP, not a claim that
  # actions/setup-node downloaded ZIP (x64 Windows uses 7z or existing cache).
  $owner.phase='node-archive';$zip=FixedNodeFetch 'win-x64-zip' $root
  $archive=HoldNodeProofFile $owner $zip.path $zip.bytes 'f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3' 67108864
  $owner.phase='node-inventory';$manifest=ReadNodeZipManifest $archive
  if($mode -ceq 'private'){$owner.phase='node-materialize';MaterializeNodeToolcache $archive $toolRoot $manifest}
  $owner.phase='node-toolcache';MatchNodeToolcache $owner $toolRoot $manifest $true
  $owner.manifest=$manifest;$owner.toolRoot=$toolRoot;$owner.admitted=$true
}
function RecheckNodeBuildTool($owner){
  NeedNodeProof ($owner.admitted -and -not $owner.released -and -not $owner.childPending)
  MatchNodeToolcache $owner $owner.toolRoot $owner.manifest $false
  foreach($row in $owner.held){
    NeedNodeProof ($null -ne $row.stream -and -not $row.handle.IsClosed -and -not $row.handle.IsInvalid -and $row.stream.Length -eq $row.size)
    $item=PlainNodePath $row.path $false;NeedNodeProof ($item.Length -eq $row.size)
    $row.stream.Position=0;NeedNodeProof ((StreamNodeHash $row.stream $row.size 536870912) -ceq $row.sha)
    NeedNodeProof ((Get-FileHash -LiteralPath $row.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $row.sha);$row.stream.Position=0
  }
}
function ReleaseNodeBuildTool($owner){
  RecheckNodeBuildTool $owner
  foreach($row in $owner.held){$row.stream.Dispose();NeedNodeProof ($row.handle.IsClosed)}
  $owner.released=$true
}
