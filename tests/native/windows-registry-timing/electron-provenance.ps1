# Dormant exact public Electron44.5.1 Windows x64 byte-only cache placement.
# Dot sourcing defines functions; no request or file effect at top level.
# Caller must own admitted Node proof owner and fresh protected private localAppData.
function AdmitRegistryTimingElectronZip($owner,[string]$localAppData,[string]$cachePath){
  NeedNodeProof ($owner.admitted -and -not $owner.released -and -not $owner.childPending)
  $null=PlainNodePath $localAppData $true
  $leaf='electron-v44.5.1-win32-x64.zip';$bytes=[long]157998329
  $digest='9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db'
  $cacheFolder=Join-Path $localAppData 'electron\Cache'
  $dir=[IO.Path]::GetDirectoryName($cachePath)
  NeedNodeProof ([IO.Path]::GetDirectoryName($dir) -ceq $cacheFolder -and [IO.Path]::GetFileName($dir) -cmatch '\A[a-f0-9]{64}\z' -and
    [IO.Path]::GetFileName($cachePath) -ceq $leaf -and [IO.Path]::GetFullPath($cachePath) -ceq $cachePath)
  # Same exact selected cache path from nested builder getter, fresh private tree.
  $electronDir=Join-Path $localAppData 'electron'
  foreach($p in @($electronDir,$cacheFolder,$dir)){
    NeedNodeProof (-not (Test-Path -LiteralPath $p))
    $null=New-Item -ItemType Directory -Path $p
    $null=PlainNodePath $p $true
  }
  NeedNodeProof (-not (Test-Path -LiteralPath $cachePath))
  $owner.phase='electron-request';$official='https://github.com/electron/electron/releases/download/v44.5.1/'+$leaf
  $handler=[Net.Http.HttpClientHandler]::new();$handler.AllowAutoRedirect=$false;$handler.UseCookies=$false
  $handler.UseDefaultCredentials=$false;$handler.Credentials=$null;$handler.UseProxy=$false
  $client=[Net.Http.HttpClient]::new($handler);$client.Timeout=[TimeSpan]::FromSeconds(240)
  $cancel=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(240))
  $resp=$null;$body=$null;$f=$null
  try{
    $resp=$client.GetAsync($official,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()
    NeedNodeProof ($resp.RequestMessage.RequestUri.AbsoluteUri -ceq $official)
    $status=[int]$resp.StatusCode
    if($status -in @(301,302,303,307,308)){
      $owner.phase='electron-redirect'
      $signed=$resp.Headers.Location;NeedNodeProof ($null -ne $signed -and $signed.IsAbsoluteUri -and $signed.Scheme -ceq 'https' -and
        $signed.Host -ceq 'release-assets.githubusercontent.com' -and $signed.Port -eq 443 -and $signed.IsDefaultPort -and
        [string]::IsNullOrEmpty($signed.UserInfo) -and [string]::IsNullOrEmpty($signed.Fragment) -and $signed.AbsoluteUri.Length -le 8192 -and
        $signed.AbsolutePath.Length -gt 1 -and -not [string]::IsNullOrEmpty($signed.Query))
      # Same prior authorized official delivery boundary. No raw redirect output,
      # no signed URL retained or followed again, no credential or mirror.
      $resp.Dispose();$resp=$null
      $resp=$client.GetAsync($signed,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()
      NeedNodeProof ($resp.RequestMessage.RequestUri.AbsoluteUri -ceq $signed.AbsoluteUri)
      $signed=$null
    }
    $owner.phase='electron-body';NeedNodeProof ([int]$resp.StatusCode -eq 200 -and $null -eq $resp.Headers.Location -and
      $resp.Content.Headers.ContentEncoding.Count -eq 0 -and $resp.Content.Headers.ContentLength -eq $bytes)
    $body=$resp.Content.ReadAsStreamAsync($cancel.Token).GetAwaiter().GetResult()
    $f=[IO.File]::Open($cachePath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $buf=[byte[]]::new(65536);$at=[long]0
    while($at -lt $bytes){
      $n=$body.ReadAsync($buf,0,[int][Math]::Min($buf.Length,$bytes-$at),$cancel.Token).GetAwaiter().GetResult();NeedNodeProof ($n -gt 0)
      $f.Write($buf,0,$n);$at+=$n
    }
    NeedNodeProof ($body.ReadAsync($buf,0,1,$cancel.Token).GetAwaiter().GetResult() -eq 0 -and -not $cancel.IsCancellationRequested)
    $f.Flush($true);NeedNodeProof ($f.Length -eq $bytes);$f.Dispose();$f=$null
  }finally{
    if($null -ne $f){$f.Dispose()};if($null -ne $body){$body.Dispose()};if($null -ne $resp){$resp.Dispose()}
    $cancel.Dispose();$client.Dispose()
  }
  # Exact SHA equality to independently authenticated official subject599622944.
  # Current same-job bytes are retained before the stock builder is permitted.
  $owner.phase='electron-digest';$row=HoldNodeProofFile $owner $cachePath $bytes $digest 157998329
  $owner.phase='electron-inventory';$zip=[IO.Compression.ZipArchive]::new($row.stream,[IO.Compression.ZipArchiveMode]::Read,$true)
  try{
    $files=0;$total=[long]0;$exe=$null;$seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    NeedNodeProof ($zip.Entries.Count -gt 0 -and $zip.Entries.Count -le 256)
    foreach($entry in $zip.Entries){
      ValidateNodeZipName $entry.FullName;NeedNodeProof ($seen.Add($entry.FullName.TrimEnd('/')))
      $parts=$entry.FullName.TrimEnd('/').Split('/');for($i=1;$i -lt $parts.Length;$i++){$null=$dirs.Add(($parts[0..($i-1)] -join '/'))}
      if($entry.FullName.EndsWith('/')){NeedNodeProof ($entry.Length -eq 0);$null=$dirs.Add($entry.FullName.TrimEnd('/'))}
      else{
        NeedNodeProof ($entry.Length -ge 0 -and $entry.Length -le 384936709 -and $total -le 384936709-$entry.Length)
        $files++;$total+=$entry.Length
        if($entry.FullName -ceq 'electron.exe'){NeedNodeProof ($null -eq $exe -and $entry.Length -eq 245726208);$exe=$entry}
      }
    }
    NeedNodeProof ($files -eq 73 -and $dirs.Count -eq 2 -and $total -eq 384936709 -and $null -ne $exe)
    $s=$exe.Open();try{NeedNodeProof ((StreamNodeHash $s 245726208 245726208) -ceq '49b61a030a520fc36a4b8fa5cce53fb4e935a7bdbbe4b80e9222f598e49cc7fa')}finally{$s.Dispose()}
  }finally{$zip.Dispose();$row.stream.Position=0}
  # Private receipt only; actual nested getter cache preflight must additionally
  # validate stock checksum map and exact selected path before ordinary builder.
  return [pscustomobject]@{cachePath=$cachePath;bytes=$bytes;sha256=$digest;files=73;directories=2;expandedBytes=[long]384936709}
}

# Separate fixed runtime ZIP data-only diagnostic, no builder cache placement.
# Existing admitted Node proof remains live. No vendor extraction or execution.
function ObserveRegistryTimingElectronZipData($owner,[string]$root){
  NeedNodeProof ($owner.admitted -and $owner.signatureOnlyVerified -and -not $owner.released -and -not $owner.childPending -and
    -not $owner.materializePending -and $null -ne $owner.materializeFacts -and $null -eq $owner.electronData -and
    $root -ceq [IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($owner.toolRoot)))
  $leaf='electron-v44.5.1-win32-x64.zip';$bytes=[long]157998329
  $digest='9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db'
  $dir=Join-Path $root 'electron-runtime-proof';$path=Join-Path $dir $leaf
  $owner.phase='electron-data-root'
  $null=NodePrivateNamedFacts $root $owner.materializeSid $true
  NeedNodeProof (-not (Test-Path -LiteralPath $dir))
  $d=[pscustomobject]@{pending=$true;dir=$dir;path=$path;dirFacts=$null;fileFacts=$null;handler=$null;client=$null;cancel=$null;response=$null;body=$null;
    writer=$null;handle=$null;row=$null;zip=$null;member=$null;verified=$false}
  $owner.electronData=$d
  PrivateBuildDir $dir
  NeedNodeProof (@([IO.Directory]::EnumerateFileSystemEntries($dir)).Count -eq 0 -and -not (Test-Path -LiteralPath $path))
  $d.dirFacts=NodePrivateNamedFacts $dir $owner.materializeSid $true
  $owner.phase='electron-data-request'
  $official='https://github.com/electron/electron/releases/download/v44.5.1/'+$leaf
  $d.handler=[Net.Http.HttpClientHandler]::new();$d.handler.AllowAutoRedirect=$false;$d.handler.UseCookies=$false
  $d.handler.UseDefaultCredentials=$false;$d.handler.Credentials=$null;$d.handler.UseProxy=$false
  $d.client=[Net.Http.HttpClient]::new($d.handler);$d.client.Timeout=[TimeSpan]::FromSeconds(240)
  $d.cancel=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(240))
  $d.response=$d.client.GetAsync($official,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$d.cancel.Token).GetAwaiter().GetResult()
  NeedNodeProof ($d.response.RequestMessage.RequestUri.AbsoluteUri -ceq $official)
  $status=[int]$d.response.StatusCode
  if($status -in @(301,302,303,307,308)){
    $owner.phase='electron-data-redirect'
    $signed=$d.response.Headers.Location;NeedNodeProof ($null -ne $signed -and $signed.IsAbsoluteUri -and $signed.Scheme -ceq 'https' -and
      $signed.Host -ceq 'release-assets.githubusercontent.com' -and $signed.Port -eq 443 -and $signed.IsDefaultPort -and
      [string]::IsNullOrEmpty($signed.UserInfo) -and [string]::IsNullOrEmpty($signed.Fragment) -and $signed.AbsoluteUri.Length -le 8192 -and
      $signed.AbsolutePath.Length -gt 1 -and -not [string]::IsNullOrEmpty($signed.Query))
    $d.response.Dispose();$d.response=$null
    $d.response=$d.client.GetAsync($signed,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$d.cancel.Token).GetAwaiter().GetResult()
    NeedNodeProof ($d.response.RequestMessage.RequestUri.AbsoluteUri -ceq $signed.AbsoluteUri);$signed=$null
  }
  $owner.phase='electron-data-body'
  NeedNodeProof ([int]$d.response.StatusCode -eq 200 -and $null -eq $d.response.Headers.Location -and
    $d.response.Content.Headers.ContentEncoding.Count -eq 0 -and $d.response.Content.Headers.ContentLength -eq $bytes)
  $d.body=$d.response.Content.ReadAsStreamAsync($d.cancel.Token).GetAwaiter().GetResult()
  CheckNodePrivateFacts $owner $d.dirFacts
  NeedNodeProof (-not (Test-Path -LiteralPath $path))
  $owner.phase='electron-data-create'
  $sid=[Security.Principal.SecurityIdentifier]::new($owner.materializeSid);$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $sec=[Security.AccessControl.FileSecurity]::new();$sec.SetOwner($sid);$sec.SetAccessRuleProtection($true,$false)
  foreach($principal in @($sid,$system)){$sec.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'FullControl','Allow'))}
  $rights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ReadPermissions
  $d.writer=[IO.FileSystemAclExtensions]::Create([IO.FileInfo]::new($path),[IO.FileMode]::CreateNew,$rights,[IO.FileShare]::None,65536,[IO.FileOptions]::None,$sec)
  $d.handle=$d.writer.SafeFileHandle
  NeedNodeProof (-not $d.handle.IsClosed -and -not $d.handle.IsInvalid)
  $writerAcl=NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($d.writer)) $owner.materializeSid $false
  $owner.phase='electron-data-write'
  $buf=[byte[]]::new(65536);$at=[long]0
  while($at -lt $bytes){
    $n=$d.body.ReadAsync($buf,0,[int][Math]::Min($buf.Length,$bytes-$at),$d.cancel.Token).GetAwaiter().GetResult();NeedNodeProof ($n -gt 0)
    $d.writer.Write($buf,0,$n);$at+=$n
  }
  NeedNodeProof ($d.body.ReadAsync($buf,0,1,$d.cancel.Token).GetAwaiter().GetResult() -eq 0 -and -not $d.cancel.IsCancellationRequested)
  $d.writer.Flush($true);NeedNodeProof ($d.writer.Length -eq $bytes)
  NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($d.writer)) $owner.materializeSid $false) -ceq $writerAcl)
  $owner.phase='electron-data-close'
  $d.writer.Dispose();NeedNodeProof ($d.handle.IsClosed);$d.writer=$null;$d.handle=$null
  $d.body.Dispose();$d.body=$null;$d.response.Dispose();$d.response=$null;$d.cancel.Dispose();$d.cancel=$null
  $d.client.Dispose();$d.client=$null;$d.handler=$null
  $owner.phase='electron-data-digest'
  $d.fileFacts=NodePrivateNamedFacts $path $owner.materializeSid $false
  NeedNodeProof ($d.fileFacts.acl -ceq $writerAcl -and $d.fileFacts.size -eq $bytes)
  $d.row=HoldNodeProofFile $owner $path $bytes $digest 157998329
  NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($d.row.stream)) $owner.materializeSid $false) -ceq $d.fileFacts.acl)
  CheckNodePrivateFacts $owner $d.dirFacts;CheckNodePrivateFacts $owner $d.fileFacts
  $owner.phase='electron-data-inventory'
  $d.zip=[IO.Compression.ZipArchive]::new($d.row.stream,[IO.Compression.ZipArchiveMode]::Read,$true)
  $files=0;$total=[long]0;$exe=$null
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  $dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  $fileNames=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  NeedNodeProof ($d.zip.Entries.Count -gt 0 -and $d.zip.Entries.Count -le 256)
  foreach($entry in $d.zip.Entries){
    ValidateNodeZipName $entry.FullName;NeedNodeProof ($seen.Add($entry.FullName.TrimEnd('/')))
    $isDir=$entry.FullName.EndsWith('/');$attr=[uint32]([int64]$entry.ExternalAttributes -band 4294967295L);$unix=($attr -shr 16) -band 0xf000
    NeedNodeProof (($attr -band 0x400) -eq 0 -and (($attr -band 0x10) -eq 0 -or $isDir) -and ($unix -eq 0 -or ($isDir -and $unix -eq 0x4000) -or (-not $isDir -and $unix -eq 0x8000)))
    $name=$entry.FullName.TrimEnd('/');$parts=$name.Split('/')
    for($i=1;$i -lt $parts.Length;$i++){$null=$dirs.Add(($parts[0..($i-1)] -join '/'))}
    if($isDir){NeedNodeProof ($entry.Length -eq 0);$null=$dirs.Add($name)}
    else{
      NeedNodeProof ($entry.Length -ge 0 -and $entry.Length -le 384936709 -and $total -le 384936709-$entry.Length -and $fileNames.Add($name))
      $files++;$total+=$entry.Length
      if($entry.FullName -ceq 'electron.exe'){NeedNodeProof ($null -eq $exe -and $entry.Length -eq 245726208);$exe=$entry}
    }
  }
  foreach($name in $fileNames){NeedNodeProof (-not $dirs.Contains($name))}
  NeedNodeProof ($files -eq 73 -and $dirs.Count -eq 2 -and $total -eq 384936709 -and $null -ne $exe)
  $owner.phase='electron-data-members'
  # Every member is decompressed and hashed only in memory for bounded EOF;
  # the exact archive hash authenticates all bytes, with fixed executable hash.
  foreach($entry in $d.zip.Entries){
    if($entry.FullName.EndsWith('/')){continue}
    $d.member=$entry.Open();$memberHash=StreamNodeHash $d.member $entry.Length 384936709
    if($entry.FullName -ceq 'electron.exe'){NeedNodeProof ($memberHash -ceq '49b61a030a520fc36a4b8fa5cce53fb4e935a7bdbbe4b80e9222f598e49cc7fa')}
    $d.member.Dispose();$d.member=$null
  }
  $owner.phase='electron-data-inventory-close'
  $d.zip.Dispose();$d.zip=$null;$d.row.stream.Position=0
  CheckNodePrivateFacts $owner $d.dirFacts;CheckNodePrivateFacts $owner $d.fileFacts
  $paths=@([IO.Directory]::EnumerateFileSystemEntries($d.dir))
  NeedNodeProof ($paths.Count -eq 1 -and $paths[0] -ceq $d.path)
  $d.verified=$true;$d.pending=$false
}
function CheckRegistryTimingElectronZipData($owner,[bool]$live){
  $d=$owner.electronData
  NeedNodeProof ($null -ne $d -and $d.verified -and -not $d.pending -and
    $null -eq $d.writer -and $null -eq $d.handle -and $null -eq $d.body -and $null -eq $d.response -and
    $null -eq $d.cancel -and $null -eq $d.client -and $null -eq $d.handler -and $null -eq $d.zip -and $null -eq $d.member -and
    $d.row.path -ceq $d.path -and $d.row.size -eq 157998329 -and $d.row.sha -ceq '9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db')
  CheckNodePrivateFacts $owner $d.dirFacts;CheckNodePrivateFacts $owner $d.fileFacts
  $paths=@([IO.Directory]::EnumerateFileSystemEntries($d.dir));NeedNodeProof ($paths.Count -eq 1 -and $paths[0] -ceq $d.path)
  if($live){
    NeedNodeProof (-not $d.row.handle.IsClosed -and -not $d.row.handle.IsInvalid -and $d.row.stream.Length -eq $d.row.size)
    NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($d.row.stream)) $owner.materializeSid $false) -ceq $d.fileFacts.acl)
    $d.row.stream.Position=0;NeedNodeProof ((StreamNodeHash $d.row.stream $d.row.size 157998329) -ceq $d.row.sha);$d.row.stream.Position=0
  }else{NeedNodeProof ($d.row.handle.IsClosed)}
}
