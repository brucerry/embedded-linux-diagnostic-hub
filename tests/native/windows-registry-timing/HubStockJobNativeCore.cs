// Concrete dormant implementation shape, source only. No public entry point.
// Existing RunDormant still has OwnerApproved=false and unconditional refusal.
// Native core also has separate absent bounds and unavailable exact held-input
// admission. A new reviewed inert lane must supply these before any effect.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

public static partial class HubStockJobAbi {
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    static extern bool ReadFile(IntPtr file,[Out]byte[] buffer,uint requested,out uint read,IntPtr overlapped);

    // Neither actual stock process count nor aggregate byte caps are established.
    // No default and no public/caller-supplied generic execution API.
    sealed class ReviewedNativeLimits {
        internal readonly uint MaximumProcesses;
        internal readonly long Stdout,Stderr,Aggregate;
        internal ReviewedNativeLimits(uint processes,long stdout,long stderr,long aggregate){
            MaximumProcesses=processes;Stdout=stdout;Stderr=stderr;Aggregate=aggregate;
        }
    }
    static ReviewedNativeLimits SelectReviewedLimits(){
        throw new InvalidOperationException("Stock job actual limits unreviewed.");
    }
    static void RecheckExactHeldInputs(){
        throw new InvalidOperationException("Stock job exact outer custody unimplemented.");
    }
    static readonly bool NativeCoreOwnerApproved=false;
    static NativeSession nativeActive; // strong provisional owner; never generic cleanup
    static readonly object nativeAdmissionLock=new object();

    // Every native acquisition has a session-owned slot before its invocation.
    // An unknown return, failed close or interrupted acquisition is permanent
    // refusal and retains the entire owner, including any returned raw handles.
    sealed class HandleSlot {
        internal IntPtr Value;
        internal bool Started,Known,CloseStarted,Closed;
        internal void Begin(){Need(!Started&&!Known&&!CloseStarted&&!Closed);Started=true;}
        internal void Acquired(bool ok){
            Need(Started&&!Known&&!Closed&&ok&&Valid(Value));Known=true;
        }
        internal IntPtr Open(){
            Need(Started&&Known&&!CloseStarted&&!Closed&&Valid(Value));return Value;
        }
        internal void CloseKnown(){
            IntPtr h=Open();CloseStarted=true;
            Need(CloseHandle(h));Closed=true;
        }
    }
    sealed class MemorySlot {
        internal IntPtr Value;
        internal bool Started,Known,FreeStarted,Freed;
        internal void Allocate(int count){
            Need(!Started&&count>0&&count<=65536);Started=true;
            Value=Marshal.AllocHGlobal(count);
            Need(Value!=IntPtr.Zero);Known=true;
        }
        internal IntPtr Open(){Need(Started&&Known&&!FreeStarted&&!Freed&&Value!=IntPtr.Zero);return Value;}
        internal void FreeKnown(){IntPtr p=Open();FreeStarted=true;Marshal.FreeHGlobal(p);Freed=true;}
    }
    sealed class ReadOwner {
        internal readonly HandleSlot Pipe;
        internal readonly long Cap;
        internal readonly bool KeepMetadata;
        internal readonly byte[] Buffer=new byte[65536];
        internal readonly byte[] Metadata;
        internal long Bytes;
        internal byte[] Digest;
        internal int Entered;
        internal bool TaskStarted,TaskDisposed;
        internal Task Worker;
        internal bool Eof;
        internal ReadOwner(HandleSlot pipe,long cap,bool keep){
            Pipe=pipe;Cap=cap;KeepMetadata=keep;
            if(keep){Need(cap>0&&cap<=4096);Metadata=new byte[(int)cap];}
        }
    }
    sealed class NativeSession {
        internal readonly HubStockJobCommand.Plan Plan;
        internal readonly ReviewedNativeLimits Limits;
        internal readonly long Until;
        internal readonly HandleSlot Job=new HandleSlot(),InRead=new HandleSlot(),InWrite=new HandleSlot(),
            OutRead=new HandleSlot(),OutWrite=new HandleSlot(),ErrRead=new HandleSlot(),ErrWrite=new HandleSlot(),
            Process=new HandleSlot(),Thread=new HandleSlot();
        internal readonly MemorySlot AttributeList=new MemorySlot(),HandleList=new MemorySlot(),Environment=new MemorySlot();
        internal PROCESS_INFORMATION Pi; // native out structure itself retained even on unknown return
        internal bool AttributeInitStarted,AttributeInitialized,AttributeUpdateStarted,AttributeUpdated,
            AttributeDeleteStarted,AttributeDeleted,SpawnStarted,SpawnKnown,AssignStarted,Assigned,ResumeStarted,Resumed,
            DirectExit,Retired;
        internal volatile bool Refused,Complete;
        internal long AggregateBytes;
        internal uint ObservedTotal;
        internal ReadOwner Out,Err;
        internal NativeSession(HubStockJobCommand.Plan plan,ReviewedNativeLimits limits,long until){
            Plan=plan;Limits=limits;Until=until;
        }
    }
    static bool Valid(IntPtr h){return h!=IntPtr.Zero&&h!=new IntPtr(-1);}
    static void NativeLive(NativeSession s){
        Need(s!=null&&!s.Refused&&!s.Complete&&Stopwatch.GetTimestamp()<s.Until);
    }
    static void VerifyInherited(HandleSlot slot,bool inherited){
        uint flags;Need(GetHandleInformation(slot.Open(),out flags)&&flags==(inherited?HANDLE_FLAG_INHERIT:0u));
    }
    static void NewPipe(HandleSlot read,HandleSlot write){
        read.Begin();write.Begin();
        var security=new SECURITY_ATTRIBUTES{nLength=(uint)Marshal.SizeOf<SECURITY_ATTRIBUTES>(),lpSecurityDescriptor=IntPtr.Zero,bInheritHandle=1};
        bool ok=CreatePipe(out read.Value,out write.Value,ref security,0);
        read.Acquired(ok);write.Acquired(ok);
        Need(read.Value!=write.Value);VerifyInherited(read,true);VerifyInherited(write,true);
    }
    static void SetPrivate(HandleSlot slot){
        Need(SetHandleInformation(slot.Open(),HANDLE_FLAG_INHERIT,0));VerifyInherited(slot,false);
    }
    static BASIC_ACCOUNTING Accounting(NativeSession s){
        BASIC_ACCOUNTING row;uint returned;
        uint bytes=(uint)Marshal.SizeOf<BASIC_ACCOUNTING>();
        Need(QueryAccounting(s.Job.Open(),JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION,out row,bytes,out returned)&&returned==bytes);
        Need(row.TotalProcesses>=s.ObservedTotal&&row.TotalProcesses<=s.Limits.MaximumProcesses&&
            row.ActiveProcesses<=row.TotalProcesses&&row.TotalTerminatedProcesses==0);
        s.ObservedTotal=row.TotalProcesses;return row;
    }
    static void NoJobLimits(NativeSession s){
        EXTENDED_LIMIT limit;uint returned,ui;
        uint bytes=(uint)Marshal.SizeOf<EXTENDED_LIMIT>();
        Need(QueryLimits(s.Job.Open(),JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,out limit,bytes,out returned)&&returned==bytes);
        Need(limit.BasicLimitInformation.LimitFlags==0);
        Need(QueryUi(s.Job.Open(),JOB_OBJECT_BASIC_UI_RESTRICTIONS,out ui,4,out returned)&&returned==4&&ui==0);
        VerifyInherited(s.Job,false);
    }
    static void BuildAttributeList(NativeSession s){
        UIntPtr bytes=UIntPtr.Zero;
        bool unexpected=InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref bytes);
        int error=Marshal.GetLastWin32Error();
        Need(!unexpected&&error==ERROR_INSUFFICIENT_BUFFER&&bytes.ToUInt64()>0&&bytes.ToUInt64()<=65536);
        s.AttributeList.Allocate((int)bytes.ToUInt64());
        s.AttributeInitStarted=true;
        Need(InitializeProcThreadAttributeList(s.AttributeList.Open(),1,0,ref bytes));
        s.AttributeInitialized=true;
        // Exact three child ends only; parent endpoints and all job/source handles
        // are excluded. A fixed list is required even though other code may have
        // inheritable handles; never call CreateProcessW without this list.
        s.HandleList.Allocate(3*IntPtr.Size);
        Marshal.WriteIntPtr(s.HandleList.Open(),0,s.InRead.Open());
        Marshal.WriteIntPtr(s.HandleList.Open(),IntPtr.Size,s.OutWrite.Open());
        Marshal.WriteIntPtr(s.HandleList.Open(),2*IntPtr.Size,s.ErrWrite.Open());
        s.AttributeUpdateStarted=true;
        Need(UpdateProcThreadAttribute(s.AttributeList.Open(),0,new UIntPtr(PROC_THREAD_ATTRIBUTE_HANDLE_LIST),
            s.HandleList.Open(),new UIntPtr((uint)(3*IntPtr.Size)),IntPtr.Zero,IntPtr.Zero));
        s.AttributeUpdated=true;
    }
    static void DeleteAttributesKnown(NativeSession s){
        Need(s.AttributeInitialized&&s.AttributeUpdated&&!s.AttributeDeleteStarted&&!s.AttributeDeleted&&s.SpawnKnown);
        s.AttributeDeleteStarted=true;DeleteProcThreadAttributeList(s.AttributeList.Open());s.AttributeDeleted=true;
        s.HandleList.FreeKnown();s.AttributeList.FreeKnown();
    }
    static void VerifyProcessThread(NativeSession s){
        Need(s.SpawnKnown&&s.Pi.dwProcessId!=0&&s.Pi.dwThreadId!=0&&
            GetProcessId(s.Process.Open())==s.Pi.dwProcessId&&GetThreadId(s.Thread.Open())==s.Pi.dwThreadId&&
            GetProcessIdOfThread(s.Thread.Open())==s.Pi.dwProcessId);
        VerifyInherited(s.Process,false);VerifyInherited(s.Thread,false);
        var image=new StringBuilder(32768);uint length=(uint)image.Capacity;
        Need(QueryFullProcessImageNameW(s.Process.Open(),0,image,ref length)&&length>0&&length<image.Capacity&&
            length==image.Length&&String.Equals(image.ToString(),s.Plan.Application,StringComparison.Ordinal));
    }
    static void VerifyMembership(NativeSession s){
        bool member;Need(IsProcessInJob(s.Process.Open(),s.Job.Open(),out member)&&member);
    }
    static void SpawnSuspended(NativeSession s){
        NativeLive(s);
        VerifyInherited(s.InRead,true);VerifyInherited(s.OutWrite,true);VerifyInherited(s.ErrWrite,true);
        VerifyInherited(s.OutRead,false);VerifyInherited(s.ErrRead,false);VerifyInherited(s.Job,false);
        Need(s.InWrite.Closed&&s.AttributeInitialized&&s.AttributeUpdated);
        Need(s.InRead.Value!=s.OutWrite.Value&&s.InRead.Value!=s.ErrWrite.Value&&s.OutWrite.Value!=s.ErrWrite.Value);
        char[] raw=s.Plan.EnvironmentBlock.ToCharArray();
        Need(raw.Length>=2&&raw.Length<=32767&&raw[raw.Length-1]=='\0'&&raw[raw.Length-2]=='\0');
        s.Environment.Allocate(checked(raw.Length*2));Marshal.Copy(raw,0,s.Environment.Open(),raw.Length);
        var startup=new STARTUPINFOEXW{
            StartupInfo=new STARTUPINFOW{cb=(uint)Marshal.SizeOf<STARTUPINFOEXW>(),dwFlags=STARTF_USESTDHANDLES,
                hStdInput=s.InRead.Open(),hStdOutput=s.OutWrite.Open(),hStdError=s.ErrWrite.Open()},
            lpAttributeList=s.AttributeList.Open()
        };
        var command=new StringBuilder(s.Plan.CommandLine,s.Plan.CommandLine.Length+1);
        s.Process.Begin();s.Thread.Begin();s.SpawnStarted=true;
        bool ok=CreateProcessW(s.Plan.Application,command,IntPtr.Zero,IntPtr.Zero,true,
            CREATE_SUSPENDED|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT,
            s.Environment.Open(),s.Plan.WorkingDirectory,ref startup,out s.Pi);
        // These remain in the owner even if native return/identity is inconsistent.
        s.Process.Value=s.Pi.hProcess;s.Thread.Value=s.Pi.hThread;
        s.Process.Acquired(ok);s.Thread.Acquired(ok);s.SpawnKnown=true;
        VerifyProcessThread(s);
        DeleteAttributesKnown(s);s.Environment.FreeKnown();
        // Parent must close its copies of child pipe ends before any resume.
        s.InRead.CloseKnown();s.OutWrite.CloseKnown();s.ErrWrite.CloseKnown();
        NativeLive(s);NoJobLimits(s);
        s.AssignStarted=true;Need(AssignProcessToJobObject(s.Job.Open(),s.Process.Open()));s.Assigned=true;
        VerifyMembership(s);var proof=Accounting(s);
        Need(proof.TotalProcesses==1&&proof.ActiveProcesses==1&&proof.TotalTerminatedProcesses==0);
        NoJobLimits(s);
    }
    static void Drain(NativeSession s,ReadOwner r){
        // Dedicated long-running worker: each stream has one independent
        // synchronous anonymous-pipe reader, never an async-overlapped claim.
        // The controller observes a shared absolute deadline; a blocked worker
        // cannot be force-cancelled or disposed on an unknown path. It is retained.
        Interlocked.Exchange(ref r.Entered,1);
        IntPtr input=r.Pipe.Open();
        using(var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256)){
        for(;;){
            NativeLive(s);
            long remaining=r.Cap-r.Bytes;
            Need(remaining>=0);
            uint want=(uint)Math.Min(r.Buffer.Length,remaining+1);
            uint got;
            bool ok=ReadFile(input,r.Buffer,want,out got,IntPtr.Zero);
            int error=Marshal.GetLastWin32Error();
            NativeLive(s);
            if(!ok){
                // Actual anonymous-pipe EOF is ERROR_BROKEN_PIPE; a successful
                // zero-byte read is NOT closure and is refused.
                Need(error==ERROR_BROKEN_PIPE&&got==0);r.Digest=hash.GetHashAndReset();r.Eof=true;return;
            }
            Need(got>0&&got<=want&&got<=remaining);
            long all=Interlocked.Add(ref s.AggregateBytes,got);
            Need(all>=0&&all<=s.Limits.Aggregate);
            hash.AppendData(r.Buffer,0,(int)got);
            if(r.KeepMetadata)Buffer.BlockCopy(r.Buffer,0,r.Metadata,(int)r.Bytes,(int)got);
            r.Bytes+=got;
        }
        }
    }
    static void StartReader(NativeSession s,ReadOwner r){
        Need(!r.TaskStarted&&r.Worker==null);r.TaskStarted=true;
        r.Worker=Task.Factory.StartNew(()=>Drain(s,r),CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
        Need(r.Worker!=null);
    }
    static void ReaderHealthy(ReadOwner r){
        Need(r.TaskStarted&&r.Worker!=null&&!r.Worker.IsFaulted&&!r.Worker.IsCanceled);
    }
    static void PrepareReaders(NativeSession s){
        s.Out=new ReadOwner(s.OutRead,s.Limits.Stdout,s.Plan.Metadata);
        s.Err=new ReadOwner(s.ErrRead,s.Limits.Stderr,false);
        StartReader(s,s.Out);StartReader(s,s.Err);
        while(Volatile.Read(ref s.Out.Entered)==0||Volatile.Read(ref s.Err.Entered)==0){
            NativeLive(s);ReaderHealthy(s.Out);ReaderHealthy(s.Err);Thread.Sleep(10);
        }
        ReaderHealthy(s.Out);ReaderHealthy(s.Err);
    }
    static void ResumeExactlyOnce(NativeSession s){
        NativeLive(s);Need(s.Assigned&&!s.ResumeStarted&&!s.Resumed);
        ReaderHealthy(s.Out);ReaderHealthy(s.Err);VerifyProcessThread(s);VerifyMembership(s);
        var before=Accounting(s);Need(before.TotalProcesses==1&&before.ActiveProcesses==1);
        NoJobLimits(s);s.ResumeStarted=true;Need(ResumeThread(s.Thread.Open())==1);s.Resumed=true;
    }
    static void ObserveUntilNaturalClosure(NativeSession s){
        Need(s.Resumed&&!s.DirectExit&&!s.Retired);
        for(;;){
            NativeLive(s);ReaderHealthy(s.Out);ReaderHealthy(s.Err);
            if(!s.DirectExit){
                uint wait=WaitForSingleObject(s.Process.Open(),0);
                Need(wait==WAIT_OBJECT_0||wait==WAIT_TIMEOUT);
                if(wait==WAIT_OBJECT_0){
                    uint code;VerifyProcessThread(s);VerifyMembership(s);
                    Need(GetExitCodeProcess(s.Process.Open(),out code)&&code==0);
                    s.DirectExit=true;
                    // Retire both original retained handles before claiming job
                    // ActiveProcesses zero; Windows can count exited references.
                    s.Thread.CloseKnown();s.Process.CloseKnown();
                }
            }
            var facts=Accounting(s);NoJobLimits(s);
            if(s.DirectExit&&s.Process.Closed&&s.Thread.Closed&&facts.ActiveProcesses==0&&
                s.Out.Worker.IsCompletedSuccessfully&&s.Err.Worker.IsCompletedSuccessfully){
                // Observe tasks and actual EOF before closing their read handles.
                s.Out.Worker.GetAwaiter().GetResult();s.Err.Worker.GetAwaiter().GetResult();
                Need(s.Out.Eof&&s.Err.Eof&&s.Out.Digest!=null&&s.Out.Digest.Length==32&&s.Err.Digest!=null&&s.Err.Digest.Length==32&&s.Out.Bytes<=s.Limits.Stdout&&s.Err.Bytes<=s.Limits.Stderr&&
                    s.Out.Bytes+s.Err.Bytes==Interlocked.Read(ref s.AggregateBytes)&&s.AggregateBytes<=s.Limits.Aggregate);
                if(s.Plan.Metadata)Need(s.Err.Bytes==0);
                s.Out.Worker.Dispose();s.Out.TaskDisposed=true;s.Err.Worker.Dispose();s.Err.TaskDisposed=true;
                s.OutRead.CloseKnown();s.ErrRead.CloseKnown();s.Retired=true;return;
            }
            Thread.Sleep(20);
        }
    }
    // Deliberately unreachable: no public caller, separate false owner, no
    // reviewed limits, and outer held-input recheck currently throws. A future
    // activation requires exact new source review and independent inert proof.
    static byte[] NativeCore(HubStockJobCommand.Plan plan,long absoluteUntil){
        Need(NativeCoreOwnerApproved);
        var limits=SelectReviewedLimits();Need(plan!=null&&limits!=null&&limits.MaximumProcesses>0&&limits.Stdout>0&&limits.Stderr>0&&
            limits.Aggregate>0&&limits.Stdout<=(long.MaxValue-1)/4&&limits.Stderr<=(long.MaxValue-1)/4&&limits.Aggregate<=(long.MaxValue-1)/4);
        if(plan.Metadata)Need(limits.Stdout<=4096&&limits.Stderr<=256);
        Need(RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
        CheckX64Layout();
        long now=Stopwatch.GetTimestamp();Need(absoluteUntil>now&&absoluteUntil-now<=Stopwatch.Frequency*1080L);
        lock(nativeAdmissionLock){
            Need(nativeActive==null);
            nativeActive=new NativeSession(plan,limits,absoluteUntil);
        }
        NativeSession s=nativeActive;
        try{
            NativeLive(s);RecheckExactHeldInputs();NativeLive(s);
            s.Job.Begin();s.Job.Value=CreateJobObjectW(IntPtr.Zero,null);s.Job.Acquired(Valid(s.Job.Value));
            NoJobLimits(s);var empty=Accounting(s);Need(empty.TotalProcesses==0&&empty.ActiveProcesses==0);
            NewPipe(s.InRead,s.InWrite);NewPipe(s.OutRead,s.OutWrite);NewPipe(s.ErrRead,s.ErrWrite);
            SetPrivate(s.InWrite);SetPrivate(s.OutRead);SetPrivate(s.ErrRead);
            s.InWrite.CloseKnown(); // deterministic EOF; only child read remains
            BuildAttributeList(s);SpawnSuspended(s);PrepareReaders(s);
            ResumeExactlyOnce(s);ObserveUntilNaturalClosure(s);
            NativeLive(s);Need(s.Retired&&s.Out.TaskDisposed&&s.Err.TaskDisposed&&s.OutRead.Closed&&s.ErrRead.Closed);
            var terminal=Accounting(s);Need(terminal.ActiveProcesses==0&&terminal.TotalTerminatedProcesses==0);
            NoJobLimits(s);RecheckExactHeldInputs();NativeLive(s);
            terminal=Accounting(s);Need(terminal.ActiveProcesses==0&&terminal.TotalTerminatedProcesses==0);
            s.Job.CloseKnown();
            byte[] metadata=new byte[s.Plan.Metadata?(int)s.Out.Bytes:0];
            if(s.Plan.Metadata)Buffer.BlockCopy(s.Out.Metadata,0,metadata,0,metadata.Length);
            s.Complete=true;lock(nativeAdmissionLock){Need(nativeActive==s);nativeActive=null;}
            return metadata; // private only; future exact typed validator required
        }catch{
            // No finally cleanup, process signal, retry, breakaway, force or
            // uncertain handle close. Strong owner remains for caller's park.
            s.Refused=true;throw new InvalidOperationException("Stock job native core refused; custody retained.");
        }
    }
}
