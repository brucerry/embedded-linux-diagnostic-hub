# Exact separately pinned public source-only acquisition and ciphertext transport. Definitions only; no top-level effect.
# Named stock runtime evidence and actual capability checks only; no loaded-image byte provenance claim.
# Windows .NET v9 RSA.Create.Windows.cs exact source returns RSABCrypt (internal sealed System.Security.Cryptography.RSABCrypt).
# One public source-table transport owner; no imported package code.
function GetGetterRecipientDer{
  $der=[Convert]::FromBase64String('MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAyoUXp7iKb+x3LO7+HvV+eNO+q9dDNugWAzbPmDDMUetIxY84DBZch7B02S8AzV3dHayMRZiBVWLr8X2kpjwJwayhO0JZCcRs3OKSK00ZQjZZpmyIq3tkiWtPDXbqsmv7Qg1lt2JrwEJ6/W135Q2ydNSDYWTn0ZBT4cyEx9ud86GsAkad3VntR+mXct44K7CqtkGrVBrKfY9vqCfV5v2VOfme/HRKiPWZ7eDwLcmFjWon4wj4DhC+n6SNqTMVWZOhg9Z1jpcWbNYhhvtUa2r5kmDOAqQNZaPFYRvvuNYvpILQGFj/098UE4uLhYMJ69LDz3M933wIjHf453p6sGx1KsxUHJqpJBA+frBvRuYVnTlEz0GeOPbbkLM2yhz2pbA3xY+QsW9rUIt6rA/dKYDbR+MZAci67SdWYSpWtfG6QDkDWIfnqGPyilNR+V+XhHpsvF+HyGZlmVy7MKhbahB2iruP5efrPl9b91qLKLMpoSkngRWZ1O37Slz7UrB/4o5pAgMBAAE=')
  NeedNodeProof ($der.Length -eq 422 -and (HashNodeBytes $der) -ceq '7f8fb640c74a62c6f163e2e5931f5ed6b52fb72e22207cdaad66918839a8d179')
  return ,$der
}
function CheckGetterRecipientTime{
  NeedNodeProof ([DateTimeOffset]::UtcNow -lt [DateTimeOffset]::ParseExact('2026-12-28T03:17:58Z','yyyy-MM-ddTHH:mm:ssZ',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AssumeUniversal))
}
function ParseGetterSpkiGeometry([byte[]]$der){
  NeedNodeProof ($der.Length -eq 422)
  $prefix='308201a2300d06092a864886f70d01010105000382018f003082018a0282018100'
  NeedNodeProof ([Convert]::ToHexString($der,0,33).ToLowerInvariant() -ceq $prefix -and
    ($der[33] -band 128) -ne 0 -and $der[416]%2 -eq 1 -and [Convert]::ToHexString($der,417,5) -ceq '0203010001')
  $p=[Security.Cryptography.RSAParameters]::new();$p.Modulus=[byte[]]::new(384);$p.Exponent=[byte[]]@(1,0,1)
  [Buffer]::BlockCopy($der,33,$p.Modulus,0,384)
  NeedNodeProof ($null -eq $p.D -and $null -eq $p.P -and $null -eq $p.Q -and $null -eq $p.DP -and $null -eq $p.DQ -and $null -eq $p.InverseQ)
  return $p
}
function NewGetterCryptoOwner{
  [pscustomobject]@{pending=$false;closed=$false;ready=$false;rows=[Collections.Generic.List[object]]::new();rsa=$null;aes=$null;writer=$null;writerHandle=$null;key=$null;nonce=$null}
}
function GetGetterProviderFacts([string]$p){
  $i=PlainNodePath $p $false;NeedNodeProof ($i.Length -gt 0 -and $i.Length -le 134217728)
  $acl=Get-Acl -LiteralPath $p
  CheckGetterProviderAcl $acl
  return [pscustomobject]@{path=$p;size=$i.Length;created=$i.CreationTimeUtc;written=$i.LastWriteTimeUtc;acl=$acl.Sddl}
}
function CheckGetterProviderAcl($acl){
  $sid=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  NeedNodeProof ($sid -ceq 'S-1-5-18' -or $sid -ceq 'S-1-5-32-544' -or $sid -ceq 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
  $write=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($r.AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and ($r.FileSystemRights -band $write) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){
      NeedNodeProof ($r.IdentityReference.Value -ceq 'S-1-5-18' -or $r.IdentityReference.Value -ceq 'S-1-5-32-544' -or $r.IdentityReference.Value -ceq 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
    }
  }
}
function CheckGetterStockRoots{
  NeedNodeProof ($env:SystemDrive -ceq 'C:' -and $env:ProgramFiles -ceq 'C:\Program Files')
  $psRoot='C:\Program Files\PowerShell\7'
  $drive=Get-Item -LiteralPath 'C:\' -Force
  NeedNodeProof ($drive.PSIsContainer -and $drive.FullName -ceq 'C:\' -and -not ($drive.Attributes -band [IO.FileAttributes]::ReparsePoint))
  $rootAcl=Get-Acl -LiteralPath 'C:\'
  NeedNodeProof ($rootAcl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))
  $rootRights=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  foreach($r in $rootAcl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($r.AccessControlType -eq 'Allow' -and ($r.FileSystemRights -band $rootRights) -and -not ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly)){
      NeedNodeProof ($r.IdentityReference.Value -cin @('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))
    }
  }
  foreach($dir in @('C:\Program Files','C:\Program Files\PowerShell',$psRoot)){
    $i=PlainNodePath $dir $true;NeedNodeProof ($i.FullName -ceq $dir);CheckGetterProviderAcl (Get-Acl -LiteralPath $dir)
  }
}
function CheckGetterProviderRows($c,[bool]$closed){
  CheckGetterStockRoots
  NeedNodeProof ($c.rows.Count -eq 4)
  foreach($r in $c.rows){
    $f=GetGetterProviderFacts $r.path
    NeedNodeProof ($f.size -eq $r.size -and $f.created -eq $r.created -and $f.written -eq $r.written -and $f.acl -ceq $r.acl -and
      (Get-FileHash -LiteralPath $r.path -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $r.sha -and $null -ne $r.handle -and $r.handle.IsClosed -eq $closed)
    if(-not $closed){
      NeedNodeProof (-not $r.handle.IsInvalid -and $r.stream.Length -eq $r.size)
      $r.stream.Position=0;NeedNodeProof ((StreamNodeHash $r.stream $r.size 134217728) -ceq $r.sha);$r.stream.Position=0
    }
  }
}
function HoldGetterCryptoProvider($c){
  NeedNodeProof (-not $c.ready -and -not $c.closed -and -not $c.pending -and $c.rows.Count -eq 0)
  NeedNodeProof ($env:SystemDrive -ceq 'C:' -and $env:ProgramFiles -ceq 'C:\Program Files')
  $psRoot='C:\Program Files\PowerShell\7'
  NeedNodeProof ($PSHOME -ceq $psRoot -and [Environment]::ProcessPath -ceq (Join-Path $psRoot 'pwsh.exe') -and
    $PSVersionTable.PSEdition -ceq 'Core' -and [Environment]::Version.Major -eq 9 -and [Runtime.InteropServices.RuntimeInformation]::IsOSPlatform([Runtime.InteropServices.OSPlatform]::Windows) -and
    [Security.Cryptography.AesGcm]::IsSupported)
  CheckGetterStockRoots
  $core=Join-Path $psRoot 'System.Private.CoreLib.dll';$crypto=Join-Path $psRoot 'System.Security.Cryptography.dll'
  $automation=Join-Path $psRoot 'System.Management.Automation.dll'
  NeedNodeProof ([Object].Assembly.Location -ceq $core -and [Security.Cryptography.AesGcm].Assembly.Location -ceq $crypto -and
    [Security.Cryptography.RSA].Assembly.Location -ceq $crypto -and [System.Management.Automation.PSObject].Assembly.Location -ceq $automation)
  $c.pending=$true
  foreach($p in @([Environment]::ProcessPath,$core,$crypto,$automation)){
    $f=GetGetterProviderFacts $p
    $r=[pscustomobject]@{path=$p;size=$f.size;created=$f.created;written=$f.written;acl=$f.acl;sha=$null;stream=$null;handle=$null}
    $c.rows.Add($r)
    $r.stream=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);$r.handle=$r.stream.SafeFileHandle
    NeedNodeProof (-not $r.handle.IsClosed -and -not $r.handle.IsInvalid -and $r.stream.Length -eq $r.size)
    $r.sha=StreamNodeHash $r.stream $r.size 134217728;$r.stream.Position=0
  }
  CheckGetterProviderRows $c $false;$c.pending=$false
}
function TestGetterCryptoProvider($c,[byte[]]$der){
  NeedNodeProof (-not $c.pending -and -not $c.closed -and -not $c.ready)
  CheckGetterProviderRows $c $false
  $p=ParseGetterSpkiGeometry $der
  $c.pending=$true;$c.rsa=[Security.Cryptography.RSA]::Create()
  NeedNodeProof ($null -ne $c.rsa -and $c.rsa.GetType().FullName -ceq 'System.Security.Cryptography.RSABCrypt' -and
    $c.rsa.GetType().Assembly.GetName().Name -ceq 'System.Security.Cryptography' -and $c.rsa.GetType().Assembly.GetName().Version.Major -eq 9 -and
    $c.rsa.GetType().Assembly.Location -ceq [Security.Cryptography.RSA].Assembly.Location)
  $c.rsa.ImportParameters($p);NeedNodeProof ($c.rsa.KeySize -eq 3072 -and [Convert]::ToHexString($c.rsa.ExportSubjectPublicKeyInfo()) -ceq [Convert]::ToHexString($der))
  $pub=$c.rsa.ExportParameters($false);NeedNodeProof ($null -eq $pub.D -and $null -eq $pub.P -and $null -eq $pub.Q -and $null -eq $pub.DP -and $null -eq $pub.DQ -and $null -eq $pub.InverseQ)
  $pad=[Security.Cryptography.RSAEncryptionPadding]::OaepSHA256
  NeedNodeProof ($pad.Mode -eq [Security.Cryptography.RSAEncryptionPaddingMode]::Oaep -and $pad.OaepHashAlgorithm.Name -ceq 'SHA256')
  $synthetic=[byte[]]::new(32);$trial=$c.rsa.Encrypt($synthetic,$pad);NeedNodeProof ($trial.Length -eq 384);[Array]::Clear($trial,0,$trial.Length)
  # Independent official .NET v9 NIST CaseId16 exact known answer, no provider inference from availability alone.
  $key=[Convert]::FromHexString('feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308')
  $nonce=[Convert]::FromHexString('cafebabefacedbaddecaf888')
  $plain=[Convert]::FromHexString('d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39')
  $aad=[Convert]::FromHexString('feedfacedeadbeeffeedfacedeadbeefabaddad2')
  $cipher=[byte[]]::new(60);$tag=[byte[]]::new(16);$out=[byte[]]::new(60)
  $c.aes=[Security.Cryptography.AesGcm]::new($key,16)
  $c.aes.Encrypt($nonce,$plain,$cipher,$tag,$aad)
  NeedNodeProof ([Convert]::ToHexString($cipher).ToLowerInvariant() -ceq '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662' -and
    [Convert]::ToHexString($tag).ToLowerInvariant() -ceq '76fc6ece0f4e1768cddf8853bb2d551b')
  $c.aes.Decrypt($nonce,$cipher,$tag,$out,$aad);NeedNodeProof ([Convert]::ToHexString($out) -ceq [Convert]::ToHexString($plain))
  $tag[0]=$tag[0] -bxor 1;$caught=$false
  try{$c.aes.Decrypt($nonce,$cipher,$tag,$out,$aad)}catch{
    $caught=$_.Exception -is [Security.Cryptography.AuthenticationTagMismatchException] -or $_.Exception.InnerException -is [Security.Cryptography.AuthenticationTagMismatchException]
  }
  NeedNodeProof ($caught)
  $c.aes.Dispose();$c.aes=$null;[Array]::Clear($key,0,$key.Length)
  CheckGetterProviderRows $c $false;$c.ready=$true;$c.pending=$false
}

function ObserveGetterSourceNpmDataOnly($a){
  $owner=$a.owner
  NeedNodeProof ($owner.admitted -and $owner.signatureOnlyVerified -and -not $owner.released -and -not $owner.childPending -and
    $null -eq $owner.npmData -and $null -eq $owner.electronData -and $null -eq $owner.npmTarData)
  RecheckNodeBuildTool $owner;NeedNodeProof ($null -eq $owner.electronData);BuildInputLive $a
  $owner.phase='npm-data-root'
  $project=Join-Path $a.root 'npm-project'
  $d=[pscustomobject]@{pending=$true;verified=$false;project=$project;dirFacts=[Collections.Generic.List[object]]::new();sourceFacts=[Collections.Generic.List[object]]::new();
    metadata=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    archives=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    present=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);writer=$null;handle=$null}
  $owner.npmData=$d
  $a.nodePath=Join-Path $owner.toolRoot 'node.exe';$a.npm=Join-Path $owner.toolRoot 'node_modules\npm\bin\npm-cli.js'
  foreach($p in @($a.nodePath,$a.npm)){NeedNodeProof (@($owner.held|Where-Object{$_.path -ceq $p -and -not $_.handle.IsClosed -and -not $_.handle.IsInvalid}).Count -eq 1)}
  $a.local=Join-Path $a.root 'local-appdata';$a.roam=Join-Path $a.root 'roaming-appdata';$a.temp=Join-Path $a.root 'temp';$a.npmCache=Join-Path $a.root 'npm-cache'
  foreach($dir in @($project,$a.local,$a.roam,$a.temp,$a.npmCache)){
    PrivateBuildDir $dir;$d.dirFacts.Add((NodePrivateNamedFacts $dir $owner.materializeSid $true))
  }
  $a.usercfg=Join-Path $a.root 'user.npmrc';$a.globalcfg=Join-Path $a.root 'global.npmrc'
  foreach($p in @($a.usercfg,$a.globalcfg)){
    NeedNodeProof (-not (Test-Path -LiteralPath $p))
    $d.writer=[IO.File]::Open($p,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$d.handle=$d.writer.SafeFileHandle
    NeedNodeProof (-not $d.handle.IsClosed -and -not $d.handle.IsInvalid -and $d.writer.Length -eq 0)
    $d.writer.Dispose();NeedNodeProof ($d.handle.IsClosed);$d.writer=$null;$d.handle=$null
    $null=HoldNodeProofFile $owner $p 0 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' 0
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
  NeedNodeProof (-not (Test-Path -LiteralPath (Join-Path $project 'node_modules')) -and -not (Test-Path -LiteralPath (Join-Path $project '.npmrc')))
  RunAdmittedBuildNode $a @($a.npm,'ci','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=0','--registry=https://registry.npmjs.org/',('--userconfig='+$a.usercfg),('--globalconfig='+$a.globalcfg),('--cache='+$a.npmCache)) $false $project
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
  $d.verified=$true;CheckNpmDataOnly $a $true
  RecheckNodeBuildTool $owner;NeedNodeProof ($null -eq $owner.electronData);BuildInputLive $a
}
# Validate core/ignored owner/device ASCII-octal geometry only; no metadata application.
function CheckGetterTarCore([byte[]]$header){
  NeedNodeProof ($header.Length -eq 512)
  foreach($field in @(@(100,8,4095L),@(108,8,4294967295L),@(116,8,4294967295L),@(136,12,4294967295L),@(329,8,4294967295L),@(337,8,4294967295L))){
    if(-not (NpmTarZero $header $field[0] $field[1])){
      $n=NpmTarOctal $header $field[0] $field[1]
      NeedNodeProof ($n -ge 0 -and $n -le $field[2])
    }
  }
  $null=NpmTarAscii $header 265 32;$null=NpmTarAscii $header 297 32
}
# Selected raw body identity under held compressed SRI and bounded decompressed
# TAR geometry. No ignored metadata application or compressed trailing-byte claim.
function ReadGetterSourceArchive($a,$archive){
  $owner=$a.owner;$d=$owner.npmTarData
  CheckNpmArchiveRow $archive;BuildInputLive $a
  NeedNodeProof (-not $d.pending -and $null -eq $d.context)
  $owner.phase='npm-tar-gzip-open';$d.pending=$true
  $context=[pscustomobject]@{gzip=$null;bytes=0L}
  $d.context=$context;$archive.stream.Position=0
  $context.gzip=[IO.Compression.GZipStream]::new($archive.stream,[IO.Compression.CompressionMode]::Decompress,$true)
  $m=[pscustomobject]@{files=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal);
    dirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);explicitDirs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);
    fold=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase);rootName=$null;rootSeen=$false;
    projection=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)}
  try{
    $header=[byte[]]::new(512);$buf=[byte[]]::new(65536)
    while($true){
      $owner.phase='npm-tar-header';NeedNodeProof ((NpmTarRead $a $context $header 512 $false) -eq 512)
      if(NpmTarZero $header 0 512){
        $owner.phase='npm-tar-end';NeedNodeProof ((NpmTarRead $a $context $header 512 $false) -eq 512 -and (NpmTarZero $header 0 512))
        $tail=0
        while($true){
          # Each trailing physical record is exactly zero; bounded and EOF.
          $n=NpmTarRead $a $context $header 512 $true
          if($n -eq 0){break}
          $tail+=$n;NeedNodeProof ($tail -le 1048576 -and (NpmTarZero $header 0 512))
        }
        break
      }
      $d.physicalRows++;NeedNodeProof ($d.physicalRows -le 30000)
      $owner.phase='npm-tar-checksum'
      $expected=NpmTarOctal $header 148 8;$sum=0L
      for($i=0;$i -lt 512;$i++){if($i -ge 148 -and $i -lt 156){$sum+=32}else{$sum+=$header[$i]}}
      NeedNodeProof ($sum -eq $expected)
      $owner.phase='getter-source-tar-core';CheckGetterTarCore $header
      $owner.phase='npm-tar-format'
      NeedNodeProof ([Text.Encoding]::ASCII.GetString($header,257,5) -ceq 'ustar' -and $header[262] -eq 0 -and $header[263] -eq 48 -and $header[264] -eq 48 -and (NpmTarZero $header 500 12))
      $owner.phase='npm-tar-type'
      $type=[int]$header[156]
      # Closed finite extension/type categories; no path or metadata exposed.
      if($type -ne 0 -and $type -ne 48 -and $type -ne 53){
        $owner.phase=switch($type){120{'npm-tar-type-pax-local'}103{'npm-tar-type-pax-global'}76{'npm-tar-type-gnu-longname'}75{'npm-tar-type-gnu-longlink'}49{'npm-tar-type-hardlink'}50{'npm-tar-type-symlink'}default{'npm-tar-type-other'}}
        throw 'npm-tar-refused'
      }
      NeedNodeProof (NpmTarZero $header 157 100)
      $isDir=$type -eq 53
      $owner.phase='npm-tar-name-field'
      $name=NpmTarAscii $header 0 100 $owner 'name'
      $owner.phase='npm-tar-prefix-field'
      $prefix=NpmTarPrefix $header $owner
      $owner.phase='npm-tar-name-empty'
      NeedNodeProof ($name.Length -gt 0)
      if($prefix -cne ''){$name=$prefix+'/'+$name}
      $owner.phase='npm-tar-size-octal'
      $size=NpmTarOctal $header 124 12 $owner
      $owner.phase='npm-tar-size'
      NeedNodeProof ($size -ge 0 -and $size -le 134217728 -and (-not $isDir -or $size -eq 0))
      NeedNodeProof ($name -ceq 'package' -or $name.StartsWith('package/',[StringComparison]::Ordinal))
      NeedNodeProof ($name.Split('/') -cnotcontains '.')
      $projected=NpmTarProjectPath $m $name $isDir $size $owner
      if($projected.rootEntry){continue}
      $rel=$projected.relative;$parts=$rel.Split('/')
      $owner.phase='npm-tar-path-implied-directory'
      for($i=1;$i -lt $parts.Length;$i++){NpmTarDirectory $m ($parts[0..($i-1)] -join '/') $false}
      $owner.phase='npm-tar-member'
      if($isDir){NpmTarDirectory $m $rel $true;continue}
      NeedNodeProof ($m.fold.Add($rel) -and -not $m.files.ContainsKey($rel))
      $selected=$d.wanted.Contains($rel)
      $raw=$null
      if($selected){
        NeedNodeProof ($name -ceq ('package/'+$rel) -and $size -gt 0 -and $size -le 131072 -and -not $d.sources.ContainsKey($rel) -and $d.selectedBytes -le 524288-$size)
        $raw=[byte[]]::new([int]$size);$d.sources.Add($rel,$raw);$d.selectedBytes+=$size
      }
      $hash=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
      try{
        $at=[long]0
        while($at -lt $size){
          $n=[int][Math]::Min($buf.Length,$size-$at);NeedNodeProof ((NpmTarRead $a $context $buf $n $false) -eq $n)
          $hash.AppendData($buf,0,$n);if($selected){[Buffer]::BlockCopy($buf,0,$raw,[int]$at,$n)};$at+=$n
        }
        $sha=[Convert]::ToHexString($hash.GetHashAndReset()).ToLowerInvariant()
      }finally{$hash.Dispose()}
      $padding=[int]((512-($size%512))%512)
      if($padding -gt 0){$owner.phase='npm-tar-padding';NeedNodeProof ((NpmTarRead $a $context $buf $padding $false) -eq $padding -and (NpmTarZero $buf 0 $padding))}
      $m.files.Add($rel,[pscustomobject]@{size=$size;sha=$sha})
      NeedNodeProof ($m.files.Count -gt 0 -and $m.files.Count+$m.dirs.Count -le 30000)
    }
    NeedNodeProof ($m.files.Count -gt 0 -and $m.files.ContainsKey('package.json') -and $m.projection.Count -eq ($m.files.Count+$m.dirs.Count) -and $d.sources.Count -eq 4)
    foreach($role in $d.wanted){NeedNodeProof ($d.sources.ContainsKey($role) -and $m.files.ContainsKey($role) -and $m.files[$role].size -eq $d.sources[$role].Length -and $m.files[$role].sha -ceq (HashNodeBytes $d.sources[$role]))}
  }finally{
    $priorPhase=$owner.phase;$owner.phase='getter-source-stream-retirement'
    $context.gzip.Dispose();$context.gzip=$null;$archive.stream.Position=0;$d.context=$null;$d.pending=$false;$owner.phase=$priorPhase
  }
  $owner.phase='getter-source-archive-recheck';CheckNpmArchiveRow $archive
  NeedNodeProof (-not $d.pending -and $null -eq $d.context -and -not $d.verified -and $archive.stream.Position -eq 0)
  return $m
}
function AssertGetterJsonTree($element,[int]$depth,[ref]$count){
  NeedNodeProof ($depth -le 32 -and $count.Value -lt 20000);$count.Value++
  if($element.ValueKind -eq [Text.Json.JsonValueKind]::Object){
    $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach($p in $element.EnumerateObject()){
      NeedNodeProof ($seen.Add($p.Name));AssertGetterJsonTree $p.Value ($depth+1) $count
    }
  }elseif($element.ValueKind -eq [Text.Json.JsonValueKind]::Array){
    foreach($v in $element.EnumerateArray()){AssertGetterJsonTree $v ($depth+1) $count}
  }
}
function GetGetterStrictText([byte[]]$raw){
  NeedNodeProof ($raw.Length -gt 0 -and $raw.Length -le 131072 -and [Array]::IndexOf($raw,[byte]0) -eq -1)
  NeedNodeProof (-not ($raw.Length -ge 3 -and $raw[0] -eq 239 -and $raw[1] -eq 187 -and $raw[2] -eq 191))
  $utf=[Text.UTF8Encoding]::new($false,$true);$txt=$utf.GetString($raw)
  NeedNodeProof ([Convert]::ToHexString($utf.GetBytes($txt)) -ceq [Convert]::ToHexString($raw))
  return $txt
}
function CheckGetterDescriptor([byte[]]$raw){
  $txt=GetGetterStrictText $raw
  $opt=[Text.Json.JsonDocumentOptions]::new();$opt.MaxDepth=32
  $doc=[Text.Json.JsonDocument]::Parse($txt,$opt)
  try{
    $count=0;AssertGetterJsonTree $doc.RootElement 0 ([ref]$count)
    NeedNodeProof ($doc.RootElement.ValueKind -eq [Text.Json.JsonValueKind]::Object -and
      $doc.RootElement.GetProperty('name').GetString() -ceq '@electron/get' -and $doc.RootElement.GetProperty('version').GetString() -ceq '3.1.0')
  }finally{$doc.Dispose()}
}
function GetterWriteBytes($ms,[byte[]]$raw){
  NeedNodeProof ($ms.Length -le 2097152-$raw.Length)
  $ms.Write($raw,0,$raw.Length)
}
function GetterWriteLength($ms,[int]$n){
  NeedNodeProof ($n -ge 0 -and $n -le 2097152)
  $be=[byte[]]@([byte](($n -shr 24) -band 255),[byte](($n -shr 16) -band 255),[byte](($n -shr 8) -band 255),[byte]($n -band 255))
  GetterWriteBytes $ms $be
}
function GetterAscii([string]$s){
  NeedNodeProof ($s.Length -gt 0 -and $s.Length -le 8192 -and $s -cmatch '\A[\x0a\x20-\x7e]+\z')
  return ,[Text.Encoding]::ASCII.GetBytes($s)
}
function GetterGitBlob([byte[]]$raw){
  $h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA1)
  try{
    $head=[Text.Encoding]::ASCII.GetBytes(('blob '+$raw.Length+[char]0))
    $h.AppendData($head);$h.AppendData($raw)
    return [Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
  }finally{$h.Dispose()}
}
function GetGetterCommonLines{
  return ,@('format=Hub-v060-getter-source-table-dotnet-v1','repo=brucerry/embedded-linux-diagnostic-hub','repoId=1405501450',('run='+$env:GITHUB_RUN_ID),('head='+$env:GITHUB_SHA),('ref='+$env:GITHUB_REF),('workflow='+$env:GITHUB_WORKFLOW_REF),'lockSha=8ef39b7f12d0b127c48dd4cc5b4dba45d485faa7e6067f0f38343b9430210c6d','sri=sha512-F+nKc0xW+kVbBRhFzaMgPy3KwmuNTYX1fx6+FxxoSnNgwYX6LD7AKBTWkU0MQ6IBoe7dz069CNkR673sPAgkCQ==','recipient=7f8fb640c74a62c6f163e2e5931f5ed6b52fb72e22207cdaad66918839a8d179')
}
function GetGetterPayload($a,$archive,$manifest){
  $d=$a.owner.npmTarData
  NeedNodeProof (-not $d.verified -and -not $d.pending -and $d.sources.Count -eq 4 -and $d.selectedBytes -le 524288)
  $names=@('package.json','dist/cjs/index.js','dist/cjs/Cache.js','dist/cjs/artifact-utils.js')
  CheckGetterDescriptor $d.sources['package.json']
  $lines=[Collections.Generic.List[string]]::new()
  foreach($line in ((GetGetterCommonLines)+@('lockGit=308bc9e8e01cd9cbba160d3cf3e0981af6eb5fa5',('archiveBytes='+$archive.size),('archiveSha512='+$archive.sha512),('physicalRows='+$d.physicalRows),'roles=4'))){$lines.Add($line)}
  foreach($n in $names){
    $raw=$d.sources[$n];$null=GetGetterStrictText $raw;$sha=HashNodeBytes $raw
    NeedNodeProof ($manifest.files[$n].size -eq $raw.Length -and $manifest.files[$n].sha -ceq $sha)
    $lines.Add(('role='+$n+'|'+$raw.Length+'|'+$sha+'|'+(GetterGitBlob $raw)))
  }
  $meta=GetterAscii (($lines -join [char]10)+[char]10)
  $mem=[IO.MemoryStream]::new()
  try{
    GetterWriteBytes $mem (GetterAscii 'HGSRC001');GetterWriteLength $mem $meta.Length;GetterWriteBytes $mem $meta
    foreach($n in $names){$raw=$d.sources[$n];GetterWriteLength $mem $raw.Length;GetterWriteBytes $mem $raw}
    NeedNodeProof ($mem.Length -gt 0 -and $mem.Length -le 1048576)
    return ,$mem.ToArray()
  }finally{$mem.Dispose()}
}
function NewGetterEnvelope($c,[byte[]]$plain){
  NeedNodeProof ($c.ready -and -not $c.closed -and -not $c.pending -and $plain.Length -gt 0 -and $plain.Length -le 1048576)
  CheckGetterRecipientTime;CheckGetterProviderRows $c $false
  $c.pending=$true
  $c.key=[Security.Cryptography.RandomNumberGenerator]::GetBytes(32);$c.nonce=[Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
  $wrap=$c.rsa.Encrypt($c.key,[Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)
  NeedNodeProof ($wrap.Length -eq 384 -and $c.key.Length -eq 32 -and $c.nonce.Length -eq 12)
  $lines=(GetGetterCommonLines)+@('recipientExpires=2026-12-28T03:17:58Z','oaepLabel=empty','nonceBytes=12','wrapBytes=384',('plainBytes='+$plain.Length),('cipherBytes='+$plain.Length),'tagBytes=16')
  $head=GetterAscii (($lines -join [char]10)+[char]10)
  $mem=[IO.MemoryStream]::new()
  try{
    GetterWriteBytes $mem (GetterAscii 'HGENV001');GetterWriteLength $mem $head.Length;GetterWriteBytes $mem $head;GetterWriteBytes $mem $c.nonce;GetterWriteBytes $mem $wrap
    $aad=$mem.ToArray();$cipher=[byte[]]::new($plain.Length);$tag=[byte[]]::new(16)
    $c.aes=[Security.Cryptography.AesGcm]::new($c.key,16)
    $c.aes.Encrypt($c.nonce,$plain,$cipher,$tag,$aad)
    $c.aes.Dispose();$c.aes=$null
    [Array]::Clear($c.key,0,$c.key.Length);$c.key=$null
    GetterWriteBytes $mem $cipher;GetterWriteBytes $mem $tag
    NeedNodeProof ($mem.Length -eq $aad.Length+$plain.Length+16 -and $mem.Length -le 2097152)
    $result=$mem.ToArray()
  }finally{$mem.Dispose()}
  CheckGetterProviderRows $c $false;$c.pending=$false
  return ,$result
}
function WriteGetterCiphertext($a,$c,[byte[]]$bytes){
  NeedNodeProof ($c.ready -and -not $c.pending -and -not $c.closed -and $bytes.Length -gt 0 -and $bytes.Length -le 2097152)
  CheckGetterRecipientTime
  $owner=$a.owner;$p=Join-Path $a.root 'getter-source-table.bin'
  NeedNodeProof (-not (Test-Path -LiteralPath $p))
  $sid=[Security.Principal.SecurityIdentifier]::new($owner.materializeSid);$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $sec=[Security.AccessControl.FileSecurity]::new();$sec.SetOwner($sid);$sec.SetAccessRuleProtection($true,$false)
  foreach($principal in @($sid,$system)){$sec.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal,'FullControl','Allow'))}
  $rights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ReadPermissions
  $c.pending=$true;$c.writer=[IO.FileSystemAclExtensions]::Create([IO.FileInfo]::new($p),[IO.FileMode]::CreateNew,$rights,[IO.FileShare]::None,65536,[IO.FileOptions]::None,$sec)
  $c.writerHandle=$c.writer.SafeFileHandle
  NeedNodeProof (-not $c.writerHandle.IsClosed -and -not $c.writerHandle.IsInvalid -and $c.writer.Length -eq 0)
  $acl=NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($c.writer)) $owner.materializeSid $false
  $c.writer.Write($bytes,0,$bytes.Length);$c.writer.Flush($true);NeedNodeProof ($c.writer.Length -eq $bytes.Length)
  $c.writer.Dispose();NeedNodeProof ($c.writerHandle.IsClosed);$c.writer=$null;$c.writerHandle=$null
  $facts=NodePrivateNamedFacts $p $owner.materializeSid $false;$sha=HashNodeBytes $bytes
  NeedNodeProof ($facts.size -eq $bytes.Length -and $facts.acl -ceq $acl)
  $row=HoldNodeProofFile $owner $p $bytes.Length $sha 2097152
  NeedNodeProof ((NodePrivateAclFacts ([IO.FileSystemAclExtensions]::GetAccessControl($row.stream)) $owner.materializeSid $false) -ceq $facts.acl)
  CheckNodePrivateFacts $owner $facts;$c.pending=$false
  return [pscustomobject]@{facts=$facts;row=$row;size=$bytes.Length;sha=$sha}
}
function RetireGetterProvider($c){
  NeedNodeProof ($c.ready -and -not $c.pending -and -not $c.closed -and $null -eq $c.key -and $null -eq $c.aes -and $null -eq $c.writer)
  CheckGetterProviderRows $c $false;$c.pending=$true
  $c.rsa.Dispose();$c.rsa=$null
  foreach($r in $c.rows){$r.stream.Dispose();NeedNodeProof ($r.handle.IsClosed)}
  CheckGetterProviderRows $c $true;$c.closed=$true;$c.pending=$false
}
# Transfer exactly two finite values via the runner-owned empty output file.
function WriteGetterOutputReceipt($c,[long]$size,[string]$sha){
  NeedNodeProof ($c.closed -and -not $c.pending -and $size -gt 0 -and $size -le 2097152 -and $sha -cmatch '\A[a-f0-9]{64}\z')
  $dir=Join-Path $env:RUNNER_TEMP '_runner_file_commands';$null=PlainNodePath $dir $true
  $outPath=$env:GITHUB_OUTPUT
  NeedNodeProof ([IO.Path]::GetDirectoryName($outPath) -ceq $dir -and [IO.Path]::GetFileName($outPath) -cmatch '\Aset_output_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\z')
  $item=PlainNodePath $outPath $false;NeedNodeProof ($item.Length -eq 0)
  $data=[Text.Encoding]::ASCII.GetBytes(('cipherbytes='+$size+[char]10+'ciphersha='+$sha+[char]10))
  $c.pending=$true;$c.writer=[IO.File]::Open($outPath,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::None);$c.writerHandle=$c.writer.SafeFileHandle
  NeedNodeProof (-not $c.writerHandle.IsClosed -and -not $c.writerHandle.IsInvalid -and $c.writer.Length -eq 0)
  $c.writer.Write($data,0,$data.Length);$c.writer.Flush($true);NeedNodeProof ($c.writer.Length -eq $data.Length)
  $c.writer.Dispose();NeedNodeProof ($c.writerHandle.IsClosed);$c.writer=$null;$c.writerHandle=$null
  $item=PlainNodePath $outPath $false
  NeedNodeProof ($item.Length -eq $data.Length -and [Convert]::ToHexString([IO.File]::ReadAllBytes($outPath)) -ceq [Convert]::ToHexString($data))
  $c.pending=$false
}
