using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

// This independent, unnamed job observes the ordinary-user controller and its children.
// No handle inheritance, breakaway, termination or kill-on-close policy is requested.
public sealed class HubInstallerJob : IDisposable {
    [StructLayout(LayoutKind.Sequential)]
    struct Accounting {
        public long User, Kernel, IntervalUser, IntervalKernel;
        public uint Faults, Total, Active, Terminated;
    }
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool member);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job, int type, out Accounting value, int size, out int returned);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
    IntPtr handle;
    Accounting Read() {
        Accounting row;
        int returned;
        int size=Marshal.SizeOf(typeof(Accounting));
        if (!QueryInformationJobObject(handle, 1, out row, size, out returned) || returned!=size)
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return row;
    }
    public HubInstallerJob(Process controller) {
        handle=CreateJobObject(IntPtr.Zero,null);
        if(handle==IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        try {
            bool member;
            if (!AssignProcessToJobObject(handle,controller.Handle) ||
                !IsProcessInJob(controller.Handle,handle,out member) || !member)
                throw new Win32Exception(Marshal.GetLastWin32Error());
            Accounting initial=Read();
            if(initial.Active!=1 || initial.Total!=1 || controller.HasExited)
                throw new InvalidOperationException("Expected only the waiting controller.");
        } catch { Dispose(); throw; }
    }
    public uint Join(uint minimum=3) {
        Stopwatch watch=Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds < 20000) {
            Accounting state=Read();
            if (state.Active==0) {
                if (state.Total<minimum || state.Total>2048 || state.Terminated!=0)
                    throw new InvalidOperationException("Unexpected job accounting.");
                return state.Total;
            }
            Thread.Sleep(100);
        }
        throw new TimeoutException("Installer process tree is still active.");
    }
    public void Dispose() {
        IntPtr owned=handle;
        handle=IntPtr.Zero;
        if(owned!=IntPtr.Zero && !CloseHandle(owned)) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
}
