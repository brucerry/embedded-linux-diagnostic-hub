using System;
using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.IO;
using System.Collections.Generic;
using Microsoft.Win32.SafeHandles;

public static class HubOwnedConfirmOpen {
    public static string ExtraChildReason(uint observedParent,uint worker,uint relocated,string seen,
        string systemDir,string wowDir,bool sameMappedWorker) {
        if(observedParent!=worker) return observedParent==relocated ?
            "probe-extra-relocated-child":"probe-extra-unexpected-parent";
        if(sameMappedWorker) return "probe-extra-worker-same-image";
        const string suffix=@"\WindowsPowerShell\v1.0\powershell.exe";
        if(!String.IsNullOrEmpty(systemDir) && Same(seen,systemDir.TrimEnd('\\')+suffix))
            return "probe-extra-worker-system-powershell";
        if(!String.IsNullOrEmpty(wowDir) && Same(seen,wowDir.TrimEnd('\\')+suffix))
            return "probe-extra-worker-wow-powershell";
        return "probe-extra-other-worker-child";
    }
    [DllImport("ntdll.dll", EntryPoint="NtQueryInformationProcess")]
    static extern int NtOwnedCommandLine(IntPtr process,int category,IntPtr buffer,int size,out int actual);
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr CommandLineToArgvW(string commandLine,out int argc);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr handle);
    static string ObservedOwnedRole(IntPtr process) {
        const int cap=16*1024;
        if(IntPtr.Size!=8 || process==IntPtr.Zero) return "unavailable";
        IntPtr buffer=Marshal.AllocHGlobal(cap), args=IntPtr.Zero;
        try {
            // This is used only for the already-validated owned debug event. Never read by PID.
            if(NtOwnedCommandLine(process,60,buffer,cap,out int actual)!=0 || actual<16 || actual>cap)
                return "unavailable";
            int length=(ushort)Marshal.ReadInt16(buffer,0), max=(ushort)Marshal.ReadInt16(buffer,2);
            long address=Marshal.ReadIntPtr(buffer,8).ToInt64(), start=buffer.ToInt64();
            if(length<=0 || length>8192 || (length&1)!=0 || max<length ||
                address<start+16 || address>start+actual-length) return "unavailable";
            string line=Marshal.PtrToStringUni(new IntPtr(address),length/2);
            if(String.IsNullOrWhiteSpace(line) || line.IndexOf('\0')>=0) return "unavailable";
            args=CommandLineToArgvW(line,out int argc);
            if(args==IntPtr.Zero || argc<2 || argc>128) return "unavailable";
            string[] argv=new string[argc];
            for(int i=0;i<argc;i++) argv[i]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(args,i*IntPtr.Size));
            return HubOwnedRole.Classify(argv);
        } finally {
            if(args!=IntPtr.Zero) LocalFree(args);
            Marshal.FreeHGlobal(buffer);
        }
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Startup { public uint cb; public IntPtr a,b,c; public uint x,y,xs,ys,xc,yc,fill,flags; public ushort show,size; public IntPtr res,input,output,error; }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process,thread; public uint pid,tid; }
    // x64 only, with union aligned at offset 16.
    [StructLayout(LayoutKind.Explicit, Size=176)]
    struct Event {
        [FieldOffset(0)] public uint kind; [FieldOffset(4)] public uint pid; [FieldOffset(8)] public uint tid;
        [FieldOffset(16)] public IntPtr imageFile; [FieldOffset(24)] public IntPtr process;
        [FieldOffset(16)] public uint exitOrException;
    }
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr sa,string name);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr proc);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool IsProcessInJob(IntPtr proc,IntPtr job,out bool result);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr proc,uint code);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] static extern uint GetProcessId(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool ProcessIdToSessionId(uint pid,out uint session);
    [DllImport("kernel32.dll", SetLastError=true)] static extern uint WaitForSingleObject(IntPtr h,uint ms);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetProcessTimes(IntPtr h,out long create,out long exit,out long kernel,out long user);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr proc,uint flags,StringBuilder image,ref uint size);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string dir,ref Startup config,out ProcessInfo result);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool WaitForDebugEvent(out Event value,uint ms);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool ContinueDebugEvent(uint pid,uint tid,uint status);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool DuplicateHandle(IntPtr own,IntPtr src,IntPtr target,out IntPtr copy,uint access,bool inherit,uint opt);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    static void Ensure(bool val,string stage) { if(!val) throw new InvalidOperationException(stage+" (Win32 "+Marshal.GetLastWin32Error()+")"); }
    static string Image(IntPtr proc) {
        var b=new StringBuilder(32768); uint n=(uint)b.Capacity;
        Ensure(QueryFullProcessImageName(proc,0,b,ref n),"read-owned-image");
        return b.ToString();
    }
    static void Close(IntPtr h) { if(h!=IntPtr.Zero && h!=new IntPtr(-1)) CloseHandle(h); }
    [StructLayout(LayoutKind.Sequential)]
    struct Basic { public IntPtr status,peb,affinity,priority,pid,parent; }
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process,int category,out Basic data,int size,out int actual);
    static uint ParentOf(IntPtr h,uint pid) {
        int size=Marshal.SizeOf<Basic>();
        Ensure(NtQueryInformationProcess(h,0,out Basic b,size,out int actual)==0&&actual==size&&
            b.pid.ToInt64()==pid&&b.parent.ToInt64()>0&&b.parent.ToInt64()<=UInt32.MaxValue,"owned-parent-link");
        return (uint)b.parent.ToInt64();
    }
    static long Creation(IntPtr h,uint pid) {
        Ensure(GetProcessId(h)==pid&&WaitForSingleObject(h,0)==258,"owned-live-process");
        Ensure(GetProcessTimes(h,out long made,out _,out _,out _)&&made>0,"owned-creation");
        return made;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Accounting { public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated; }
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out Accounting accounting,int length,out uint returned);
    static bool EmptyJob(IntPtr handle) {
        var len=Marshal.SizeOf<Accounting>();
        return QueryInformationJobObject(handle,1,out Accounting data,len,out uint bytes)&&bytes==len&&data.active==0;
    }
    static bool Same(string a,string b)=>String.Equals(a,b,StringComparison.OrdinalIgnoreCase);
    static bool AdmittedPath(string path) {
        if(String.IsNullOrEmpty(path)||path.Length>230||!Path.IsPathFullyQualified(path)||
            path.IndexOfAny(new[]{'"','\r','\n','\0'})!=-1||
            !String.Equals(path,Path.GetFullPath(path),StringComparison.Ordinal))return false;
        for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)
            if(!d.Exists||(d.Attributes&FileAttributes.ReparsePoint)!=0)return false;
        return true;
    }
    // Destructive action is deliberately not wired. Close only our disposable test job.
    public static bool Run(string root,string temp,string sid,long removerBytes,string removerHash,
                           long workerBytes,string workerHash) {
        Ensure(OperatingSystem.IsWindows()&&IntPtr.Size==8&&
            Environment.GetEnvironmentVariable("HUB_HOSTED_CONFIRM_MODE")=="owned-standard-no-click-v1"&&
            AdmittedPath(root)&&AdmittedPath(temp)&&
            Same(Environment.GetEnvironmentVariable("TEMP"),temp)&&Same(Environment.GetEnvironmentVariable("TMP"),temp),
            "owned-no-click-scope");
        string parent=Path.Combine(root,"Uninstall Diagnostic Hub.exe");
        var line=new StringBuilder("\""+parent+"\" /ROOT=\""+root+"\"");
        IntPtr job=IntPtr.Zero; ProcessInfo info=new ProcessInfo();
        SafeProcessHandle relocated=null; bool assigned=false,matched=false;
        uint child=0,worker=0; long childCreation=0; bool initial=false, probeExited=false, parentExited=false;
        uint session=(uint)Process.GetCurrentProcess().SessionId;
        try {
            Ensure(session>0,"interactive-session");
            job=CreateJobObject(IntPtr.Zero,null); Ensure(job!=IntPtr.Zero,"create-owned-job");
            var start=new Startup{cb=(uint)Marshal.SizeOf<Startup>()};
            Ensure(CreateProcess(parent,line,IntPtr.Zero,IntPtr.Zero,false,0x00000005,IntPtr.Zero,root,ref start,out info),"launch-installed-uninstaller");
            assigned=AssignProcessToJobObject(job,info.process); Ensure(assigned,"assign-owned-job");
            Ensure(ResumeThread(info.thread)!=0xffffffff,"resume-owned-launcher");
            var timer=Stopwatch.StartNew();
            int events=0;
            while(timer.ElapsedMilliseconds<45000) {
                Ensure(++events<=1600,"event-budget");
                if(!WaitForDebugEvent(out Event e,70)){
                    Ensure(Marshal.GetLastWin32Error()==121,"wait-owned-events");
                    if(relocated!=null&&probeExited&&parentExited) {
                        IntPtr raw=relocated.DangerousGetHandle();
                        IntPtr outer=HubReadOnlyUninstallWindow.Find(raw,childCreation,"Diagnostic Hub 0.6.0 Uninstall");
                        IntPtr inner=outer==IntPtr.Zero?IntPtr.Zero:HubReadOnlyUninstallWindow.FindInner(raw,childCreation,outer);
                        if(inner!=IntPtr.Zero) {
                            Ensure(HubBoundedConfirmQuery.Run(relocated,childCreation,inner,root)=="page-matched","owned-confirm-text");
                            matched=true; break;
                        }
                    }
                    continue;
                }
                uint disposition=0x00010002;
                try {
                    if(e.kind==3) {
                        try {
                            Ensure(IsProcessInJob(e.process,job,out bool mine)&&mine&&
                                ProcessIdToSessionId(e.pid,out uint ownSession)&&ownSession==session,"owned-event-job-session");
                            long created=Creation(e.process,e.pid);
                            string seen=Image(e.process);
                            Ensure(HubHostedTargetToken.RequireStandardEvent(e.process,e.pid,created,sid,seen),"owned-standard-event-token");
                            if(e.pid==info.pid) {
                                Ensure(!initial&&Same(seen,parent)&&HubDebugImageWitness.Matches(e.imageFile,removerBytes,removerHash),
                                    "mapped-installed-uninstaller");
                                initial=true;
                            } else if(child==0) {
                                Ensure(initial&&!parentExited&&ParentOf(e.process,e.pid)==info.pid&&
                                    HubConfirmRelocation.IsChildPath(seen,temp)&&
                                    HubDebugImageWitness.Matches(e.imageFile,removerBytes,removerHash),"mapped-owned-relocation");
                                IntPtr self=GetCurrentProcess();
                                Ensure(DuplicateHandle(self,e.process,self,out IntPtr copy,0,false,2),"retain-relocated-process");
                                relocated=new SafeProcessHandle(copy,true);
                                child=e.pid; childCreation=created;
                            } else {
                                if(worker!=0){
                                    uint extraParent=ParentOf(e.process,e.pid);
                                    bool sameWorkerImage=extraParent==worker &&
                                        HubDebugImageWitness.Matches(e.imageFile,workerBytes,workerHash);
                                    string reason=ExtraChildReason(extraParent,worker,child,seen,
                                        Environment.GetFolderPath(Environment.SpecialFolder.System),
                                        Environment.GetFolderPath(Environment.SpecialFolder.SystemX86),sameWorkerImage);
                                    if(sameWorkerImage) {
                                        string role=ObservedOwnedRole(e.process);
                                        reason="probe-extra-same-role-"+role;
                                        if(role.StartsWith("utility-",StringComparison.Ordinal))
                                            reason+="-token-"+HubHostedTargetToken.ObserveProtection(e.process,e.pid,created);
                                    }
                                    Ensure(false,reason);
                                }
                                Ensure(ParentOf(e.process,e.pid)==child,"probe-worker-parent");
                                Ensure(HubDebugImageWitness.Matches(e.imageFile,workerBytes,workerHash),"probe-worker-image");
                                Ensure(HubConfirmProbe.ProbeRequest(seen,temp,root),"probe-worker-ini-fields");
                                worker=e.pid;
                            }
                        } finally { Close(e.imageFile); }
                    } else if(e.kind==6) Close(e.imageFile);
                    else if(e.kind==5) {
                        Ensure(e.exitOrException==0,"owned-process-exit");
                        if(e.pid==info.pid)parentExited=true;
                        else if(e.pid==worker&&worker!=0)probeExited=true;
                        else throw new InvalidOperationException("Confirm process ended before observation.");
                    } else if(e.kind==1&&e.exitOrException!=0x80000003) disposition=0x80010001;
                } catch {
                    // Refused process never receives a normal continuation into application code.
                    TerminateJobObject(job,91);
                    throw;
                } finally { Ensure(ContinueDebugEvent(e.pid,e.tid,disposition),"continue-owned-event"); }
            }
        } finally {
            if(assigned) {
                TerminateJobObject(job,0);
                // Continue delivered debug events during bounded teardown so owned processes can retire.
                var cleanup=Stopwatch.StartNew();
                while(cleanup.ElapsedMilliseconds<4000 &&
                    (WaitForSingleObject(info.process,0)!=0||
                     (relocated!=null&&WaitForSingleObject(relocated.DangerousGetHandle(),0)!=0)||!EmptyJob(job))) {
                    if(WaitForDebugEvent(out Event e,40)){
                        if(e.kind==3||e.kind==6)Close(e.imageFile);
                        ContinueDebugEvent(e.pid,e.tid,0x00010002);
                    }
                }
                matched=matched&&EmptyJob(job)&&WaitForSingleObject(info.process,0)==0&&relocated!=null&&
                    WaitForSingleObject(relocated.DangerousGetHandle(),0)==0;
            } else if(info.process!=IntPtr.Zero) TerminateProcess(info.process,91);
            if(relocated!=null)relocated.Dispose();
            Close(info.thread);Close(info.process);Close(job);
        }
        return matched;
    }
}

public static class HubOwnedRole {
  public static string Classify(string[] argv) {
    if (argv == null || argv.Length < 2 || argv.Length > 128) return "unavailable";
    int total=0; string role=null, svc=null, sandbox=null; bool off=false;
    for(int i=0;i<argv.Length;i++) {
      string a=argv[i];
      if(a==null || a.Length>2048 || (total+=a.Length)>8192 || a.IndexOf('\0')>=0) return "unavailable";
      if(i==0) continue;
      if(a=="--" || a=="--diagnostic-hub-setup-worker" || a.StartsWith("--request=",StringComparison.Ordinal) ||
          a.StartsWith("--response=",StringComparison.Ordinal)) return "not-isolated-role";
      const string sub="--utility-sub-type", policy="--service-sandbox-type";
      if(a==sub || a.StartsWith(sub+"=",StringComparison.Ordinal)) {
        if(svc!=null || a==sub) return "ambiguous";
        svc=a.Substring(sub.Length+1);
      }
      if(a==policy || a.StartsWith(policy+"=",StringComparison.Ordinal)) {
        if(sandbox!=null || a==policy) return "ambiguous";
        sandbox=a.Substring(policy.Length+1);
      }
      if(a=="--no-sandbox" || a.StartsWith("--no-sandbox=",StringComparison.Ordinal)) off=true;
      if(a=="--type" || a.StartsWith("--type=",StringComparison.Ordinal)) {
        if(role!=null || !a.StartsWith("--type=",StringComparison.Ordinal)) return "ambiguous";
        role=a.Substring(7);
      }
    }
    switch(role) {
      case "crashpad-handler": return "crashpad";
      case "gpu-process": return "gpu";
      case "utility":
        if(off || sandbox=="none") {
          string kind=svc=="network.mojom.NetworkService"?"network":svc=="storage.mojom.StorageService"?"storage":
            svc=="tracing.mojom.TracingService"?"tracing":svc==null?"missing":"other";
          return "utility-"+kind+"-"+(off ? (sandbox=="none" ? "both-disabled" : "global-disabled") : "service-none");
        }
        if(svc==null) return "utility";
        if(svc=="network.mojom.NetworkService") return sandbox=="network" ? "utility-network-sandbox" : "utility-network-other-policy";
        if(svc=="storage.mojom.StorageService") return sandbox=="utility" ? "utility-storage-sandbox" : "utility-storage-other-policy";
        if(svc=="tracing.mojom.TracingService") return "utility-tracing";
        return "utility-other-service";
      case "renderer": return "renderer";
      default: return "other";
    }
  }
}
