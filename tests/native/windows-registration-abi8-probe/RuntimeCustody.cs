// Exact diagnostic parent, not product. Creates only one fixed Electron child.
// No account/registry, job-object termination, signal, or force API.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class HubAbi8RuntimeParent {
    const uint INHERIT=1,STARTF_USESTDHANDLES=0x100,EXTENDED=0x80000,UNICODE=0x400;
    const uint WAIT_OBJECT_0=0,WAIT_TIMEOUT=258,ERROR_BROKEN_PIPE=109;
    static readonly IntPtr HandleListAttribute=new IntPtr(0x00020002);
    static readonly byte[] Expected=Encoding.ASCII.GetBytes("HUB_ABI8_RUNTIME_NATIVE_OK\nHUB_ABI8_RUNTIME_REQUIRE_RETURNED\n");
    // Exact stock Windows Electron44.5.1 BasicStartupComplete emits one
    // browser-process std::wcout << std::endl before any application code.
    // Keep both fixed byte strings; never trim, normalize or reorder bytes.
    static readonly byte[] ExpectedStartup=Encoding.ASCII.GetBytes("\r\nHUB_ABI8_RUNTIME_NATIVE_OK\nHUB_ABI8_RUNTIME_REQUIRE_RETURNED\n");
    static readonly string[] NativePhases=new[]{"module","named","image","eat","delay-pre","delay-resolve","iat","napi-version","napi-tag","final-iat","native-close","named-host-module-path","named-host-path-env","named-host-path-form","named-host-id-env","named-host-id-text","named-host-open","named-host-id-query","named-host-tag-query","named-host-legacy-query","named-host-kind","named-host-final-query","named-host-final-form","named-host-id-mismatch","named-addon-module-path","named-addon-path-env","named-addon-path-form","named-addon-id-env","named-addon-id-text","named-addon-open","named-addon-id-query","named-addon-tag-query","named-addon-legacy-query","named-addon-kind","named-addon-final-query","named-addon-final-form","named-addon-id-mismatch"};

    [StructLayout(LayoutKind.Sequential)]
    struct SA {public uint length;public IntPtr security;[MarshalAs(UnmanagedType.Bool)]public bool inherit;}
    [StructLayout(LayoutKind.Sequential)]
    struct SI {
        public uint cb;public IntPtr reserved,desktop,title;
        public uint x,y,xsize,ysize,xchars,ychars,fill,flags;
        public ushort show,reserved2;public IntPtr data,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct SX {public SI si;public IntPtr attributes;}
    [StructLayout(LayoutKind.Sequential)]
    struct PI {public IntPtr process,thread;public uint pid,tid;}
    [StructLayout(LayoutKind.Sequential)]
    struct Times { public uint lo,hi; public ulong Number { get {return ((ulong)hi<<32)|lo;} } }
    [StructLayout(LayoutKind.Sequential)]
    struct Legacy {
        public uint attrs;public Times create,access,write;
        public uint volume,sizeHigh,sizeLow,links,indexHigh,indexLow;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool CreatePipe(out IntPtr read,out IntPtr write,ref SA sa,uint size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetHandleInformation(IntPtr h,uint mask,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetHandleInformation(IntPtr h,out uint flags);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,uint flags,ref IntPtr bytes);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr bytes,IntPtr prior,IntPtr priorBytes);
    [DllImport("kernel32.dll")]
    static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool CreateProcessW(string image,StringBuilder command,IntPtr pa,IntPtr ta,
        [MarshalAs(UnmanagedType.Bool)]bool inherit,uint flags,IntPtr env,string cwd,ref SX startup,out PI info);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr h,uint millis);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetExitCodeProcess(IntPtr h,out uint code);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern uint GetProcessId(IntPtr h);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetProcessTimes(IntPtr h,out Times create,out Times exit,out Times kernel,out Times user);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool QueryFullProcessImageNameW(IntPtr h,uint flags,StringBuilder path,ref uint chars);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool PeekNamedPipe(IntPtr h,IntPtr buffer,uint size,IntPtr read,out uint available,IntPtr left);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool ReadFile(IntPtr h,[Out] byte[] buffer,uint bytes,out uint read,IntPtr overlapped);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder path,uint size,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out] byte[] info,uint size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle h,out Legacy info);

    static void Need(bool ok) { if(!ok) throw new InvalidOperationException("refused"); }
    static bool Live(long end) {return Stopwatch.GetTimestamp()<end;}
    static bool Valid(IntPtr h) {return h!=IntPtr.Zero && h.ToInt64()!=-1;}
    static void Close(ref IntPtr h) {
        Need(Valid(h));
        bool closed=false;
        try {closed=CloseHandle(h);}catch {Park();}
        if(!closed)Park();
        h=IntPtr.Zero;
    }
    static void CloseChecked(ref IntPtr h,long end) {Need(Live(end));Close(ref h);Need(Live(end));}
    static void Park() {
        // Unknown after an attempted process creation/retirement: retain all
        // owned native handles and parent borrowed file pins; no force/retry.
        try {Console.WriteLine("HUB_ABI8_RUNTIME_PARENT_REFUSED custody=retained-unknown");Console.Out.Flush();}
        catch {}
        for(;;) {try{Thread.Sleep(1000);}catch {}}
    }
    static string Id(FileStream f,string exact) {
        Need(f!=null && f.CanRead && !f.CanWrite && String.Equals(f.Name,exact,StringComparison.Ordinal));
        var handle=f.SafeFileHandle;
        Need(!handle.IsClosed && !handle.IsInvalid);
        var path=new StringBuilder(32768);
        uint count=GetFinalPathNameByHandleW(handle,path,32768,0);
        Need(count>0 && count<32768 && String.Equals(path.ToString(),@"\\?\"+exact,StringComparison.Ordinal));
        var id=new byte[24];var attr=new byte[8];Legacy legacy;
        Need(GetFileInformationByHandleEx(handle,18,id,24)
             && GetFileInformationByHandleEx(handle,9,attr,8)
             && GetFileInformationByHandle(handle,out legacy)
             && legacy.links==1 && (BitConverter.ToUInt32(attr,0)&0x410)==0
             && (legacy.attrs&0x410)==0);
        return Convert.ToHexString(id).ToLowerInvariant();
    }
    static void Pipe(out IntPtr read,out IntPtr write) {
        SA sa=new SA();sa.length=(uint)Marshal.SizeOf<SA>();sa.inherit=false;
        Need(CreatePipe(out read,out write,ref sa,4096) && Valid(read) && Valid(write) && read!=write);
    }
    static void Inherit(IntPtr h) {
        uint flags;
        Need(SetHandleInformation(h,INHERIT,INHERIT) && GetHandleInformation(h,out flags) && (flags&INHERIT)!=0);
    }
    sealed class Drain {
        readonly byte[] buffer=new byte[4096];
        readonly byte[] kept=new byte[256];
        int total;
        public bool Eof {get;private set;}
        public bool Over {get;private set;}
        public void Pull(IntPtr h) {
            if(Eof)return;
            uint available;
            if(!PeekNamedPipe(h,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero)) {
                Need(Marshal.GetLastWin32Error()==ERROR_BROKEN_PIPE);
                Eof=true;return;
            }
            if(available==0)return;
            uint read;
            uint take=Math.Min(available,(uint)buffer.Length);
            if(!ReadFile(h,buffer,take,out read,IntPtr.Zero)) {
                Need(Marshal.GetLastWin32Error()==ERROR_BROKEN_PIPE && read==0);
                Eof=true;return;
            }
            Need(read>0 && read<=take);
            if(!Over && read<=kept.Length-total) {
                Buffer.BlockCopy(buffer,0,kept,total,(int)read);total+=(int)read;
            } else Over=true;
        }
        public bool Exact(byte[] expected) {
            if(!Eof || Over || total!=expected.Length)return false;
            for(int i=0;i<total;i++)if(kept[i]!=expected[i])return false;
            return true;
        }
        // Diagnostic only, after exact original failure and known normal
        // retirement/EOF. No raw byte is decoded or emitted. Overflow keeps
        // existing finite capture/drain behavior and yields no prefix claim.
        bool EqualsLine(int start,int end,string exact) {
            if(end-start!=exact.Length)return false;
            for(int i=start;i<end;i++)if(kept[i]!=(byte)exact[i-start])return false;
            return true;
        }
        static void Record(ref string marker,ref string ending,string value,string terminator) {
            if(marker=="none"){marker=value;ending=terminator;}
            else {marker="multiple";ending="multiple";}
        }
        void ObserveLine(int start,int end,string terminator,
                         ref string native,ref string nativeEnd,ref string js,ref string jsEnd,
                         ref string other,ref bool control) {
            for(int i=start;i<end;i++)if(kept[i]<32 || kept[i]>126)control=true;
            if(EqualsLine(start,end,"HUB_ABI8_RUNTIME_NATIVE_OK")){
                Record(ref native,ref nativeEnd,"ok",terminator);return;
            }
            foreach(string phase in NativePhases){
                if(EqualsLine(start,end,"HUB_ABI8_RUNTIME_NATIVE_REFUSED phase="+phase)){
                    Record(ref native,ref nativeEnd,phase,terminator);return;
                }
            }
            if(EqualsLine(start,end,"HUB_ABI8_RUNTIME_REQUIRE_RETURNED")){
                Record(ref js,ref jsEnd,"returned",terminator);return;
            }
            if(EqualsLine(start,end,"HUB_ABI8_RUNTIME_JS_REFUSED")){
                Record(ref js,ref jsEnd,"refused",terminator);return;
            }
            string kind=end==start?"blank":"nonblank";
            if(other=="none")other=kind;
            else if(other!=kind)other="mixed";
        }
        public string OutputShape() {
            Need(Eof);
            if(Over)return "retired-output-over";
            if(total==0)return "retired-output-empty";
            Need(total>0 && total<=kept.Length);
            string native="none",nativeEnd="none",js="none",jsEnd="none",other="none";
            bool control=false,lf=false,crlf=false,tail=false;
            int start=0,lines=0;
            for(int i=0;i<total;i++){
                if(kept[i]!=10)continue;
                int end=i;
                string terminator;
                if(end>start && kept[end-1]==13){crlf=true;--end;terminator="crlf";}
                else {lf=true;terminator="lf";}
                ObserveLine(start,end,terminator,ref native,ref nativeEnd,ref js,ref jsEnd,ref other,ref control);
                ++lines;start=i+1;
            }
            if(start<total){
                tail=true;ObserveLine(start,total,"tail",ref native,ref nativeEnd,ref js,ref jsEnd,ref other,ref control);
                ++lines;
            }
            Need(lines>=1);
            string bytes=total<=16?"b1-16":total<=32?"b17-32":total<=64?"b33-64":
                total<=128?"b65-128":"b129-256";
            string count=lines==1?"one":lines==2?"two":"many";
            string newline=lf&&crlf?"mixed":lf?"lf":crlf?"crlf":"none";
            return "retired-output-shape:"+bytes+":"+count+":"+native+":"+nativeEnd+
                ":"+js+":"+jsEnd+":"+newline+":"+other+":"+(tail?"tail":"closed")+":"+
                (control?"control":"printable");
        }
    }
    static string Quote(string p) {
        Need(Path.IsPathFullyQualified(p) && p.IndexOfAny(new[]{'"','\0','\r','\n'})<0 && !p.EndsWith("\\",StringComparison.Ordinal));
        return "\""+p+"\"";
    }
    static byte[] EnvironmentBlock(string root,string host,string hostid,string addon,string addonid) {
        var env=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        string system=System.Environment.GetEnvironmentVariable("SystemRoot");
        Need(!String.IsNullOrEmpty(system)&&Path.IsPathFullyQualified(system)
            && String.Equals(system, System.Environment.GetFolderPath(System.Environment.SpecialFolder.Windows),StringComparison.OrdinalIgnoreCase)
            && Directory.Exists(system) && (File.GetAttributes(system)&FileAttributes.ReparsePoint)==0);
        string privateHome=Path.Combine(root,"home"),profile=Path.Combine(root,"profile");
        env["SystemRoot"]=system;env["WINDIR"]=system;env["SystemDrive"]=Path.GetPathRoot(system).TrimEnd('\\');
        env["PATH"]=Path.Combine(system,"System32")+";"+system;
        env["COMSPEC"]=Path.Combine(system,"System32","cmd.exe");
        env["TEMP"]=Path.Combine(root,"tmp");env["TMP"]=env["TEMP"];
        env["USERPROFILE"]=privateHome;env["APPDATA"]=Path.Combine(root,"roaming");
        env["LOCALAPPDATA"]=Path.Combine(root,"local");
        env["HOMEDRIVE"]=Path.GetPathRoot(privateHome).TrimEnd('\\');env["HOMEPATH"]=privateHome.Substring(env["HOMEDRIVE"].Length);
        env["HUB_ABI8_HOST_PATH"]=host;env["HUB_ABI8_HOST_ID"]=hostid;
        env["HUB_ABI8_ADDON_PATH"]=addon;env["HUB_ABI8_ADDON_ID"]=addonid;
        env["HUB_ABI8_PROFILE"]=profile;
        var b=new StringBuilder();
        foreach(var row in env) {Need(row.Value.IndexOf('\0')<0);b.Append(row.Key).Append('=').Append(row.Value).Append('\0');}
        b.Append('\0');
        return Encoding.Unicode.GetBytes(b.ToString());
    }
    // Caller owns all archive-derived leaf and app-source FileStreams with
    // FileShare.Read, pinned named readback. Borrow only the exact two streams.
    // Caller must retain whole inventory while this one synchronous call waits.
    public static string Run(string root,FileStream hostPin,FileStream addonPin) {
        IntPtr stdinR=IntPtr.Zero,stdinW=IntPtr.Zero,stdoutR=IntPtr.Zero,stdoutW=IntPtr.Zero,
               stderrR=IntPtr.Zero,stderrW=IntPtr.Zero,attributes=IntPtr.Zero,list=IntPtr.Zero,env=IntPtr.Zero;
        PI pi=new PI();bool attempted=false,retired=false,attributesReady=false;
        try {
            Need(System.Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")=="github-hosted"
                && System.Environment.GetEnvironmentVariable("GITHUB_REPOSITORY_ID")=="1405501450"
                && System.Environment.GetEnvironmentVariable("GITHUB_REPOSITORY")=="brucerry/embedded-linux-diagnostic-hub"
                && System.Environment.GetEnvironmentVariable("GITHUB_REF")=="refs/heads/ci/v060-windows-electron-abi8-runtime-startup-crlf-20261225"
                && System.Environment.GetEnvironmentVariable("GITHUB_RUN_ATTEMPT")=="1");
            string run=System.Environment.GetEnvironmentVariable("GITHUB_RUN_ID");
            Need(!String.IsNullOrEmpty(run) && run.Length<=21 && run[0]!='0');
            foreach(char c in run)Need(c>='0'&&c<='9');
            string expected=Path.GetFullPath(Path.Combine(System.Environment.GetEnvironmentVariable("RUNNER_TEMP"),"HubElectronRuntime-"+run));
            Need(String.Equals(root,expected,StringComparison.Ordinal));
            string host=Path.Combine(root,"runtime","electron.exe");
            string addon=Path.Combine(root,"out","abi8-probe.node");
            string app=Path.Combine(root,"app"),profile=Path.Combine(root,"profile"),cwd=Path.Combine(root,"runtime");
            string hostid=Id(hostPin,host),addonid=Id(addonPin,addon);
            Need(hostid!=addonid);
            var data=EnvironmentBlock(root,host,hostid,addon,addonid);
            env=Marshal.AllocHGlobal(data.Length);Marshal.Copy(data,0,env,data.Length);
            var command=new StringBuilder(Quote(host)+" \"--user-data-dir="+profile+"\" "+Quote(app));
            Need(profile.IndexOfAny(new[]{'"','\0','\r','\n'})<0);
            var stdout=new Drain();var stderr=new Drain();
            var actualPath=new StringBuilder(32768);
            IntPtr bytes=IntPtr.Zero;
            bool first=InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref bytes);
            Need(!first && Marshal.GetLastWin32Error()==122 && bytes.ToInt64()>0 && bytes.ToInt64()<=65536);
            attributes=Marshal.AllocHGlobal(bytes);list=Marshal.AllocHGlobal(3*IntPtr.Size);
            Need(InitializeProcThreadAttributeList(attributes,1,0,ref bytes));
            attributesReady=true;
            Pipe(out stdinR,out stdinW);Pipe(out stdoutR,out stdoutW);Pipe(out stderrR,out stderrW);
            var unique=new HashSet<IntPtr>{stdinR,stdinW,stdoutR,stdoutW,stderrR,stderrW};Need(unique.Count==6);
            // No inherited stdin writer; exact EOF without commands.
            Close(ref stdinW);
            Marshal.WriteIntPtr(list,0,stdinR);Marshal.WriteIntPtr(list,IntPtr.Size,stdoutW);Marshal.WriteIntPtr(list,2*IntPtr.Size,stderrW);
            SX sx=new SX();sx.si.cb=(uint)Marshal.SizeOf<SX>();sx.si.flags=STARTF_USESTDHANDLES;
            sx.si.input=stdinR;sx.si.output=stdoutW;sx.si.error=stderrW;sx.attributes=attributes;
            // All dynamic storage, source IDs, and explicit list already prepared.
            Inherit(stdinR);Inherit(stdoutW);Inherit(stderrW);
            uint flags;
            Need(GetHandleInformation(stdoutR,out flags)&&(flags&INHERIT)==0);
            Need(GetHandleInformation(stderrR,out flags)&&(flags&INHERIT)==0);
            Need(UpdateProcThreadAttribute(attributes,0,HandleListAttribute,list,new IntPtr(3*IntPtr.Size),IntPtr.Zero,IntPtr.Zero));
            long end=checked(Stopwatch.GetTimestamp()+45L*Stopwatch.Frequency);
            attempted=true;
            bool made=CreateProcessW(host,command,IntPtr.Zero,IntPtr.Zero,true,EXTENDED|UNICODE,env,
                cwd,ref sx,out pi);
            if(!made) {
                if(Valid(pi.process)||Valid(pi.thread)||pi.pid!=0||pi.tid!=0)Park();
                attempted=false;throw new InvalidOperationException("launch");
            }
            Need(Live(end)&&Valid(pi.process)&&Valid(pi.thread)&&pi.process!=pi.thread
                 && pi.pid!=0&&pi.tid!=0&&GetProcessId(pi.process)==pi.pid);
            Times birth,exit,kernel,user;
            Need(GetProcessTimes(pi.process,out birth,out exit,out kernel,out user)&&birth.Number>0);
            uint chars=32768;
            Need(QueryFullProcessImageNameW(pi.process,0,actualPath,ref chars)&&chars>0&&chars<32768
                && String.Equals(actualPath.ToString(),host,StringComparison.Ordinal)&&Live(end));
            CloseChecked(ref stdinR,end);CloseChecked(ref stdoutW,end);CloseChecked(ref stderrW,end);CloseChecked(ref pi.thread,end);
            DeleteProcThreadAttributeList(attributes);attributesReady=false;Marshal.FreeHGlobal(attributes);attributes=IntPtr.Zero;
            Marshal.FreeHGlobal(list);list=IntPtr.Zero;Marshal.FreeHGlobal(env);env=IntPtr.Zero;
            bool ended=false;
            while(Live(end)) {
                stdout.Pull(stdoutR);stderr.Pull(stderrR);
                uint wait=WaitForSingleObject(pi.process,0);
                Need(wait==WAIT_OBJECT_0||wait==WAIT_TIMEOUT);
                ended=wait==WAIT_OBJECT_0;
                if(ended&&stdout.Eof&&stderr.Eof)break;
                Thread.Sleep(5);
            }
            Need(ended&&stdout.Eof&&stderr.Eof&&Live(end));
            uint code;Times finalBirth,finalExit;
            Need(GetExitCodeProcess(pi.process,out code)
                && GetProcessTimes(pi.process,out finalBirth,out finalExit,out kernel,out user)
                && finalBirth.Number==birth.Number&&finalExit.Number>=birth.Number
                && GetProcessId(pi.process)==pi.pid&&Live(end));
            CloseChecked(ref stdoutR,end);CloseChecked(ref stderrR,end);
            Need(Live(end));Close(ref pi.process);retired=true;
            Need(Live(end)&&Id(hostPin,host)==hostid&&Id(addonPin,addon)==addonid&&Live(end));
            string outcome="retired-output";
            if(code!=0)outcome="retired-nonzero";
            else if(!stderr.Exact(Array.Empty<byte>()))outcome="retired-stderr";
            else if(stdout.Exact(Expected))outcome="retired-zero-exact";
            else if(stdout.Exact(ExpectedStartup))outcome="retired-zero-exact-startup-crlf";
            else {
                const string jsReturned="HUB_ABI8_RUNTIME_REQUIRE_RETURNED\n";
                const string jsRefused="HUB_ABI8_RUNTIME_JS_REFUSED\n";
                if(stdout.Exact(Encoding.ASCII.GetBytes(jsRefused)) ||
                   stdout.Exact(Encoding.ASCII.GetBytes("HUB_ABI8_RUNTIME_NATIVE_OK\n"+jsRefused)))outcome="retired-js";
                else foreach(string phase in NativePhases) {
                    string line="HUB_ABI8_RUNTIME_NATIVE_REFUSED phase="+phase+"\n";
                    if(stdout.Exact(Encoding.ASCII.GetBytes(line+jsReturned)) ||
                       stdout.Exact(Encoding.ASCII.GetBytes(line+jsRefused))){
                        outcome="retired-"+phase;break;
                    }
                }
            }
            if(outcome=="retired-output")outcome=stdout.OutputShape();
            Need(Live(end));
            return outcome;
        }catch {
            if(attempted&&!retired)Park();
            return retired?"retired-nonpassing":"not-started";
        }finally{
            // Before any child start, only our inert allocations/pipe handles.
            // After known normal closure all pipe/process handles already zero.
            // A parked unknown never reaches this release path.
            if(!attempted||retired) {
                foreach(IntPtr h in new[]{stdinR,stdinW,stdoutR,stdoutW,stderrR,stderrW})
                    if(Valid(h)) {IntPtr one=h;Close(ref one);}
                if(attributesReady)DeleteProcThreadAttributeList(attributes);
                if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);
                if(list!=IntPtr.Zero)Marshal.FreeHGlobal(list);
                if(env!=IntPtr.Zero)Marshal.FreeHGlobal(env);
            }
        }
    }
}
