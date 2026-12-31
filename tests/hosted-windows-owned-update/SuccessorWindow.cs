using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class HubOwnedSuccessorWindow {
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    public static bool IsVisible(Process process, long birth, IntPtr hwnd) {
        if (process == null || process.HasExited || hwnd == IntPtr.Zero ||
            process.SafeHandle.IsInvalid || process.SafeHandle.IsClosed ||
            process.StartTime.ToFileTimeUtc() != birth) return false;
        if (!IsWindow(hwnd) || GetWindowThreadProcessId(hwnd,out uint pid) == 0 ||
            pid != (uint)process.Id || !IsWindowVisible(hwnd) || IsIconic(hwnd)) return false;
        process.Refresh();
        return !process.HasExited && process.StartTime.ToFileTimeUtc() == birth &&
            process.MainWindowHandle == hwnd &&
            GetWindowThreadProcessId(hwnd,out uint after) != 0 && after == pid;
    }
}
