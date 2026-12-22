param([string]$Commit,[string]$Tree,[string]$Run,[string]$Sid,[string]$SetupSha,
      [string]$SetupBytes,[string]$AddonSha,[string]$Version)
$ErrorActionPreference='Stop'
try {
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $principal=[Security.Principal.WindowsPrincipal]::new($identity)
    if (-not [Environment]::UserInteractive -or $identity.User.Value -cne $Sid -or
        $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Wrong interactive owner.' }
    $homePath=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
    $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
    if (-not $homePath -or $local -ine (Join-Path $homePath 'AppData/Local') -or
        $roaming -ine (Join-Path $homePath 'AppData/Roaming')) { throw 'Mixed profile paths.' }
    $env:USERPROFILE=$homePath; $env:LOCALAPPDATA=$local; $env:APPDATA=$roaming
    $env:TEMP=Join-Path $local 'Temp'; $env:TMP=$env:TEMP
    [void][IO.Directory]::CreateDirectory($env:TEMP)
    Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
    & "$PSScriptRoot/node.exe" "$PSScriptRoot/install.cjs" $Commit $Tree $Run $Sid $SetupSha $SetupBytes $AddonSha $Version
    exit $LASTEXITCODE
} catch { [Console]::Error.WriteLine('HUB_ASSISTED_SETUP_FAILURE phase=standard-profile'); exit 1 }
