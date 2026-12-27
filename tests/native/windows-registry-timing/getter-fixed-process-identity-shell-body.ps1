try{
  $ErrorActionPreference='Stop'
  $ProgressPreference='SilentlyContinue'
  $PSModuleAutoLoadingPreference='None'
  $controllerScript=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','getter-fixed-process-identity.ps1')
  $controllerItem=[IO.FileInfo]::new($controllerScript)
  if(-not $controllerItem.Exists -or ($controllerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $controllerItem.Length -ne 29442){throw 'controller-source-refused'}
  $controllerRaw=[IO.File]::ReadAllBytes($controllerScript)
  if($controllerRaw.Length -ne 29442 -or [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($controllerRaw)).ToLowerInvariant() -cne '5ba50e45cde2ebb6843ec55997c2d1edfc84ec18d27864d6fcc14c7195cf15e5'){throw 'controller-source-refused'}
  & ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($controllerRaw))) -WrapperPath $PSCommandPath
  exit 0
}catch{[Console]::WriteLine('HUB_GETTER_FIXED_PROCESS_IDENTITY_REFUSED phase=wrapper');exit 1}