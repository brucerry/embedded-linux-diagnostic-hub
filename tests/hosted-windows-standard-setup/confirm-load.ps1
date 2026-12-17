$fx=[System.Runtime.InteropServices.RuntimeInformation]::FrameworkDescription
if ($fx -notmatch '^\.NET ([0-9]+)\.') { throw 'unknown framework' }
$major=$Matches[1]
$roots=@((Join-Path $PSHOME '.'),(Join-Path $env:ProgramFiles 'dotnet/shared/Microsoft.WindowsDesktop.App'))
$refs=@()
foreach($base in $roots) {
  if(-not (Test-Path -LiteralPath $base -PathType Container)){continue}
  $candidates=@($base)+@(Get-ChildItem -LiteralPath $base -Directory | Where-Object {$_.Name -match ('^'+$major+'\.[0-9]+\.[0-9]+$')} | Sort-Object -Property @{Expression={[version]$_.Name};Descending=$true} | ForEach-Object FullName)
  foreach($p in $candidates) {
    $names=@('UIAutomationTypes.dll','UIAutomationClient.dll')
    $test=@($names | ForEach-Object {Join-Path $p $_})
    if(@($test | Where-Object {Test-Path -LiteralPath $_ -PathType Leaf}).Count -eq 2) {$refs=$test;break}
  }
  if($refs.Count -eq 2){break}
}
if($refs.Count -ne 2){throw 'matching Windows desktop UIA assemblies not found'}
foreach($ref in $refs){$null=[Reflection.Assembly]::LoadFrom($ref)}
$files=@('TargetToken.cs','ConfirmOpen.cs','ConfirmProbe.cs','ConfirmRelocation.cs','DebugImage.cs','ConfirmCaption.cs','ConfirmText.cs','ConfirmBounded.cs' | ForEach-Object {Join-Path $PSScriptRoot $_})
Add-Type -Path $files -ReferencedAssemblies ($refs+@('System.Runtime','System.Collections','System.Threading','System.Runtime.InteropServices','System.Security.Principal.Windows','System.Security.AccessControl','System.ComponentModel.Primitives','System.Diagnostics.Process','System.Security.Cryptography','System.Text.RegularExpressions'))
