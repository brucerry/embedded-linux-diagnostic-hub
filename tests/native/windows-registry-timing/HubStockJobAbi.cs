// Dormant Win32 x64 ABI declarations and pure stock child closure state controls.
// No native invocation, process, disk, registry or network effect. Private
// declarations are not a callable launcher. Active wrapper remains HOLD.
using System;
using System.Runtime.InteropServices;
using System.Text;

public static partial class HubStockJobAbi {
    internal const uint CREATE_SUSPENDED=0x00000004;
    internal const uint CREATE_UNICODE_ENVIRONMENT=0x00000400;
    internal const uint EXTENDED_STARTUPINFO_PRESENT=0x00080000;
    internal const uint STARTF_USESTDHANDLES=0x00000100;
    internal const uint HANDLE_FLAG_INHERIT=1;
    internal const uint JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION=1;
    internal const uint JOB_OBJECT_BASIC_UI_RESTRICTIONS=4;
    internal const uint JOB_OBJECT_EXTENDED_LIMIT_INFORMATION=9;
    internal const uint PROC_THREAD_ATTRIBUTE_HANDLE_LIST=0x00020002;
    internal const uint WAIT_OBJECT_0=0;
    internal const uint WAIT_TIMEOUT=258;
    internal const uint WAIT_FAILED=0xffffffff;
    internal const int ERROR_INSUFFICIENT_BUFFER=122;
    internal const int ERROR_BROKEN_PIPE=109;
    // Exact current lane: x64 only; native ABI controls are pure Marshal layout
    // checks, not proof that a hosted process can be created or assigned.
    [StructLayout(LayoutKind.Sequential)]
    internal struct SECURITY_ATTRIBUTES {
        internal uint nLength;
        internal IntPtr lpSecurityDescriptor;
        internal int bInheritHandle; // Win32 BOOL (4 bytes)
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct STARTUPINFOW {
        internal uint cb;
        internal IntPtr lpReserved,lpDesktop,lpTitle;
        internal uint dwX,dwY,dwXSize,dwYSize,dwXCountChars,dwYCountChars,dwFillAttribute,dwFlags;
        internal ushort wShowWindow,cbReserved2;
        internal IntPtr lpReserved2,hStdInput,hStdOutput,hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct STARTUPINFOEXW {
        internal STARTUPINFOW StartupInfo;
        internal IntPtr lpAttributeList;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct PROCESS_INFORMATION {
        internal IntPtr hProcess,hThread;
        internal uint dwProcessId,dwThreadId;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct BASIC_ACCOUNTING {
        internal long TotalUserTime,TotalKernelTime,ThisPeriodTotalUserTime,ThisPeriodTotalKernelTime;
        internal uint TotalPageFaultCount,TotalProcesses,ActiveProcesses,TotalTerminatedProcesses;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct BASIC_LIMIT {
        internal long PerProcessUserTimeLimit,PerJobUserTimeLimit;
        internal uint LimitFlags;
        internal UIntPtr MinimumWorkingSetSize,MaximumWorkingSetSize;
        internal uint ActiveProcessLimit;
        internal UIntPtr Affinity;
        internal uint PriorityClass,SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct IO_COUNTERS {
        internal ulong ReadOperationCount,WriteOperationCount,OtherOperationCount;
        internal ulong ReadTransferCount,WriteTransferCount,OtherTransferCount;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct EXTENDED_LIMIT {
        internal BASIC_LIMIT BasicLimitInformation;
        internal IO_COUNTERS IoInfo;
        internal UIntPtr ProcessMemoryLimit,JobMemoryLimit,PeakProcessMemoryUsed,PeakJobMemoryUsed;
    }
    // Private P/Invoke declarations, deliberately no calls. No termination,
    // breakaway, ShellExecute, generic environment, command or process API.
    [DllImport("kernel32.dll",EntryPoint="CreateJobObjectW",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr CreateJobObjectW(IntPtr attributes,string name);
    [DllImport("kernel32.dll",EntryPoint="QueryInformationJobObject",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool QueryAccounting(IntPtr job,uint kind,out BASIC_ACCOUNTING data,uint length,out uint returned);
    [DllImport("kernel32.dll",EntryPoint="QueryInformationJobObject",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool QueryLimits(IntPtr job,uint kind,out EXTENDED_LIMIT data,uint length,out uint returned);
    [DllImport("kernel32.dll",EntryPoint="QueryInformationJobObject",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool QueryUi(IntPtr job,uint kind,out uint data,uint length,out uint returned);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool CreatePipe(out IntPtr read,out IntPtr write,ref SECURITY_ATTRIBUTES attributes,uint size);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool GetHandleInformation(IntPtr handle,out uint flags);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool InitializeProcThreadAttributeList(IntPtr attributes,uint count,uint flags,ref UIntPtr bytes);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool UpdateProcThreadAttribute(IntPtr attributes,uint flags,UIntPtr attribute,IntPtr value,UIntPtr bytes,IntPtr previous,IntPtr returned);
    [DllImport("kernel32.dll",ExactSpelling=true)]
    static extern void DeleteProcThreadAttributeList(IntPtr attributes);
    [DllImport("kernel32.dll",EntryPoint="CreateProcessW",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool CreateProcessW(string application,[In,Out] StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,
        [MarshalAs(UnmanagedType.Bool)] bool inherit,uint flags,IntPtr environment,string cwd,ref STARTUPINFOEXW startup,out PROCESS_INFORMATION process);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    static extern uint GetProcessId(IntPtr process);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    static extern uint GetThreadId(IntPtr thread);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    static extern uint GetProcessIdOfThread(IntPtr thread);
    [DllImport("kernel32.dll",EntryPoint="QueryFullProcessImageNameW",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool QueryFullProcessImageNameW(IntPtr process,uint flags,StringBuilder image,ref uint chars);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool IsProcessInJob(IntPtr process,IntPtr job,[MarshalAs(UnmanagedType.Bool)]out bool result);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool GetExitCodeProcess(IntPtr process,out uint code);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool CloseHandle(IntPtr handle);
    static void Need(bool ok){if(!ok)throw new InvalidOperationException("Stock job ABI refused.");}
    static void Size<T>(int bytes) where T:struct {Need(Marshal.SizeOf<T>()==bytes);}
    static void At<T>(string field,int offset) where T:struct {Need(Marshal.OffsetOf<T>(field).ToInt64()==offset);}
    // Pure static layout control only, intentionally never calls Win32.
    public static void CheckX64Layout(){
        Need(IntPtr.Size==8&&UIntPtr.Size==8);
        Size<SECURITY_ATTRIBUTES>(24);At<SECURITY_ATTRIBUTES>("lpSecurityDescriptor",8);At<SECURITY_ATTRIBUTES>("bInheritHandle",16);
        Size<STARTUPINFOW>(104);At<STARTUPINFOW>("lpReserved",8);At<STARTUPINFOW>("dwFlags",60);At<STARTUPINFOW>("wShowWindow",64);
        At<STARTUPINFOW>("lpReserved2",72);At<STARTUPINFOW>("hStdInput",80);At<STARTUPINFOW>("hStdOutput",88);At<STARTUPINFOW>("hStdError",96);
        Size<STARTUPINFOEXW>(112);At<STARTUPINFOEXW>("lpAttributeList",104);
        Size<PROCESS_INFORMATION>(24);At<PROCESS_INFORMATION>("hThread",8);At<PROCESS_INFORMATION>("dwProcessId",16);At<PROCESS_INFORMATION>("dwThreadId",20);
        Size<BASIC_ACCOUNTING>(48);At<BASIC_ACCOUNTING>("TotalProcesses",36);At<BASIC_ACCOUNTING>("ActiveProcesses",40);At<BASIC_ACCOUNTING>("TotalTerminatedProcesses",44);
        Size<BASIC_LIMIT>(64);At<BASIC_LIMIT>("LimitFlags",16);At<BASIC_LIMIT>("MinimumWorkingSetSize",24);At<BASIC_LIMIT>("ActiveProcessLimit",40);At<BASIC_LIMIT>("Affinity",48);
        Size<IO_COUNTERS>(48);
        Size<EXTENDED_LIMIT>(144);At<EXTENDED_LIMIT>("IoInfo",64);At<EXTENDED_LIMIT>("ProcessMemoryLimit",112);At<EXTENDED_LIMIT>("PeakJobMemoryUsed",136);
        Need((CREATE_SUSPENDED|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT)==0x00080404);
    }
    // The future native wrapper must own the provisional ledger from before
    // each acquisition. No API is reachable here, even by setting one flag.
    static readonly bool OwnerApproved=false;
    public static void RunDormant(){
        Need(OwnerApproved);
        throw new InvalidOperationException("Stock job native wrapper unimplemented.");
    }
}

// Pure state model: fixture values are not observed facts. Failed transitions
// park permanently; they cannot be retried or used as native custody evidence.
public sealed class HubStockJobClosureModel {
    int phase;
    uint processCount;
    readonly uint reviewedCount;
    bool refused;
    public bool Qualified {get{return !refused&&phase==7;}}
    public bool Refused {get{return refused;}}
    public HubStockJobClosureModel(uint knownFiniteBound){
        // Synthetic maximum only: actual stock bound must be reviewed separately.
        if(knownFiniteBound<1||knownFiniteBound>4096)throw new InvalidOperationException("Stock job model refused.");
        reviewedCount=knownFiniteBound;
    }
    void Need(bool ok){if(refused||!ok){refused=true;throw new InvalidOperationException("Stock job model refused.");}}
    public void FreshJob(uint total,uint active,uint killed,uint limitFlags,uint uiFlags){
        Need(phase==0&&total==0&&active==0&&killed==0&&limitFlags==0&&uiFlags==0);phase=1;
    }
    public void Handles(bool exactThreeInheritable,bool noOtherInherited,bool parentEndsPrivate,bool deterministicStdinEof){
        Need(phase==1&&exactThreeInheritable&&noOtherInherited&&parentEndsPrivate&&deterministicStdinEof);phase=2;
    }
    public void Suspended(bool explicitApplication,bool processThreadBound,bool imageExact,uint creationFlags){
        Need(phase==2&&explicitApplication&&processThreadBound&&imageExact&&creationFlags==0x00080404);phase=3;
    }
    public void Assigned(bool exactJobMembership,uint total,uint active,uint killed){
        Need(phase==3&&exactJobMembership&&total==1&&active==1&&killed==0);processCount=total;phase=4;
    }
    public void Resume(uint previousSuspendCount){
        Need(phase==4&&previousSuspendCount==1);phase=5;
    }
    public void ChildRetired(bool actualExitObserved,uint directExit,bool originalHandlesClosed,bool stdoutEof,bool stderrEof,bool readersDisposed,bool boundsHeld){
        Need(phase==5&&actualExitObserved&&directExit==0&&originalHandlesClosed&&stdoutEof&&stderrEof&&readersDisposed&&boundsHeld);phase=6;
    }
    public void TreeClosed(uint total,uint active,uint killed,bool sameJob,bool heldInputsRechecked,bool jobHandleClosed){
        Need(phase==6&&total>=processCount&&total<=reviewedCount&&active==0&&killed==0&&sameJob&&heldInputsRechecked&&jobHandleClosed);phase=7;
    }
}
