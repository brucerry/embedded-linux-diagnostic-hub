// Dormant no-inherit maximum-one process native launcher shape for a fixed read-only runtime observation.
// No public general process API, no force/kill or alternate token. Physical controller outputs and receipt owner remain HOLD.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal sealed class HubDotnetRuntimeLaunchNative {
 static readonly bool RuntimeLaunchNativeApproved=false;
 const uint CREATE_SUSPENDED=0x4,CREATE_UNICODE_ENVIRONMENT=0x400,CREATE_NO_WINDOW=0x08000000;
 const uint JOB_OBJECT_LIMIT_ACTIVE_PROCESS=0x8,HANDLE_FLAG_INHERIT=1,WAIT_OBJECT_0=0,WAIT_TIMEOUT=258,STILL_ACTIVE=259;
 const int JobObjectBasicAccountingInformation=1,JobObjectBasicLimitInformation=2;
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct Startup {
  public uint cb;public IntPtr reserved,desktop,title;public uint x,y,xsize,ysize,xchars,ychars,fill,flags;
  public ushort show,reserved2;public IntPtr reserved2ptr,stdin,stdout,stderr;
 }
 [StructLayout(LayoutKind.Sequential)]
 struct ProcessInfo {public IntPtr process,thread;public uint processId,threadId;}
 [StructLayout(LayoutKind.Sequential)]
 struct BasicLimit {
  public long perProcess,perJob;public uint flags;public UIntPtr minWorkingSet,maxWorkingSet;public uint activeLimit;
  public UIntPtr affinity;public uint priority,scheduling;
 }
 [StructLayout(LayoutKind.Sequential)]
 struct BasicAccounting {
  public long totalUser,totalKernel,periodUser,periodKernel;public uint faults,total,active,terminated;
 }
 sealed class OwnerHandle:SafeHandleZeroOrMinusOneIsInvalid {
  internal OwnerHandle(IntPtr p):base(true){SetHandle(p);}
  bool closeSucceeded;
  protected override bool ReleaseHandle(){closeSucceeded=CloseHandle(handle);return closeSucceeded;}
  internal void CloseExact(){Dispose();Need(IsClosed&&closeSucceeded);}
 }
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern IntPtr CreateJobObjectW(IntPtr attrs,string name);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetInformationJobObject(OwnerHandle job,int kind,ref BasicLimit info,uint bytes);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,EntryPoint="QueryInformationJobObject")]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool QueryLimit(OwnerHandle job,int kind,out BasicLimit info,uint bytes,out uint returned);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,EntryPoint="QueryInformationJobObject")]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool QueryAccounting(OwnerHandle job,int kind,out BasicAccounting info,uint bytes,out uint returned);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool AssignProcessToJobObject(OwnerHandle job,OwnerHandle process);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool IsProcessInJob(OwnerHandle process,OwnerHandle job,[MarshalAs(UnmanagedType.Bool)]out bool result);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetHandleInformation(OwnerHandle h,out uint flags);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 static extern uint GetProcessId(OwnerHandle process);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 static extern uint GetThreadId(OwnerHandle thread);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 static extern uint GetProcessIdOfThread(OwnerHandle thread);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool IsWow64Process2(OwnerHandle process,out ushort machine,out ushort nativeMachine);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool QueryFullProcessImageNameW(OwnerHandle process,uint flags,StringBuilder name,ref uint chars);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CreateProcessW(string application,StringBuilder command,IntPtr processAttr,IntPtr threadAttr,
  [MarshalAs(UnmanagedType.Bool)]bool inherit,uint flags,IntPtr environment,string directory,ref Startup startup,out ProcessInfo info);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] static extern uint ResumeThread(OwnerHandle thread);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] static extern uint WaitForSingleObject(OwnerHandle handle,uint millis);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetExitCodeProcess(OwnerHandle process,out uint code);
 // This sealed admission is intentionally not constructible by external callers.
 // It remains unimplemented pending exact held controller DLL/config/deps/private directory/nonce/receipt owner.
 sealed class Admission {
  internal HubDotnetFullRuntimeSignatureCustody Runtime=null;
  internal SecurityIdentifier Owner=null;
  internal string Image=null,Command=null,Directory=null,EnvironmentBlock=null;
  internal long Until=0;
 }
 static Admission AdmitExactHeldInputs(){
  throw new InvalidOperationException("Runtime launch exact physical controller output and receipt custody unimplemented.");
 }
 static void ConfirmExactReceipt(Admission a){
  throw new InvalidOperationException("Runtime launch exact private receipt owner unimplemented.");
 }
 OwnerHandle job,process,thread;
 Admission admitted;
 IntPtr rawJob,rawProcess,rawThread; // retained independently if wrapper allocation refuses
 bool creationAttempted,created,resumed,naturalExit,retired,receiptVerified;
 static HubDotnetRuntimeLaunchNative parked;
 static void Need(bool b){if(!b)throw new InvalidOperationException("Runtime launch native refused.");}
 static void Context(){
  Need(RuntimeLaunchNativeApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8&&
   Marshal.SizeOf<Startup>()==104&&Marshal.SizeOf<ProcessInfo>()==24&&Marshal.SizeOf<BasicLimit>()==64&&Marshal.SizeOf<BasicAccounting>()==48);
 }
 void Live(){Need(admitted!=null&&admitted.Until>Stopwatch.GetTimestamp());}
 uint WaitSlice(){Live();long ticks=admitted.Until-Stopwatch.GetTimestamp();Need(ticks>0);Need(Stopwatch.Frequency>=1000&&ticks<=Stopwatch.Frequency*240L);long wholeMillis=(ticks*1000L)/Stopwatch.Frequency;Need(wholeMillis>0);return (uint)Math.Min(25L,wholeMillis);}
 static void Handle(OwnerHandle h){uint f;Need(h!=null&&!h.IsInvalid&&!h.IsClosed&&GetHandleInformation(h,out f)&&(f&HANDLE_FLAG_INHERIT)==0);}
 void Limit(){
  uint got;BasicLimit b;Need(QueryLimit(job,JobObjectBasicLimitInformation,out b,64,out got)&&got==64&&b.flags==JOB_OBJECT_LIMIT_ACTIVE_PROCESS&&b.activeLimit==1&&
   b.perProcess==0&&b.perJob==0&&b.minWorkingSet==UIntPtr.Zero&&b.maxWorkingSet==UIntPtr.Zero&&b.affinity==UIntPtr.Zero&&b.priority==0&&b.scheduling==0);
 }
 BasicAccounting Accounting(){
  uint got;BasicAccounting b;Need(QueryAccounting(job,JobObjectBasicAccountingInformation,out b,48,out got)&&got==48&&b.total<=1&&b.active<=1&&b.terminated==0);
  return b;
 }
 void Membership(){bool yes;Need(IsProcessInJob(process,job,out yes)&&yes);}
 void ChildIdentity(ProcessInfo p){
  Handle(process);Handle(thread);Need(p.processId>0&&p.threadId>0&&GetProcessId(process)==p.processId&&GetThreadId(thread)==p.threadId&&GetProcessIdOfThread(thread)==p.processId);
  ushort m,n;Need(IsWow64Process2(process,out m,out n)&&m==0&&n==0x8664);
  var path=new StringBuilder(512);uint chars=(uint)path.Capacity;
  Need(QueryFullProcessImageNameW(process,0,path,ref chars)&&chars>0&&chars<path.Capacity&&path.Length==chars);
  admitted.Runtime.CheckRuntimeLaunchNamedImage(path.ToString());
  HubDotnetRuntimeLaunchToken.CheckSuspendedChild(process,admitted.Owner);
  Need(WaitForSingleObject(process,0)==WAIT_TIMEOUT&&WaitForSingleObject(thread,0)==WAIT_TIMEOUT);
 }
 void SpawnAndRetire(){
  Context();Live();Need(!creationAttempted&&!created&&!resumed&&!retired&&admitted.Runtime!=null&&admitted.Runtime.Observed&&admitted.Owner!=null);
  Need(admitted.Image!=null&&admitted.Command!=null&&admitted.Command.Length>0&&admitted.Command.Length<=2048&&admitted.EnvironmentBlock!=null&&admitted.EnvironmentBlock.Length>=2&&admitted.EnvironmentBlock.Length<=4096&&admitted.EnvironmentBlock.EndsWith("\0\0",StringComparison.Ordinal)&&admitted.Directory!=null);
  admitted.Runtime.CheckRuntimeLaunchNamedImage(admitted.Image);
  rawJob=CreateJobObjectW(IntPtr.Zero,null);Need(rawJob!=IntPtr.Zero);
  job=new OwnerHandle(rawJob);rawJob=IntPtr.Zero;Handle(job);
  var limit=new BasicLimit{flags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS,activeLimit=1};
  Need(SetInformationJobObject(job,JobObjectBasicLimitInformation,ref limit,64));Limit();
  BasicAccounting b=Accounting();Need(b.total==0&&b.active==0);
  var start=new Startup{cb=104};ProcessInfo p=default(ProcessInfo);
  var mutable=new StringBuilder(admitted.Command,admitted.Command.Length+1);
  // UTF-16 block includes its final double NUL, no ambient environment or inherited standard handles.
  IntPtr env=Marshal.StringToHGlobalUni(admitted.EnvironmentBlock);
  try{
   Live();HubDotnetRuntimeLaunchToken.CheckParent(admitted.Owner);
   creationAttempted=true;
   bool ok=CreateProcessW(admitted.Image,mutable,IntPtr.Zero,IntPtr.Zero,false,
    CREATE_SUSPENDED|CREATE_UNICODE_ENVIRONMENT|CREATE_NO_WINDOW,env,admitted.Directory,ref start,out p);
   rawProcess=p.process;rawThread=p.thread;
   if(rawProcess!=IntPtr.Zero){process=new OwnerHandle(rawProcess);rawProcess=IntPtr.Zero;}
   if(rawThread!=IntPtr.Zero){thread=new OwnerHandle(rawThread);rawThread=IntPtr.Zero;}
   created=ok;Need(ok&&process!=null&&thread!=null);
  }finally{Marshal.FreeHGlobal(env);}
  // Empty job was verified immediately before create; assignment may still refuse, never force or retry.
  Live();Need(AssignProcessToJobObject(job,process));Membership();Limit();b=Accounting();Need(b.total==1&&b.active==1);
  ChildIdentity(p);Live();Membership();Limit();b=Accounting();Need(b.total==1&&b.active==1);
  // Exactly one resume from previous suspension count one; unexpected count is nonqualifying.
  Need(!resumed);resumed=true;Need(ResumeThread(thread)==1);
  while(true){
   Live();uint w=WaitForSingleObject(process,WaitSlice());Live();if(w==WAIT_OBJECT_0)break;Need(w==WAIT_TIMEOUT);b=Accounting();Need(b.total==1&&b.active<=1);
  }
  uint code;Need(GetExitCodeProcess(process,out code)&&code!=STILL_ACTIVE&&code==0&&WaitForSingleObject(thread,0)==WAIT_OBJECT_0);
  naturalExit=true;
  // Job handles are not generally signaled on natural empty-job retirement. Require accounting instead.
  while(true){Live();Limit();b=Accounting();Need(b.total==1);if(b.active==0)break;System.Threading.Thread.Sleep((int)WaitSlice());Live();}
  Need(WaitForSingleObject(process,0)==WAIT_OBJECT_0&&WaitForSingleObject(thread,0)==WAIT_OBJECT_0);
  retired=true;ConfirmExactReceipt(admitted);receiptVerified=true;
 }
 void CloseVerified(){
  Need(created&&resumed&&naturalExit&&retired&&receiptVerified&&process!=null&&thread!=null&&job!=null);
  Handle(process);Handle(thread);Handle(job);Limit();BasicAccounting b=Accounting();Need(b.total==1&&b.active==0);
  Need(rawJob==IntPtr.Zero&&rawProcess==IntPtr.Zero&&rawThread==IntPtr.Zero);thread.CloseExact();process.CloseExact();job.CloseExact();
 }
 // Future exact owner must remain retained through refusal/park. No native API invocation is reachable now.
 internal static void RunDormant(){
  Context();
  var x=new HubDotnetRuntimeLaunchNative();
  Need(System.Threading.Interlocked.CompareExchange(ref parked,x,null)==null);
  x.admitted=AdmitExactHeldInputs(); // unconditional HOLD precedes creation
  x.SpawnAndRetire();x.CloseVerified();
  Need(System.Threading.Interlocked.CompareExchange(ref parked,null,x)==x);
  // Any exception after retention preserves the owner in the static slot; no force, retry or disposal of live handles.
 }
}
