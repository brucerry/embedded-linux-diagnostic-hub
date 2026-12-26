// Separate dormant inert-only native proof. Stock NativeCore and RunDormant
// remain inaccessible, with their original false owners and unconditional holds.
// This caller has no arbitrary executable/argv/command/environment operation.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

public static partial class HubStockJobAbi {
    static readonly bool InertNativeOwnerApproved=false;
    const long InertStreamBytes=65540L,InertAcceptedAggregate=131080L,InertPhysicalCeiling=131082L;
    const string InertFixtureSHA="2063ffa15d6c3a803323fb03d22f5baed555d041a8bd3f259817dc3bb680dd6f";
    const string InertNodeSHA="ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c";
    const string InertStdoutSHA="cebb927a3ef84255f1c779a9f3f542ee14f336205fa243b9a8c4b6641e4d1480";
    const string InertStderrSHA="4f7a5ea98df57a4733c4bd353b385a03eff168349a1a6a6007025eca62187605";
    static void RequireExactInertOuterAdmission(){
        throw new InvalidOperationException("Stock inert exact outer custody/concurrency unimplemented.");
    }
    static string InertHex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
    static string InertHash(byte[] b){using(var h=SHA256.Create())return InertHex(h.ComputeHash(b));}
    static string InertLocalPath(string p){
        Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&!p.EndsWith("\\"));
        foreach(string part in p.Substring(3).Split('\\')){
            Need(part.Length>0&&part!="."&&part!=".."&&!part.StartsWith(" ")&&!part.EndsWith(" ")&&!part.EndsWith("."));
            foreach(char c in part)Need(c>=32&&c<=126&&"<>:\"/|?*~;%&!^".IndexOf(c)<0);
            Need(!Regex.IsMatch(part.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
        }
        return p;
    }
    static HubStockJobCommand.Plan InertFixedPlan(string root,string sys,byte[] fixture){
        root=InertLocalPath(root);sys=InertLocalPath(sys);
        Need(Regex.IsMatch(sys,@"\A[A-Z]:\\Windows\\System32\z"));
        Need(Regex.IsMatch(root,@"\\HubStockJobInert-[1-9][0-9]*-1\z"));
        Need(fixture!=null&&fixture.Length==744&&InertHash(fixture)==InertFixtureSHA);
        foreach(byte b in fixture)Need(b>=32&&b<=126);
        string code=Encoding.ASCII.GetString(fixture);
        string node=InertLocalPath(root+@"\node-proof\node-verified-24.22.0-x64");
        string exe=InertLocalPath(node+@"\node.exe"),scratch=InertLocalPath(root+@"\scratch"),win=sys.Substring(0,sys.Length-@"\System32".Length);
        string line=HubStockJobCommand.Quote(exe)+" "+HubStockJobCommand.Quote("--no-warnings")+" "+HubStockJobCommand.Quote("-e")+" "+HubStockJobCommand.Quote(code);
        Need(line.Length>0&&line.Length<32767);
        // Exact sorted minimal block. No PATH search for parent or nested child
        // (fixture uses process.execPath), no shell, Node flags, npm or secrets.
        string env="PATH="+node+";"+sys+";"+win+"\0SystemRoot="+win+"\0TEMP="+scratch+"\0TMP="+scratch+"\0WINDIR="+win+"\0\0";
        return new HubStockJobCommand.Plan(exe,scratch,line,env,false);
    }
    static string InertPlanFingerprint(HubStockJobCommand.Plan p){
        Need(!p.Metadata&&BitConverter.IsLittleEndian);
        using(var m=new MemoryStream()){
            byte[] domain=Encoding.ASCII.GetBytes("HUB-INERT-PLAN-V1\0");m.Write(domain,0,domain.Length);
            foreach(string s in new[]{p.Application,p.WorkingDirectory,p.CommandLine,p.EnvironmentBlock}){
                byte[] b=Encoding.ASCII.GetBytes(s),n=BitConverter.GetBytes(b.Length);
                m.Write(n,0,n.Length);m.Write(b,0,b.Length);
            }
            return InertHash(m.ToArray());
        }
    }
    public sealed class InertProofReceipt {
        public readonly string Schema,SourceCommit,SourceTree,SourceSetSHA256,FixtureSHA256,NodeSHA256,PlanSHA256,StdoutSHA256,StderrSHA256;
        public readonly uint TotalProcesses,ActiveProcesses,TerminatedProcesses;
        public readonly long StdoutBytes,StderrBytes,AggregateBytes,PhysicalReadCeiling;
        public readonly bool FreshJob,AssignedBeforeResume,SingleResume,DirectExitZero,StdoutEOF,StderrEOF,
            ReadersClosed,KnownHandlesClosed,InputRechecked,NativeInertOnly,StockQualified,ReleaseAcceptance;
        internal InertProofReceipt(string commit,string tree,string sourceSetSHA,string planSHA,string outSHA,string errSHA,uint total,uint active,uint killed,long outBytes,long errBytes,long aggregate,bool assigned,bool resumed,bool direct,bool outEof,bool errEof,bool readersClosed,bool handlesClosed){
            Schema="hub-stock-job-inert-v1";SourceCommit=commit;SourceTree=tree;SourceSetSHA256=sourceSetSHA;FixtureSHA256=InertFixtureSHA;NodeSHA256=InertNodeSHA;PlanSHA256=planSHA;
            StdoutSHA256=outSHA;StderrSHA256=errSHA;TotalProcesses=total;ActiveProcesses=active;TerminatedProcesses=killed;
            StdoutBytes=outBytes;StderrBytes=errBytes;AggregateBytes=aggregate;PhysicalReadCeiling=InertPhysicalCeiling;
            FreshJob=true;AssignedBeforeResume=assigned;SingleResume=resumed;DirectExitZero=direct;
            StdoutEOF=outEof;StderrEOF=errEof;ReadersClosed=readersClosed;KnownHandlesClosed=handlesClosed;
            InputRechecked=true;NativeInertOnly=true;StockQualified=false;ReleaseAcceptance=false;
        }
    }
    // Fixed fixture only, no generic process API. Future active caller must
    // independently establish the exact held-input and concurrency callback.
    public static InertProofReceipt RunInertDormant(string privateRoot,string systemDirectory,byte[] fixture,string sourceCommit,string sourceTree,string sourceSetSHA,Action recheck,long outerUntil){
        Need(InertNativeOwnerApproved);RequireExactInertOuterAdmission();
        Need(sourceCommit!=null&&sourceTree!=null&&sourceSetSHA!=null&&Regex.IsMatch(sourceCommit,@"\A[a-f0-9]{40}\z")&&Regex.IsMatch(sourceTree,@"\A[a-f0-9]{40}\z")&&Regex.IsMatch(sourceSetSHA,@"\A[a-f0-9]{64}\z"));
        Need(recheck!=null&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
        CheckX64Layout();
        var plan=InertFixedPlan(privateRoot,systemDirectory,fixture);
        string planSHA=InertPlanFingerprint(plan);
        long now=Stopwatch.GetTimestamp();
        Need(outerUntil>now&&outerUntil-now<=Stopwatch.Frequency*1080L);
        long until=Math.Min(outerUntil,checked(now+Stopwatch.Frequency*30L));
        var limits=new ReviewedNativeLimits(2,InertStreamBytes,InertStreamBytes,InertAcceptedAggregate);
        // Same caps are both per-stream and aggregate. Each reader may issue
        // one sentinel read of at most remaining+1 and refuses before another
        // read if it consumes overflow. Physical ceiling sum is 131082,
        // acceptance is 131080; no smaller aggregate or stock cap inferred.
        Need(limits.Aggregate==limits.Stdout+limits.Stderr&&InertPhysicalCeiling==limits.Aggregate+2);
        lock(nativeAdmissionLock){
            Need(nativeActive==null);nativeActive=new NativeSession(plan,limits,until);
        }
        NativeSession s=nativeActive;
        try{
            NativeLive(s);recheck();NativeLive(s);
            s.Job.Begin();s.Job.Value=CreateJobObjectW(IntPtr.Zero,null);s.Job.Acquired(Valid(s.Job.Value));
            NoJobLimits(s);var empty=Accounting(s);Need(empty.TotalProcesses==0&&empty.ActiveProcesses==0&&empty.TotalTerminatedProcesses==0);
            NewPipe(s.InRead,s.InWrite);NewPipe(s.OutRead,s.OutWrite);NewPipe(s.ErrRead,s.ErrWrite);
            SetPrivate(s.InWrite);SetPrivate(s.OutRead);SetPrivate(s.ErrRead);s.InWrite.CloseKnown();
            BuildAttributeList(s);SpawnSuspended(s);PrepareReaders(s);ResumeExactlyOnce(s);ObserveUntilNaturalClosure(s);
            NativeLive(s);Need(s.Retired&&s.Out.TaskDisposed&&s.Err.TaskDisposed&&s.OutRead.Closed&&s.ErrRead.Closed);
            var final=Accounting(s);Need(final.TotalProcesses==2&&final.ActiveProcesses==0&&final.TotalTerminatedProcesses==0);
            Need(s.Out.Bytes==InertStreamBytes&&s.Err.Bytes==InertStreamBytes&&s.AggregateBytes==InertAcceptedAggregate&&
                InertHex(s.Out.Digest)==InertStdoutSHA&&InertHex(s.Err.Digest)==InertStderrSHA);
            NoJobLimits(s);recheck();NativeLive(s);
            final=Accounting(s);Need(final.TotalProcesses==2&&final.ActiveProcesses==0&&final.TotalTerminatedProcesses==0);
            NoJobLimits(s);s.Job.CloseKnown();
            bool handlesClosed=s.Job.Closed&&s.Process.Closed&&s.Thread.Closed&&s.InRead.Closed&&s.InWrite.Closed&&
                s.OutRead.Closed&&s.OutWrite.Closed&&s.ErrRead.Closed&&s.ErrWrite.Closed&&s.AttributeDeleted&&
                s.AttributeList.Freed&&s.HandleList.Freed&&s.Environment.Freed;
            var receipt=new InertProofReceipt(sourceCommit,sourceTree,sourceSetSHA,planSHA,InertHex(s.Out.Digest),InertHex(s.Err.Digest),final.TotalProcesses,final.ActiveProcesses,final.TotalTerminatedProcesses,
                s.Out.Bytes,s.Err.Bytes,s.AggregateBytes,s.Assigned,s.ResumeStarted&&s.Resumed,s.DirectExit,s.Out.Eof,s.Err.Eof,s.Out.TaskDisposed&&s.Err.TaskDisposed,handlesClosed);
            Need(receipt.KnownHandlesClosed&&receipt.FreshJob&&receipt.AssignedBeforeResume&&receipt.SingleResume&&receipt.DirectExitZero&&
                receipt.StdoutEOF&&receipt.StderrEOF&&receipt.ReadersClosed&&receipt.InputRechecked);
            s.Complete=true;lock(nativeAdmissionLock){Need(nativeActive==s);nativeActive=null;}
            return receipt; // finite private object; no stdout/stderr/path/PIDs
        }catch{
            s.Refused=true;throw new InvalidOperationException("Stock inert native proof refused; custody retained.");
        }
    }
}
