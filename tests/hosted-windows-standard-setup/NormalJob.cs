using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

// Independent normal-launch lane. No debugger, probe mode, elevation, or silent argument.
public sealed class HubNormalUninstallJob : IDisposable {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Startup {
        public uint cb; public IntPtr reserved,desktop,title;
        public uint x,y,xs,ys,xc,yc,fill,flags;
        public ushort show,size; public IntPtr more,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process,thread; public uint pid,tid; }
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr a,string name);
    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits {
        public long perProcessTime,perJobTime; public uint flags;
        public UIntPtr minWorkingSet,maxWorkingSet; public uint activeProcessLimit;
        public UIntPtr affinity; public uint priority,scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits {
        public BasicLimits basic;
        public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes;
        public UIntPtr processMemoryLimit,jobMemoryLimit,peakProcessUsed,peakJobUsed;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job,int infoClass,ref ExtendedLimits info,int n);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job,int infoClass,out ExtendedLimits info,int n,out uint length);
    private const uint KillOnClose=0x00002000;
    // Exact Windows x64 layout. Refuse to launch if the kernel cannot arm/read back cleanup.
    private static void ArmCleanup(IntPtr job) {
        int n=Marshal.SizeOf<ExtendedLimits>();
        if(n!=144 || Marshal.OffsetOf<BasicLimits>("flags").ToInt32()!=16)
            throw new InvalidOperationException("Refused unknown normal job limits layout.");
        var wanted=new ExtendedLimits{basic=new BasicLimits{flags=KillOnClose}};
        Check(SetInformationJobObject(job,9,ref wanted,n),"arm-owned-normal-job-cleanup");
        Check(QueryInformationJobObject(job,9,out ExtendedLimits actual,n,out uint read)&&read==n&&
              actual.basic.flags==KillOnClose,"verify-owned-normal-job-cleanup");
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool member);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool TerminateJobObject(IntPtr job,uint code);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool TerminateProcess(IntPtr process,uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr h);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr h,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr h,out uint code);
    public string ObserveEmptyExit() {
        if(!OperatingSystem.IsWindows()||!started||job==IntPtr.Zero||launch.process==IntPtr.Zero) return "unavailable";
        int n=Marshal.SizeOf<Accounting>();
        if(!QueryInformationJobObject(job,1,out Accounting info,n,out uint read)||read!=n||info.active!=0||info.total==0)
            return "unavailable";
        if(WaitForSingleObject(launch.process,0)!=0||!GetExitCodeProcess(launch.process,out uint exit))
            return "unavailable";
        return "launcher=0x"+exit.ToString("X8")+"; members="+Math.Min(info.total,65u);
    }
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
    static extern bool CreateProcess(string application,StringBuilder command,IntPtr pa,IntPtr ta,
        bool inherit,uint flags,IntPtr env,string dir,ref Startup cfg,out ProcessInfo result);
    [StructLayout(LayoutKind.Sequential)]
    struct Accounting { public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated; }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting info,int n,out uint length);
    private IntPtr job;
    private ProcessInfo launch;
    private bool assigned;
    private bool started;
    private HubNormalUninstallJob() {}
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job,int kind,IntPtr buffer,int length,out uint returned);
    public uint[] SnapshotMembers() {
        if(!started||job==IntPtr.Zero||!OperatingSystem.IsWindows()) throw new InvalidOperationException("Normal owned job unavailable.");
        const int limit=64;
        const int header=8;
        int length=header+limit*IntPtr.Size;
        IntPtr buffer=Marshal.AllocHGlobal(length);
        try {
            Check(QueryInformationJobObject(job,3,buffer,length,out uint bytes),"query-owned-job-members");
            int assignedCount=Marshal.ReadInt32(buffer,0),observed=Marshal.ReadInt32(buffer,4);
            if(assignedCount!=observed||observed<0||observed>limit||bytes<header+observed*IntPtr.Size||bytes>length)
                throw new InvalidOperationException("Refused incomplete owned-job membership.");
            var pids=new uint[observed];
            var seen=new System.Collections.Generic.HashSet<uint>();
            for(int i=0;i<observed;i++) {
                long value=Marshal.ReadIntPtr(buffer,header+i*IntPtr.Size).ToInt64();
                if(value<=0||value>UInt32.MaxValue||!seen.Add((uint)value))
                    throw new InvalidOperationException("Refused invalid owned-job member.");
                pids[i]=(uint)value;
            }
            return pids;
        } finally {Marshal.FreeHGlobal(buffer);}
    }
    public uint LauncherId => started?launch.pid:0;
    public bool Owns(IntPtr process) => started&&job!=IntPtr.Zero&&process!=IntPtr.Zero&&IsProcessInJob(process,job,out bool member)&&member;
    public bool Empty {
        get {
            var n=Marshal.SizeOf<Accounting>();
            return started&&job!=IntPtr.Zero&&QueryInformationJobObject(job,1,out Accounting data,n,out uint used)&&used==n&&data.active==0;
        }
    }
    private static bool DirectoryChain(string path) {
        if(string.IsNullOrEmpty(path)||path.Length>220||!Path.IsPathFullyQualified(path)||
            path.IndexOfAny(new[]{'"','\r','\n','\0'})>=0||!String.Equals(path,Path.GetFullPath(path),StringComparison.Ordinal))return false;
        for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)
            if(!d.Exists||(d.Attributes&FileAttributes.ReparsePoint)!=0)return false;
        return true;
    }
    private static bool Hosted(string root,string privateTemp,Func<bool> verifyHostedBeforeResume) {
        return OperatingSystem.IsWindows()&&IntPtr.Size==8&&Environment.UserInteractive&&
            Process.GetCurrentProcess().SessionId>0&&String.IsNullOrEmpty(Environment.GetEnvironmentVariable("HUB_HOSTED_CONFIRM_MODE"))&&
            DirectoryChain(root)&&DirectoryChain(privateTemp)&&
            String.Equals(privateTemp,Environment.GetEnvironmentVariable("TEMP"),StringComparison.OrdinalIgnoreCase)&&
            String.Equals(privateTemp,Environment.GetEnvironmentVariable("TMP"),StringComparison.OrdinalIgnoreCase)&&
            verifyHostedBeforeResume!=null&&verifyHostedBeforeResume();
    }
    public static HubNormalUninstallJob Start(string root,string privateTemp,Func<bool> verifyHostedBeforeResume) {
        if(!Hosted(root,privateTemp,verifyHostedBeforeResume))throw new InvalidOperationException("Refused normal hosted uninstall scope.");
        var run=new HubNormalUninstallJob();
        try {
            string exe=Path.Combine(root,"Uninstall Diagnostic Hub.exe");
            var b=new StringBuilder("\""+exe+"\" /ROOT=\""+root+"\"");
            run.job=CreateJobObject(IntPtr.Zero,null);
            Check(run.job!=IntPtr.Zero,"create-owned-normal-job");
            ArmCleanup(run.job);
            var config=new Startup{cb=(uint)Marshal.SizeOf<Startup>()};
            // CREATE_SUSPENDED only: bind ownership before any fixture executable instruction runs.
            Check(CreateProcess(exe,b,IntPtr.Zero,IntPtr.Zero,false,0x4,IntPtr.Zero,root,ref config,out run.launch),"create-owned-normal-process");
            run.assigned=AssignProcessToJobObject(run.job,run.launch.process);
            Check(run.assigned&&IsProcessInJob(run.launch.process,run.job,out bool member)&&member,"bind-owned-normal-process");
            if(!verifyHostedBeforeResume())throw new InvalidOperationException("Refused changed normal hosted identity.");
            Check(ResumeThread(run.launch.thread)==1,"resume-owned-normal-process");
            run.started=true;
            return run;
        } catch {run.Dispose();throw;}
    }
    private static void Check(bool yes,string label) {
        if(!yes) throw new Win32Exception(Marshal.GetLastWin32Error(),label);
    }
    public void Dispose() {
        try {
            if(job!=IntPtr.Zero&&assigned&&!Empty)TerminateJobObject(job,1);
            else if(!assigned&&launch.process!=IntPtr.Zero)TerminateProcess(launch.process,1);
            if(launch.process!=IntPtr.Zero)WaitForSingleObject(launch.process,5000);
        } finally {
            foreach(var h in new[]{launch.thread,launch.process,job})if(h!=IntPtr.Zero)CloseHandle(h);
            launch=new ProcessInfo(); job=IntPtr.Zero; started=false; assigned=false;
        }
    }
}
