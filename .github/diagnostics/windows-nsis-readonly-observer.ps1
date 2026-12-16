param(
 [Parameter(Mandatory)][string]$Archive,
 [Parameter(Mandatory)][string]$Compiler,
 [Parameter(Mandatory)][string]$Installed,
 [Parameter(Mandatory)][string]$PrivateTemp,
 [Parameter(Mandatory)][int]$LauncherPid,
 [Parameter(Mandatory)][int]$RelocatedPid
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
function Plain([string]$p) {
 $i=Get-Item -LiteralPath $p
 for($j=$i;$null -ne $j;$j=$j.Parent) {
   if($j.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'reparse path'}
   if($j -is [IO.FileInfo]){$j=$j.Directory; if($j.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'reparse parent'}}
 }
 return $i.FullName
}
function OpenRead([string]$p) {
 return [IO.File]::Open((Plain $p),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
}
function Digest([IO.Stream]$stream) {
 $sha=[Security.Cryptography.SHA256]::Create()
 try { $stream.Position=0; return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLowerInvariant() }
 finally { $sha.Dispose() }
}
$opened=@()
try {
 if(Test-Path Env:ELECTRON_BUILDER_NSIS_DIR){throw 'compiler override'}
 $archiveFull=Plain $Archive
 $compilerFull=Plain $Compiler
 if([IO.Path]::GetFileName($archiveFull) -cne 'nsis-3.0.4.1.7z' -or $compilerFull -notmatch '\\Bin\\makensis\.exe$'){throw 'compiler name'}
 $ar=OpenRead $archiveFull; $opened+= $ar
 $compilerFile=OpenRead $compilerFull; $opened+= $compilerFile
 $a=Digest $ar
 if($a -cne '9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa'){throw 'compiler archive hash'}
 if($LauncherPid -le 0 -or $RelocatedPid -le 0 -or $LauncherPid -eq $RelocatedPid){throw 'pid admission'}
 $parent=[Diagnostics.Process]::GetProcessById($LauncherPid)
 $child=[Diagnostics.Process]::GetProcessById($RelocatedPid)
 $null=$parent.SafeHandle; $null=$child.SafeHandle
 $expected=Plain $Installed
 $tmp=Plain $PrivateTemp
 $childImage=Plain $child.MainModule.FileName
 $dir=([IO.FileInfo]::new($childImage)).Directory
 $inside=$false
 for($n=$dir;$null -ne $n;$n=$n.Parent) { if($n.FullName -ieq $tmp){$inside=$true;break} }
 if((Plain $parent.MainModule.FileName) -ine $expected -or $childImage -ieq $expected -or
    -not $inside){throw 'literal image path mismatch'}
 $installedFile=OpenRead $expected; $opened+= $installedFile
 $childFile=OpenRead $childImage; $opened+= $childFile
 $image=Digest $installedFile
 $cim=Get-CimInstance Win32_Process -Filter "ProcessId = $RelocatedPid"
 if($null -eq $cim -or $cim.ParentProcessId -ne $LauncherPid -or $child.StartTime -lt $parent.StartTime -or
    $child.SessionId -ne $parent.SessionId -or $child.SessionId -le 0 -or $image -cne (Digest $childFile) -or
    $child.HasExited -or (Plain $child.MainModule.FileName) -ine $childImage){throw 'child calibration mismatch'}
 [ordered]@{ archiveSha=$a; vendorBundle='3.0.4.1'; compilerSha=(Digest $compilerFile);
 compilerPeVersion=[Diagnostics.FileVersionInfo]::GetVersionInfo($compilerFull).FileVersion;
 vendorEquivalence=$false; relocatedImageSha=$image; pathAndLineageObserved=$true;
 standardTokenProved=$false; compilerExecutionProved=$false; removeExecuted=$false; releaseAcceptance=$false } |
 ConvertTo-Json -Compress
} finally { foreach($f in $opened){$f.Dispose()} }

