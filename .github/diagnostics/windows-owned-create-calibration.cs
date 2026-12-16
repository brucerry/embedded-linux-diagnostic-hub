using System;
using System.Diagnostics;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class HubOwnedCreateCalibration {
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
    public static bool Run() {
        Ensure(Environment.OSVersion.Platform==PlatformID.Win32NT && IntPtr.Size==8,"windows-x64-only");
        var parent=Environment.SystemDirectory+@"\WindowsPowerShell\v1.0\powershell.exe";
        var child=Environment.SystemDirectory+@"\cmd.exe";
        // Fixed inert program; neither target nor arguments are supplied by outside input.
        var fixture="$p=Start-Process -FilePath (Join-Path ([Environment]::SystemDirectory) 'cmd.exe') -ArgumentList '/d /c exit 0' -NoNewWindow -Wait -PassThru; exit $p.ExitCode";
        var enc=Convert.ToBase64String(Encoding.Unicode.GetBytes(fixture));
        var line=new StringBuilder("\""+parent+"\" -NoLogo -NoProfile -NonInteractive -EncodedCommand "+enc);
        IntPtr job=IntPtr.Zero, held=IntPtr.Zero;
        ProcessInfo info=new ProcessInfo();
        bool assigned=false, complete=false, parentCreate=false, parentExit=false, childExit=false;
        uint childPid=0;
        try {
            job=CreateJobObject(IntPtr.Zero,null); Ensure(job!=IntPtr.Zero,"create-disposable-job");
            Startup start=new Startup(); start.cb=(uint)Marshal.SizeOf(typeof(Startup));
            Ensure(CreateProcess(parent,line,IntPtr.Zero,IntPtr.Zero,false,0x08000005,IntPtr.Zero,Environment.SystemDirectory,ref start,out info),"start-disposable-fixture");
            assigned=AssignProcessToJobObject(job,info.process); Ensure(assigned,"assign-disposable-job");
            Ensure(ResumeThread(info.thread)!=0xffffffff,"resume-disposable-fixture");
            var timer=Stopwatch.StartNew();
            while(!parentExit || !childExit) {
                Ensure(timer.ElapsedMilliseconds<40000,"fixture-time-budget");
                Event e;
                if(!WaitForDebugEvent(out e,2000)) {
                    Ensure(Marshal.GetLastWin32Error()==121,"wait-owned-create-events");
                    continue;
                }
                uint next=0x00010002;
                try {
                    if(e.kind==3) {
                        Close(e.imageFile);
                        bool mine; Ensure(IsProcessInJob(e.process,job,out mine)&&mine&&GetProcessId(e.process)==e.pid,"owned-create-event");
                        if(e.pid==info.pid) {
                            Ensure(!parentCreate&&String.Equals(Image(e.process),parent,StringComparison.OrdinalIgnoreCase),"parent-create-image");
                            parentCreate=true;
                        } else {
                            Ensure(parentCreate,"owned-parent-event-not-seen");
                            Ensure(!parentExit,"owned-parent-exit-already-seen");
                            Ensure(childPid==0,"unexpected-second-fixture-child");
                            Ensure(WaitForSingleObject(info.process,0)==258,"owned-parent-handle-not-live");
                            var seen=Image(e.process);
                            if(!String.Equals(seen,child,StringComparison.OrdinalIgnoreCase)) {
                                var basename=System.IO.Path.GetFileName(seen);
                                bool console=String.Equals(basename,"conhost.exe",StringComparison.OrdinalIgnoreCase);
                                bool expectedName=String.Equals(basename,"cmd.exe",StringComparison.OrdinalIgnoreCase);
                                throw new InvalidOperationException(console?"fixture-saw-console-host":expectedName?"fixture-cmd-path-differed":"fixture-saw-other-image");
                            }
                            uint ps,cs; Ensure(ProcessIdToSessionId(info.pid,out ps)&&ProcessIdToSessionId(e.pid,out cs)&&ps==cs,"owned-same-session");
                            IntPtr own=GetCurrentProcess();
                            Ensure(DuplicateHandle(own,e.process,own,out held,0,false,2),"retained-child-handle");
                            long a,b,k,u;
                            Ensure(GetProcessTimes(held,out a,out b,out k,out u)&&a>0&&GetProcessId(held)==e.pid,"retained-child-identity");
                            childPid=e.pid;
                        }
                    } else if(e.kind==6) {
                        Close(e.imageFile); // LOAD_DLL_DEBUG_EVENT union starts with hFile.
                    } else if(e.kind==5) {
                        Ensure(e.exitOrException==0,"fixture-exit-code");
                        if(e.pid==info.pid) parentExit=true;
                        else { Ensure(e.pid==childPid&&held!=IntPtr.Zero,"fixture-child-exit");childExit=true; }
                    } else if(e.kind==1&&e.exitOrException!=0x80000003) next=0x80010001;
                } finally { Ensure(ContinueDebugEvent(e.pid,e.tid,next),"continue-disposable-event"); }
            }
            Ensure(parentCreate&&childPid!=0&&WaitForSingleObject(held,3000)==0&&WaitForSingleObject(info.process,3000)==0,"both-owned-processes-retired");
            complete=true;
        } finally {
            if(!complete&&assigned) TerminateJobObject(job,91);
            if(!complete&&!assigned&&info.process!=IntPtr.Zero) TerminateProcess(info.process,91);
            Close(held); Close(info.thread);Close(info.process);Close(job);
        }
        return complete;
    }
}
