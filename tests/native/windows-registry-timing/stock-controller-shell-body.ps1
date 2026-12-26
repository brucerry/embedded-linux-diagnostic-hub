try{
  $ErrorActionPreference='Stop'
  $ProgressPreference='SilentlyContinue'
  $PSModuleAutoLoadingPreference='None'
  $controllerScript=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','stock-controller-readonly-diagnostic.ps1')
  $controllerItem=[IO.FileInfo]::new($controllerScript)
  if(-not $controllerItem.Exists -or ($controllerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $controllerItem.Length -ne 12036){throw 'controller-source-refused'}
  $controllerRaw=[IO.File]::ReadAllBytes($controllerScript)
  if($controllerRaw.Length -ne 12036 -or [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($controllerRaw)).ToLowerInvariant() -cne '9d0502f056ac10e29e9a34b1fff5eb85083715573023f4812cb00cbc8c3e54e6'){throw 'controller-source-refused'}
  & ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($controllerRaw))) -WrapperPath $PSCommandPath
  exit 0
}catch{[Console]::WriteLine('HUB_STOCK_CONTROLLER_READONLY_REFUSED phase=wrapper');exit 1}