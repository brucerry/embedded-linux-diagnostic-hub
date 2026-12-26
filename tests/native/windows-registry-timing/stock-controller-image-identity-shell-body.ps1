try{
  $ErrorActionPreference='Stop'
  $ProgressPreference='SilentlyContinue'
  $PSModuleAutoLoadingPreference='None'
  $controllerScript=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','stock-controller-image-identity-observe.ps1')
  $controllerItem=[IO.FileInfo]::new($controllerScript)
  if(-not $controllerItem.Exists -or ($controllerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $controllerItem.Length -ne 20073){throw 'controller-source-refused'}
  $controllerRaw=[IO.File]::ReadAllBytes($controllerScript)
  if($controllerRaw.Length -ne 20073 -or [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($controllerRaw)).ToLowerInvariant() -cne '2ad9ebb2d75847cd5aa4c3e775090990b5e3fc3dee5f8a1bec637ac006e0720a'){throw 'controller-source-refused'}
  & ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($controllerRaw))) -WrapperPath $PSCommandPath
  exit 0
}catch{[Console]::WriteLine('HUB_STOCK_CONTROLLER_HELD_READONLY_REFUSED phase=wrapper');exit 1}