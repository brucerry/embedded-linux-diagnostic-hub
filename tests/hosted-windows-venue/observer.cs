using System;
using System.Runtime.InteropServices;
using System.Text;

public static class HubFixtureWindow {
    private delegate bool Visitor(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll", SetLastError=true)]
    private static extern bool EnumWindows(Visitor visit, IntPtr param);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int n);
    [DllImport("user32.dll", SetLastError=true)]
    private static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    public static IntPtr Find(int pid, string title) {
        IntPtr one = IntPtr.Zero;
        bool ambiguous = false;
        bool listed = EnumWindows((hwnd, param) => {
            if (Matches(hwnd, pid, title)) {
                if (one != IntPtr.Zero) ambiguous = true;
                one = hwnd;
            }
            return true;
        }, IntPtr.Zero);
        if (!listed || ambiguous) throw new InvalidOperationException("Window enumeration was not unique and complete.");
        return one;
    }
    private static bool Matches(IntPtr hwnd, int pid, string title) {
        if (hwnd == IntPtr.Zero || !IsWindowVisible(hwnd) ||
            GetWindowThreadProcessId(hwnd, out uint owner) == 0 || owner != (uint)pid) return false;
        var text = new StringBuilder(96);
        return GetWindowText(hwnd, text, text.Capacity) == title.Length &&
               String.Equals(text.ToString(), title, StringComparison.Ordinal);
    }
    public static bool CloseFixture(IntPtr hwnd, int pid, string title) {
        return Matches(hwnd, pid, title) && PostMessage(hwnd, 0x10, IntPtr.Zero, IntPtr.Zero);
    }
}
