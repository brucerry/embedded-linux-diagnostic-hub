$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or $env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
    $env:RUNNER_ARCH -cne 'X64') { throw 'Require the approved hosted Windows custody venue.' }
$receiptPath = Join-Path $env:RUNNER_TEMP 'hub-standard-tested.json'
$receiptItem = Get-Item -LiteralPath $receiptPath
if ($receiptItem.PSIsContainer -or ($receiptItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    $receiptItem.Length -le 0 -or $receiptItem.Length -gt 4096) { throw 'Invalid trial receipt file.' }
$receipt = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json -AsHashtable

$gpg = Join-Path $env:ProgramFiles 'Git/usr/bin/gpg.exe'
$bin = Get-Item -LiteralPath $gpg
if ($bin.PSIsContainer -or ($bin.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid Git for Windows GPG executable.' }
$cygpath = Join-Path $env:ProgramFiles 'Git/usr/bin/cygpath.exe'
$converter = Get-Item -LiteralPath $cygpath
if ($converter.PSIsContainer -or ($converter.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid Git for Windows path converter.' }
function Convert-GpgPath([string] $path) {
    $unix = @(& $cygpath -u -- $path)
    if ($LASTEXITCODE -ne 0 -or $unix.Count -ne 1 -or $unix[0] -cnotmatch '^/[A-Za-z]/[^\\:\r\n]+$') { throw 'Cannot bind Windows path to GPG.' }
    $windows = @(& $cygpath -w -- $unix[0])
    if ($LASTEXITCODE -ne 0 -or $windows.Count -ne 1 -or -not [string]::Equals([IO.Path]::GetFullPath($path), [IO.Path]::GetFullPath($windows[0]), [StringComparison]::OrdinalIgnoreCase)) { throw 'GPG path failed round-trip.' }
    return $unix[0]
}
$root = Join-Path $env:RUNNER_TEMP ('hub-gpg-probe-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $root
$keyring = Join-Path $root 'sender'
$null = New-Item -ItemType Directory -Path $keyring
$fingerprint = '2439EB1FA2FDDEFC7620C629CE6C0A185CBA3C6C'
$public = Join-Path $root 'public.gpg'
[IO.File]::WriteAllBytes($public, [Convert]::FromBase64String('mQGNBGsQiygBDADGfgpdGqjfZIXhVdsP8US/4Useboo4j6UDEO0V7hvk74eDKjwfysYrS96GkWCsjghn1Nx/MSiKqiGb3hwpcN2iBDURg3BJnW2POPHLntAwcc4ZzHgm1xsO0qVrvTaqwB+IpF5AVbOGT+O68WV9930PjS3OEdOaGDQuQshZUA0l5zMG3n4b8xPr3qALxAgMGSIfirLTJOkut2I+P9kF+TMpgLW2JpsM4dplLt60bPJwgpBzSyddatwK0bigJeaKIgVX2t0tCU/Qxxk1s1eSqfsdReAsO/+By9aYpNaZqQ+Q8sSeJeU+sxIqIrQopS6dQWV6dOwK4pzZllB9kSAlkc372eAXIrQhEw/YBW7G043UmRjNkPxH0q2lUpMdF2VpxbFwvWoL7rQU8LaIkCAnWB0xyI+Qr59xH046mNEa8HAJHbg8fCZ0UYkZGH+/nYMdQvKCHg42L2Yvc95rOw/kWfBqUI00W8haWhSxFjYyQ7Zg+lw77JJj8wtLgA3f40VDRgMAEQEAAbQ6SHViIHYwLjYuMCB0ZXN0LXBhY2thZ2UgdHJhbnNmZXIgPGZpeHR1cmVAZXhhbXBsZS5pbnZhbGlkPokB1AQTAQoAPhYhBCQ56x+i/d78diDGKc5sChhcujxsBQJrEIsoAhsNBQkACTqABQsJCAcCBhUKCQgLAgQWAgMBAh4BAheAAAoJEM5sChhcujxsbi4L/iwXxhtjDaq8SUAnAezS3vFrwqHtrdSPseSBznwJ6+oDfZ+9o5aQ3SZlX4n8lmXL2O9piz98/mrL109aNvFpaWOtj2O/DOkTqeXjU5Adrv8LiMXZWo6i+mGpiAn/hd9n/TX5sB5/OHRC85sM3ZGU6qcpcLHZHHrlpbS0pPsRU8qCMm7D9n7xQvkvbi9BSekFefFdqCjHWE3PwT1mZlZpDAEr6s+dARYHmqyy+is2vOTmMQbWbdYiRsxIRSv5sKyP97D6RosSU0ocFY/8I1waDePhEBiWrzRu/H+XpSo/luDl/a7eEk5+2XV6AVEKfOKM1JPwN72srcxrVTC9/0Lr75kYQywB1pCFMpxuTMuE3pFYr9Ltakwx3EFGzQWuRdVw2cwqjEVEfF+dzm5aSH1SuQhBSyQfI2Ro2UkJJKSnB6OKEK4U7adlge5z0eshRczXPJxfetLJZHvh6Sxng636nl8SM3k8bALmh8WrGsgNJQRZREk/VGh4teWs+9guUlttEQ=='))
$gargs = @('--homedir', (Convert-GpgPath $keyring), '--batch', '--no-tty')
& $gpg @gargs --import (Convert-GpgPath $public)
if ($LASTEXITCODE -ne 0) { throw 'Public key import failed.' }
$listing = @(& $gpg @gargs --with-colons --list-keys)
$listed = @($listing | Where-Object { $_ -like 'fpr:*' } | ForEach-Object { ($_ -split ':')[9] })
if ($LASTEXITCODE -ne 0 -or $listed.Count -ne 1 -or $listed[0] -cne $fingerprint) { throw 'Public key identity differs.' }
$secret = @(& $gpg @gargs --with-colons --list-secret-keys)
if ($LASTEXITCODE -ne 0 -or @($secret | Where-Object { $_ -match '^sec:' }).Count -ne 0) { throw 'Sender keyring is not public-only.' }
if ((git rev-parse HEAD) -cne $env:HUB_PRODUCT_SHA) { throw 'Unexpected tested Setup source.' }
$names = @('Diagnostic-Hub-Windows-x64-Setup.exe','Diagnostic-Hub-Windows-x64-Setup.exe.sha256','Diagnostic-Hub-Windows-x64-Setup.exe.info.json','diagnostic-hub-setup-payload.json','hub-standard-tested.json')
$inputs = @(('release/' + $names[0]), ('release/' + $names[1]), ('release/' + $names[2]), ('release/win-unpacked/' + $names[3]), $receiptPath)
$inputs = @($inputs | ForEach-Object { (Get-Item -LiteralPath $_).FullName })
$caps = @(268435456,256,2048,131072,4096)
$zip = Join-Path $root 'candidate.zip'
$ciphertext = Join-Path $env:RUNNER_TEMP 'hub-v060-candidate.gpg'
if ((Test-Path -LiteralPath $zip) -or (Test-Path -LiteralPath $ciphertext)) { throw 'Handoff output already exists.' }
$hashes = @()
for ($i=0; $i -lt $inputs.Count; $i++) {
    $item = Get-Item -LiteralPath $inputs[$i]
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Name -cne $names[$i] -or $item.Length -le 0 -or $item.Length -gt $caps[$i]) { throw 'Invalid handoff input.' }
    $hashes += (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
}
& (Join-Path $PSScriptRoot 'custody-guard.ps1') -Receipt $receipt -Source $env:HUB_PRODUCT_SHA -Controller $env:GITHUB_SHA -RunId $env:GITHUB_RUN_ID -SetupHash $hashes[0] -ManifestHash $hashes[3]
$manifest = Get-Content -LiteralPath $inputs[3] -Raw | ConvertFrom-Json -AsHashtable
$entry = @($manifest.files | Where-Object { $_.path -ceq 'Diagnostic Hub.exe' })
if ($manifest.sourceCommit -cne $env:HUB_PRODUCT_SHA -or $entry.Count -ne 1 -or $entry[0].sha256 -cne $receipt.installedAppSHA256) {
    throw 'Tested installed app differs from the sealed manifest.'
}
Compress-Archive -LiteralPath $inputs -DestinationPath $zip -CompressionLevel NoCompression
$archiveFile = Get-Item -LiteralPath $zip
if ($archiveFile.Length -le 0 -or $archiveFile.Length -gt 269000000) { throw 'Archive bound failed.' }
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    if ($archive.Entries.Count -ne $names.Count) { throw 'Archive inventory differs.' }
    for ($i=0; $i -lt $names.Count; $i++) {
        $entry = $archive.GetEntry($names[$i])
        if ($null -eq $entry -or $entry.Length -le 0 -or $entry.Length -gt $caps[$i]) { throw 'Invalid archive entry.' }
        $stream = $entry.Open()
        try { $actual = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant() }
        finally { $stream.Dispose() }
        if ($actual -cne $hashes[$i]) { throw 'Packaged bytes differ.' }
    }
} finally { $archive.Dispose() }
& $gpg @gargs --trust-model always --recipient $fingerprint --compress-algo none --cipher-algo AES256 --force-mdc --output (Convert-GpgPath $ciphertext) --encrypt (Convert-GpgPath $zip)
if ($LASTEXITCODE -ne 0) { throw 'Setup archive encryption failed.' }
$sealed = Get-Item -LiteralPath $ciphertext
if ($sealed.PSIsContainer -or ($sealed.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $sealed.Length -le 100 -or $sealed.Length -gt 270000000) { throw 'Encrypted artifact bound failed.' }
Write-Output ('::notice title=Same-run encrypted Windows custody::' + (@{source=$env:HUB_PRODUCT_SHA; controller=$env:GITHUB_SHA; runId=$env:GITHUB_RUN_ID; setupSHA256=$hashes[0]; payloadManifestSHA256=$hashes[3]; trialReceiptSHA256=$hashes[4]; encryptedBytes=$sealed.Length; encryptedSHA256=(Get-FileHash -LiteralPath $ciphertext -Algorithm SHA256).Hash.ToLowerInvariant(); releaseAcceptance=$false} | ConvertTo-Json -Compress))
