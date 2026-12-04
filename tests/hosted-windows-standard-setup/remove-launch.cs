using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

// Disposable Windows CI only. Pause this exact, newly created launcher at
// entry so even a very fast NSIS handoff cannot outrun the token/image check.
public sealed class HubRemoveLaunch : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Startup {
        public uint size;
        public IntPtr reserved, desktop, title;
        public uint x, y, xSize, ySize, xCount, yCount, fill, flags;
        public ushort show, reservedSize;
        public IntPtr reserved2, input, output, error;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Created {
        public IntPtr process, thread;
        public uint pid, tid;
    }
    private sealed class ThreadHandle : SafeHandleZeroOrMinusOneIsInvalid {
        internal ThreadHandle(IntPtr h) : base(true) { SetHandle(h); }
        protected override bool ReleaseHandle() => CloseHandle(handle);
    }
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateProcessW(string app, StringBuilder command,
        IntPtr processAttrs, IntPtr threadAttrs,
        [MarshalAs(UnmanagedType.Bool)] bool inherit, uint flags, IntPtr environment,
        string directory, ref Startup startup, out Created result);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern uint ResumeThread(ThreadHandle t);
    [DllImport("kernel32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool TerminateProcess(SafeProcessHandle p, uint code);
    [DllImport("kernel32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr h);

    private readonly SafeProcessHandle original;
    private readonly ThreadHandle thread;
    private bool attempted;
    private bool started;
    private bool disposed;
    public Process Process { get; }
    public string Born { get; }

    private HubRemoveLaunch(Created created) {
        original = new SafeProcessHandle(created.process, true);
        thread = new ThreadHandle(created.thread);
        try {
            Process = Process.GetProcessById(checked((int)created.pid));
            if (Process.SafeHandle.IsInvalid || Process.SafeHandle.IsClosed || Process.HasExited)
                throw new InvalidOperationException("Fresh launcher handle unavailable.");
            Born = Process.StartTime.ToFileTimeUtc().ToString(CultureInfo.InvariantCulture);
        } catch {
            Dispose();
            throw;
        }
    }

    public static bool IsOwnedShape(string root, string temp) {
        if (String.IsNullOrEmpty(root) || String.IsNullOrEmpty(temp)) return false;
        var shape = @"\A[A-Za-z]:\\(?:[A-Za-z0-9_-]+\\)*Hub-CI-owned-[0-9a-f]{32}\\App\z";
        if (!System.Text.RegularExpressions.Regex.IsMatch(root,shape) || root.Length > 160)
            return false;
        var sibling = root.Substring(0,root.Length-4) + "\\nsis-private";
        return String.Equals(sibling,temp,StringComparison.OrdinalIgnoreCase);
    }

    public static HubRemoveLaunch CreatePaused(string root,string temp) {
        if (!OperatingSystem.IsWindows() || !Environment.UserInteractive || !IsOwnedShape(root,temp) ||
            !String.Equals(Environment.GetEnvironmentVariable("TEMP"),temp,StringComparison.OrdinalIgnoreCase) ||
            !String.Equals(Environment.GetEnvironmentVariable("TMP"),temp,StringComparison.OrdinalIgnoreCase) ||
            !System.IO.Directory.Exists(temp))
            throw new InvalidOperationException("Isolated runner profile not established.");
        var exe = root + "\\Uninstall Diagnostic Hub.exe";
        var command = new StringBuilder("\"" + exe + "\" /ROOT=\"" + root + "\"");
        var si = new Startup { size = (uint)Marshal.SizeOf<Startup>() };
        const uint CreateSuspended = 0x00000004;
        if (!CreateProcessW(exe,command,IntPtr.Zero,IntPtr.Zero,false,CreateSuspended,
                IntPtr.Zero,root,ref si,out var child))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return new HubRemoveLaunch(child);
    }

    // After controller verifies digest, exact path and standard token while
    // suspended, permit only the ordinary installer entry point.
    public void StartVerified(string expectedBirth) {
        if (disposed || attempted || original.IsInvalid || Process.HasExited ||
            !String.Equals(Born,expectedBirth,StringComparison.Ordinal))
            throw new InvalidOperationException("Unverified launcher state.");
        attempted = true;
        uint before = ResumeThread(thread);
        // Any successful resume may have executed code; disposal cannot
        // terminate it using the still-suspended cleanup assumption.
        started = before != UInt32.MaxValue;
        if (before != 1) throw new InvalidOperationException("Unexpected launch suspension count.");
    }

    public void Dispose() {
        if (disposed) return;
        disposed = true;
        try {
            // No code ran through this observer if suspension is intact.
            // Never use name/PID lookup, and never terminate the active copy.
            if (!started && !original.IsInvalid && !original.IsClosed)
                TerminateProcess(original,125);
        } finally {
            Process?.Dispose();
            thread.Dispose();
            original.Dispose();
        }
    }
}
