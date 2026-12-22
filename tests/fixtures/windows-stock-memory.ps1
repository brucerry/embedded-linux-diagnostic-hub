param([ValidateRange(2,2147483647)][int]$Target, [ValidateSet('sample','retired')][string]$Operation,
    [string]$Created = '0')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class HubStockMemory {
    const uint Query = 0x1000, Read = 0x10, Sync = 0x100000;
    [StructLayout(LayoutKind.Sequential)]
    struct Counters {
        public uint cb, pageFaultCount;
        public UIntPtr peakWorkingSet, workingSet, quotaPeakPaged, quotaPaged,
            quotaPeakNonPaged, quotaNonPaged, pagefile, peakPagefile, privateUsage;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern SafeProcessHandle OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetProcessTimes(SafeProcessHandle h, out long created, out long exited,
        out long kernel, out long user);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(SafeProcessHandle h, uint flags,
        StringBuilder image, ref uint length);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern uint WaitForSingleObject(SafeProcessHandle h, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool K32GetProcessMemoryInfo(SafeProcessHandle h, ref Counters c, uint size);
    static Exception Error() { return new Win32Exception(Marshal.GetLastWin32Error()); }
    static long Start(SafeProcessHandle h) {
        long start, exit, kernel, user;
        if (!GetProcessTimes(h, out start, out exit, out kernel, out user)) throw Error();
        if (start <= 0) throw new InvalidOperationException();
        return start;
    }
    public sealed class Result {
        public uint pid {get;set;}
        public string created {get;set;}
        public string image {get;set;}
        public ulong workingSetBytes {get;set;}
        public ulong privateCommitBytes {get;set;}
    }
    public static Result Sample(uint pid, long wanted) {
        using (var h=OpenProcess(Query | Read | Sync, false, pid)) {
            if (h.IsInvalid) throw Error();
            long start=Start(h);
            if ((wanted>0 && wanted!=start) || WaitForSingleObject(h,0)!=0x102)
                throw new InvalidOperationException("Missing stable running instance.");
            var image=new StringBuilder(32768); uint length=(uint)image.Capacity;
            if (!QueryFullProcessImageName(h,0,image,ref length)) throw Error();
            var c=new Counters(); c.cb=(uint)Marshal.SizeOf(typeof(Counters));
            if (!K32GetProcessMemoryInfo(h,ref c,c.cb)) throw Error();
            if (WaitForSingleObject(h,0)!=0x102 || Start(h)!=start)
                throw new InvalidOperationException("Process changed during sampling.");
            return new Result { pid=pid, created=start.ToString(System.Globalization.CultureInfo.InvariantCulture),
                image=image.ToString(), workingSetBytes=c.workingSet.ToUInt64(),
                privateCommitBytes=c.privateUsage.ToUInt64() };
        }
    }
    public static string Retired(uint pid,long wanted) {
        if (wanted<=0) throw new ArgumentOutOfRangeException();
        using (var h=OpenProcess(Query | Sync,false,pid)) {
            int error=Marshal.GetLastWin32Error();
            if (h.IsInvalid) {
                if (error==87) return "pid-absent";
                throw new Win32Exception(error);
            }
            if (Start(h)!=wanted) return "different-instance";
            uint state=WaitForSingleObject(h,0);
            if (state==0) return "exited-instance";
            if (state==0x102) return "still-running";
            throw Error();
        }
    }
}
'@
$want = [long]::Parse($Created,[Globalization.CultureInfo]::InvariantCulture)
if ($Operation -eq 'sample') {
    [HubStockMemory]::Sample([uint32]$Target,$want) | ConvertTo-Json -Compress
} else {
    @{state=[HubStockMemory]::Retired([uint32]$Target,$want)} | ConvertTo-Json -Compress
}
