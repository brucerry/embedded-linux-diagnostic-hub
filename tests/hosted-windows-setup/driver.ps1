param([string]$Commit,[string]$Tree,[string]$Run,[string]$Sid,[string]$SetupSha,
      [string]$SetupBytes,[string]$AddonSha,[string]$Version,[string]$Mode,[string]$Witness)
$ErrorActionPreference='Stop'
$phase='standard-token'
try {
    [Console]::WriteLine('HUB_ASSISTED_SETUP_CHILD_PHASE entered')
    if ($Mode -cnotin @('probe','setup') -or $Witness -cnotin @('busy','repair','recovery','job-retirement')) { throw 'Invalid driver mode.' }
    $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
    $principal=[Security.Principal.WindowsPrincipal]::new($identity)
    if (-not [Environment]::UserInteractive -or $identity.User.Value -cne $Sid -or
        $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Wrong interactive owner.' }
    $go=[Console]::ReadLine()
    if ($go -cnotmatch '^GO_HUB_ASSISTED_SETUP_V2 ([1-9][0-9]{0,18})$') { throw 'No verified parent admission.' }
    $deadline=[long]::Parse($Matches[1],[Globalization.CultureInfo]::InvariantCulture)
    $now=[Diagnostics.Stopwatch]::GetTimestamp()
    $maxSeconds=if($Mode -ceq 'probe'){15}else{150}
    if ($deadline -le $now -or ($deadline-$now) -gt $maxSeconds*[Diagnostics.Stopwatch]::Frequency) { throw 'Invalid parent deadline.' }
    $phase='standard-profile'
    [Console]::WriteLine('HUB_ASSISTED_SETUP_CHILD_PHASE standard-profile')
    $homePath=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
    $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    $roaming=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
    if (-not $homePath -or $local -ine (Join-Path $homePath 'AppData/Local') -or
        $roaming -ine (Join-Path $homePath 'AppData/Roaming')) { throw 'Mixed profile paths.' }
    $env:USERPROFILE=$homePath; $env:LOCALAPPDATA=$local; $env:APPDATA=$roaming
    $env:TEMP=Join-Path $local 'Temp'; $env:TMP=$env:TEMP
    [void][IO.Directory]::CreateDirectory($env:TEMP)
    Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
    $phase='desktop'
    [Console]::WriteLine('HUB_ASSISTED_SETUP_CHILD_PHASE desktop')
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class HubInstallerDesktopProbe {
    [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint tid);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="GetUserObjectInformationW")]
    static extern bool GetObjectName(IntPtr h, int idx, StringBuilder data, uint len, out uint used);
    [StructLayout(LayoutKind.Sequential)] struct UserFlags { public int Inherit, Reserved; public uint Flags; }
    [DllImport("user32.dll", EntryPoint="GetUserObjectInformationW")]
    static extern bool GetFlags(IntPtr h, int idx, out UserFlags data, uint len, out uint used);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y,
        int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    static bool NameIs(IntPtr handle, string name) {
        var value=new StringBuilder(128); uint needed;
        return handle!=IntPtr.Zero && GetObjectName(handle,2,value,256,out needed)
            && needed>0 && needed<=256 && String.Equals(value.ToString(),name,StringComparison.OrdinalIgnoreCase);
    }
    public static bool Verify() {
        var station=GetProcessWindowStation(); UserFlags props; uint used;
        var tid=GetCurrentThreadId();
        if (!NameIs(station,"WinSta0") || !NameIs(GetThreadDesktop(tid),"Default")
            || !GetFlags(station,1,out props,12,out used) || used!=12 || (props.Flags&1)==0) return false;
        var hwnd=CreateWindowEx(0,"STATIC","",0x80000000u,0,0,1,1,
            IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if (hwnd==IntPtr.Zero) return false;
        uint pid;
        bool bound=GetWindowThreadProcessId(hwnd,out pid)==tid && pid==GetCurrentProcessId();
        return DestroyWindow(hwnd) && bound;
    }
}
'@
    if (-not [HubInstallerDesktopProbe]::Verify()) { throw 'No visible interactive desktop authority.' }
    [Console]::WriteLine('HUB_ASSISTED_SETUP_CHILD_PHASE desktop-verified')
    if ($Mode -ceq 'probe') {
        [Console]::WriteLine('HUB_ASSISTED_SETUP_DESKTOP_PREFLIGHT_VERIFIED')
        exit 0
    }
    $phase='node-start'
    [Console]::WriteLine('HUB_ASSISTED_SETUP_CHILD_PHASE node-start')
    & "$PSScriptRoot/node.exe" "$PSScriptRoot/install.cjs" $Commit $Tree $Run $Sid $SetupSha $SetupBytes $AddonSha $Version ($deadline.ToString([Globalization.CultureInfo]::InvariantCulture)) $Witness
    exit $LASTEXITCODE
} catch { [Console]::Error.WriteLine('HUB_ASSISTED_SETUP_FAILURE phase='+$phase+' code=OTHER'); exit 1 }
