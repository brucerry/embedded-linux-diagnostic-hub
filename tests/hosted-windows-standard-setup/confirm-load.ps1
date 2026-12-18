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
if ((Get-Variable -Name 'NormalObserverCompile' -ValueOnly -ErrorAction SilentlyContinue) -eq $true) {
    $files=@('TargetToken.cs','ConfirmRelocation.cs','ConfirmCaption.cs','ConfirmText.cs','ConfirmBounded.cs','NormalJob.cs','NormalWitness.cs' | ForEach-Object {Join-Path $PSScriptRoot $_})
}
if ((Get-Variable -Name 'ExecuteNormalRemoval' -ValueOnly -ErrorAction SilentlyContinue) -eq $true) {
    $files+=@('RetainedChild.cs','NormalConfirm.cs','FinishContract.cs','FinishWitness.cs' | ForEach-Object { Join-Path $PSScriptRoot $_ })
}
$systemRef = Join-Path $PSHOME 'ref'
if (-not (Test-Path -LiteralPath $systemRef -PathType Container)) { throw 'PowerShell framework references unavailable.' }
for($ancestor = Get-Item -LiteralPath $systemRef -Force; $null -ne $ancestor; $ancestor = $ancestor.Parent) {
    if($ancestor -isnot [IO.DirectoryInfo] -or -not $ancestor.Exists -or ($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Framework reference location is not ordinary.' }
}
$baseRefs = @(Get-ChildItem -LiteralPath $systemRef -File -Filter '*.dll' | Sort-Object Name)
if ($baseRefs.Count -lt 100 -or $baseRefs.Count -gt 250 -or @($baseRefs | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count -ne 0) {
    throw 'Unexpected PowerShell framework reference census.'
}
if (@($baseRefs | Where-Object { $_.Name -cin @('UIAutomationClient.dll','UIAutomationTypes.dll') }).Count -ne 0) {
    throw 'Duplicate UI Automation references are not admitted.'
}
Add-Type -Path $files -ReferencedAssemblies (@($baseRefs | ForEach-Object FullName) + $refs)
