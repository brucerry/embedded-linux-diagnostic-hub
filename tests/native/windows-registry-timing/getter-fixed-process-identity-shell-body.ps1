try{
  $ErrorActionPreference='Stop'
  $ProgressPreference='SilentlyContinue'
  $PSModuleAutoLoadingPreference='None'
  $controllerScript=[IO.Path]::Combine($env:GITHUB_WORKSPACE,'tests','native','windows-registry-timing','getter-fixed-process-identity.ps1')
  $controllerItem=[IO.FileInfo]::new($controllerScript)
  if(-not $controllerItem.Exists -or ($controllerItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $controllerItem.Length -ne 24458){throw 'controller-source-refused'}
  $controllerRaw=[IO.File]::ReadAllBytes($controllerScript)
  if($controllerRaw.Length -ne 24458 -or [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($controllerRaw)).ToLowerInvariant() -cne '9ae3342ad58ca8d186285dffa05d22a7f9d40ed6178abe63cc50e3557e57c56b'){throw 'controller-source-refused'}
  & ([scriptblock]::Create([Text.UTF8Encoding]::new($false,$true).GetString($controllerRaw))) -WrapperPath $PSCommandPath
  exit 0
}catch{[Console]::WriteLine('HUB_GETTER_FIXED_PROCESS_IDENTITY_REFUSED phase=wrapper');exit 1}