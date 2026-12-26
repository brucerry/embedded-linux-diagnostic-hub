try{
  $ErrorActionPreference='Stop'
  $ProgressPreference='SilentlyContinue'
  $PSModuleAutoLoadingPreference='None'
  $controllerScript=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','stock-controller-readonly-diagnostic.ps1')
  $controllerItem=[IO.FileInfo]::new($controllerScript)
  if(-not $controllerItem.Exists -or ($controllerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $controllerItem.Length -ne 12567){throw 'controller-source-refused'}
  $controllerRaw=[IO.File]::ReadAllBytes($controllerScript)
  if($controllerRaw.Length -ne 12567 -or [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($controllerRaw)).ToLowerInvariant() -cne '47d00122c2dfbbc880ae61a4edb671ea33f1f436392c70adace080e3a889f09a'){throw 'controller-source-refused'}
  & ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($controllerRaw))) -WrapperPath $PSCommandPath
  exit 0
}catch{[Console]::WriteLine('HUB_STOCK_CONTROLLER_READONLY_REFUSED phase=wrapper');exit 1}