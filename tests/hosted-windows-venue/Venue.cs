using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class HubHostedVenue {
    [DllImport("kernel32.dll", ExactSpelling=true)] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", ExactSpelling=true)] static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll", ExactSpelling=true)] static extern IntPtr GetThreadDesktop(uint thread);
    [DllImport("user32.dll", EntryPoint="GetUserObjectInformationW", CharSet=CharSet.Unicode, SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)] static extern bool UserObjectInfo(IntPtr handle, int index, StringBuilder buffer, uint bytes, out uint needed);
    static string LocalName(IntPtr handle) {
        if (handle==IntPtr.Zero) return null;
        var b=new StringBuilder(64);
        uint need;
        return UserObjectInfo(handle,2,b,128,out need) && need>=2 && need<=128 ? b.ToString() : null;
    }
    public static string Observe() {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return "platform-refused";
        if (!Environment.UserInteractive) return "noninteractive";
        using (var self=Process.GetCurrentProcess()) {
            if (self.SessionId<=0) return "session-refused";
        }
        if (!string.Equals(LocalName(GetProcessWindowStation()),"WinSta0",StringComparison.OrdinalIgnoreCase)) return "station-refused";
        if (!string.Equals(LocalName(GetThreadDesktop(GetCurrentThreadId())),"Default",StringComparison.OrdinalIgnoreCase)) return "desktop-refused";
        return "own-default-interactive-desktop";
    }
}
