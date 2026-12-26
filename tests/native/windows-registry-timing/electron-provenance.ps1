# Dormant exact public Electron44.5.1 Windows x64 byte-only cache placement.
# Dot sourcing defines functions; no request or file effect at top level.
# Caller must own admitted Node proof owner and fresh protected private localAppData.
function AdmitRegistryTimingElectronZip($owner,[string]$localAppData,[string]$cachePath){
  $owner.phase='electron-cache-place-owner'
  NeedNodeProof ($owner.admitted -and -not $owner.released -and -not $owner.childPending)
  $owner.phase='electron-cache-place-local'
  $null=PlainNodePath $localAppData $true
  $leaf='electron-v44.5.1-win32-x64.zip';$bytes=[long]157998329
  $digest='9b382492dcfee91f8f9e92c91f7972550a1b95d2299cac72279dab33a600d7db'
  $cacheFolder=Join-Path $localAppData 'electron\Cache'
  $dir=[IO.Path]::GetDirectoryName($cachePath)
  $owner.phase='electron-cache-place-parent'
  NeedNodeProof ([IO.Path]::GetDirectoryName($dir) -ceq $cacheFolder)
  $owner.phase='electron-cache-place-digest-dir'
  NeedNodeProof ([IO.Path]::GetFileName($dir) -cmatch '\A[a-f0-9]{64}\z')
  $owner.phase='electron-cache-place-leaf'
  NeedNodeProof ([IO.Path]::GetFileName($cachePath) -ceq $leaf)
  $owner.phase='electron-cache-place-full-path'
  NeedNodeProof ([IO.Path]::GetFullPath($cachePath) -ceq $cachePath)
  # Same exact selected cache path from nested builder getter, fresh private tree.
  $electronDir=Join-Path $localAppData 'electron'
  foreach($p in @($electronDir,$cacheFolder,$dir)){
    $owner.phase='electron-cache-place-directory-absent'
    NeedNodeProof (-not (Test-Path -LiteralPath $p))
    $owner.phase='electron-cache-place-directory-create'
    $null=New-Item -ItemType Directory -Path $p
    $owner.phase='electron-cache-place-directory-plain'
    $null=PlainNodePath $p $true
  }
  $owner.phase='electron-cache-place-file-absent'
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
