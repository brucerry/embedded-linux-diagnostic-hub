// New dormant proof-only controller pin set; no process creation, no registry calls.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

public sealed class RegistryProofPins {
    const uint READ_ATTRIBUTES = 0x80, GENERIC_READ = 0x80000000, GENERIC_WRITE = 0x40000000, SHARE_READ = 1, SHARE_WRITE = 2;
    const uint CREATE_NEW = 1, OPEN_EXISTING = 3, OPEN_REPARSE = 0x00200000, BACKUP_SEMANTICS = 0x02000000;
    const uint ATTR_DIRECTORY = 0x10, ATTR_REPARSE = 0x400, VOLUME_GUID = 1;
    const uint DRIVE_FIXED = 3, FILE_BEGIN = 0;
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFileW(string p,uint access,uint sharing,IntPtr security,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder p,uint cap,uint flags);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool GetVolumeNameForVolumeMountPointW(string p,StringBuilder volume,uint cap);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern uint GetDriveTypeW(string p);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out] byte[] info,uint size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle h,out LegacyInfo info);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileSizeEx(SafeFileHandle h,out long n);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetFilePointerEx(SafeFileHandle h,long move,out long at,uint method);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool ReadFile(SafeFileHandle h,[Out] byte[] bytes,uint n,out uint read,IntPtr overlapped);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool WriteFile(SafeFileHandle h,[In] byte[] bytes,uint n,out uint written,IntPtr overlapped);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool FlushFileBuffers(SafeFileHandle h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool QueryFullProcessImageNameW(IntPtr h,uint flags,StringBuilder p,ref uint n);
    [DllImport("kernel32.dll")]
    static extern uint GetProcessId(IntPtr process);
    [DllImport("kernel32.dll")]
    static extern uint WaitForSingleObject(IntPtr h,uint millis);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr h,out uint code);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
    [StructLayout(LayoutKind.Sequential)]
    struct LegacyInfo {
      public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Create,Access,Write;
      public uint Volume,SizeHigh,SizeLow,Links,IdHigh,IdLow;
    }
    private sealed class Pin {
      public SafeFileHandle Handle; public string Final, Identity, Hash;
      public bool Directory; public long Size;
    }
    private readonly List<Pin> held=new List<Pin>();
    private readonly string root,drive,volume;
    private bool ready,closed,refusalReadAttempted,resultNotFound; private IntPtr observedProcess; private uint observedPid;
    private string channelFinal,channelDos,channelRun,channelNonce,resultKind;
    private Pin channelDirectory,profileDirectory; private SafeFileHandle ackStaging;
    private readonly Dictionary<string,Pin> witnesses=new Dictionary<string,Pin>(StringComparer.Ordinal);
    // Uncertain custody must remain rooted in the caller; even admission failure
    // retains acquired handles until disposable runner containment, no auto-retry.
    private RegistryProofPins(string rootPath) {
      root=rootPath; drive=Path.GetPathRoot(root);
      if(drive==null||drive.Length!=3||GetDriveTypeW(drive)!=DRIVE_FIXED)throw Refuse();
      volume=Volume(drive);
    }
    static Exception Refuse(){return new InvalidOperationException("Registry proof file custody refused.");}
    static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
    static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
    static string Volume(string d){
      var b=new StringBuilder(128); if(!GetVolumeNameForVolumeMountPointW(d,b,(uint)b.Capacity))throw Refuse();
      var s=b.ToString();if(!s.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)||!s.EndsWith("\\"))throw Refuse();
      return s;
    }
    static string Final(SafeFileHandle h){
      var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,VOLUME_GUID);
      if(n==0||n>=b.Capacity)throw Refuse();return b.ToString();
    }
    static string Identity(SafeFileHandle h,bool directory){
      var tags=new byte[8];var id=new byte[24];
      if(!GetFileInformationByHandleEx(h,9,tags,(uint)tags.Length)||
         !GetFileInformationByHandleEx(h,18,id,(uint)id.Length))throw Refuse();
      uint attributes=BitConverter.ToUInt32(tags,0);
      if((attributes&ATTR_REPARSE)!=0||((attributes&ATTR_DIRECTORY)!=0)!=directory)throw Refuse();
      bool nonzero=false;for(int i=8;i<id.Length;i++)if(id[i]!=0)nonzero=true;if(!nonzero)throw Refuse();
      if(!directory){LegacyInfo info;if(!GetFileInformationByHandle(h,out info)||info.Links!=1)throw Refuse();}
      return Hex(id);
    }
    static string Digest(SafeFileHandle h,long expected){
      long size,at;
      if(expected<=0||expected>536870912||!GetFileSizeEx(h,out size)||size!=expected||
         !SetFilePointerEx(h,0,out at,FILE_BEGIN)||at!=0)throw Refuse();
      var b=new byte[65536]; long count=0;
      using(var sha=SHA256.Create()){
        while(count<expected){
          uint n=(uint)Math.Min(b.Length,expected-count),got;
          if(!ReadFile(h,b,n,out got,IntPtr.Zero)||got==0||got>n)throw Refuse();
          sha.TransformBlock(b,0,(int)got,b,0);count+=got;
        }
        uint extra;if(!ReadFile(h,b,1,out extra,IntPtr.Zero)||extra!=0)throw Refuse();
        sha.TransformFinalBlock(new byte[0],0,0);
        if(!GetFileSizeEx(h,out size)||size!=expected)throw Refuse();
        return Hex(sha.Hash);
      }
    }
    Pin Open(string name,bool directory,long size,string expectedHash,uint sharing=SHARE_READ){
      // Allocate and retain before any validation; never lose a successful handle.
      var x=new Pin{Directory=directory,Size=size,Hash=expectedHash};
      held.Add(x);
      x.Handle=CreateFileW(name,directory?READ_ATTRIBUTES:GENERIC_READ,sharing,IntPtr.Zero,OPEN_EXISTING,
       OPEN_REPARSE|(directory?BACKUP_SEMANTICS:0),IntPtr.Zero);
      if(x.Handle==null||x.Handle.IsInvalid)throw Refuse();
      x.Identity=Identity(x.Handle,directory);x.Final=Final(x.Handle);
      if(!Eq(x.Final,name))throw Refuse();
      if(!directory&&(expectedHash==null||expectedHash.Length!=64||Digest(x.Handle,size)!=expectedHash))throw Refuse();
      if(Identity(x.Handle,directory)!=x.Identity)throw Refuse();
      return x;
    }
    // Keep the set rooted even if admission throws. Only a verified normal close
    // can drive ReleaseAfterNormalClose; disposable job timeout is nonpassing.
    static RegistryProofPins active;
    public static RegistryProofPins Admit(string root,long exeSize,string exeHash,long asarSize,string asarHash,long helperSize,string helperHash){
      if(active!=null||String.IsNullOrEmpty(root)||root.Length>1024||root.IndexOf('/')>=0||
       !Eq(Path.GetFullPath(root),root)||root.Length<4||root[1]!=':'||root[2]!='\\'||root.EndsWith("\\"))throw Refuse();
      var p=new RegistryProofPins(root);active=p;
      string path=p.volume;
      p.Open(path,true,0,null);
      foreach(var part in root.Substring(3).Split('\\')){
        if(part.Length==0||part.EndsWith(".")||part.EndsWith(" "))throw Refuse();
        if(!path.EndsWith("\\"))path+="\\";path+=part;p.Open(path,true,0,null);
      }
      string resources=path+"\\resources";
      p.Open(resources,true,0,null);
      p.Open(path+"\\Diagnostic Hub.exe",false,exeSize,exeHash);
      p.Open(resources+"\\app.asar",false,asarSize,asarHash);
      p.Open(resources+"\\windows-setup-registry.exe",false,helperSize,helperHash);
      p.ready=true;p.Recheck();return p;
    }
    // Dedicated private channel: permit profile/file creation, deny directory rename/delete.
    public void AdmitChannel(string run,string nonce){
      if(!ready||closed||active!=this||channelFinal!=null||
        !System.Text.RegularExpressions.Regex.IsMatch(run??"",@"\A[1-9][0-9]{0,20}\z")||
        !System.Text.RegularExpressions.Regex.IsMatch(nonce??"",@"\A[a-f0-9]{32}\z"))throw Refuse();
      string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
      string candidate=Path.Combine(local,"HubRegistryProof-"+run+"-"+nonce);
      if(!Eq(Path.GetFullPath(candidate),candidate)||!Eq(Path.GetPathRoot(candidate),drive))throw Refuse();
      string path=volume;
      Open(path,true,0,null,SHARE_READ|SHARE_WRITE);
      foreach(var part in candidate.Substring(3).Split('\\')){
        if(part.Length==0||part.EndsWith(".")||part.EndsWith(" "))throw Refuse();
        if(!path.EndsWith("\\"))path+="\\";path+=part;Open(path,true,0,null,SHARE_READ|SHARE_WRITE);
      }
      channelDirectory=held[held.Count-1];
      profileDirectory=Open(path+"\\profile",true,0,null,SHARE_READ|SHARE_WRITE);
      channelFinal=path;channelDos=candidate;channelRun=run;channelNonce=nonce;
      Recheck();
    }
    private void CheckChannel(){
      if(!ready||closed||active!=this||channelFinal==null||!Eq(Volume(drive),volume))throw Refuse();
      foreach(var x in new[]{channelDirectory,profileDirectory}){
        if(x==null||x.Handle==null||x.Handle.IsInvalid||x.Handle.IsClosed||Identity(x.Handle,true)!=x.Identity||!Eq(Final(x.Handle),x.Final))throw Refuse();
      }
    }
    // Bounded, exact private witness. Initial missing/sharing is observation-only
    // polling; any acquired handle is retained and its identity checked before
    // and after exact read. No arbitrary path or result contents escape.
    public bool ReadWitness(string leaf,uint pid){
      if(!ready||closed||active!=this||channelFinal==null||pid==0||
        (leaf!="ready.txt"&&leaf!="result.txt"))throw Refuse();
      if(leaf=="result.txt")resultNotFound=false;
      string phase=leaf=="ready.txt"?"ready":(resultKind??"rolled-back");
      string wanted="HUB_REGISTRY_PROOF_V1 "+phase+" "+channelRun+" "+channelNonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture);
      var expected=Encoding.ASCII.GetBytes(wanted);
      if(expected.Length>256)throw Refuse();
      string digest;using(var sha=SHA256.Create()){digest=Hex(sha.ComputeHash(expected));}
      Pin seen;
      if(witnesses.TryGetValue(leaf,out seen)){
        if(seen.Hash!=digest||seen.Size!=expected.Length)throw Refuse();
        Recheck();return true;
      }
      CheckChannel();
      string name=channelFinal+"\\"+leaf;
      var x=new Pin{Directory=false,Size=expected.Length,Hash=digest};
      held.Add(x); // preallocate/root the slot before acquisition
      x.Handle=CreateFileW(name,GENERIC_READ,SHARE_READ,IntPtr.Zero,OPEN_EXISTING,OPEN_REPARSE,IntPtr.Zero);
      if(x.Handle==null||x.Handle.IsInvalid){
        int error=Marshal.GetLastWin32Error();if(x.Handle!=null)x.Handle.Dispose();
        held.RemoveAt(held.Count-1); // invalid output only, no acquired handle
        if(leaf=="result.txt"&&error==2)resultNotFound=true;
        if(error==2||error==3||error==32)return false;throw Refuse();
      }
      x.Identity=Identity(x.Handle,false);x.Final=Final(x.Handle);
      if(leaf=="result.txt"&&resultKind==null){
        // Both exact result bodies bind the same run/nonce/PID. No prefix matching or unknown bytes.
        long actual;
        if(!Eq(x.Final,name)||!GetFileSizeEx(x.Handle,out actual)||actual<1||actual>256)throw Refuse();
        string observedDigest=Digest(x.Handle,actual);
        string observedKind=ClassifyResultDigest(actual,observedDigest,channelRun,channelNonce,pid);
        if(observedKind==null)throw Refuse();
        phase=observedKind;digest=observedDigest;x.Size=actual;x.Hash=digest;
      }
      if(!Eq(x.Final,name)||Digest(x.Handle,x.Size)!=digest||Identity(x.Handle,false)!=x.Identity)throw Refuse();
      witnesses.Add(leaf,x);Recheck();
      if(leaf=="result.txt")resultKind=phase;
      return true;
    }
    private static string ClassifyResultDigest(long size,string digest,string run,string nonce,uint pid){
      string selected=null;
      foreach(string candidate in new[]{"rolled-back","parent-rollback"}){
        var bytes=Encoding.ASCII.GetBytes("HUB_REGISTRY_PROOF_V1 "+candidate+" "+run+" "+nonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture));
        if(bytes.Length!=size)continue;
        string hash;using(var sha=SHA256.Create()){hash=Hex(sha.ComputeHash(bytes));}
        if(hash==digest){if(selected!=null)throw Refuse();selected=candidate;}
      }
      return selected;
    }
    public static void ResultBranchSelfTest(){
      const string run="123",nonce="0123456789abcdef0123456789abcdef";const uint pid=1234;
      foreach(string candidate in new[]{"rolled-back","parent-rollback"}){
        var bytes=Encoding.ASCII.GetBytes("HUB_REGISTRY_PROOF_V1 "+candidate+" "+run+" "+nonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture));
        string digest;using(var sha=SHA256.Create()){digest=Hex(sha.ComputeHash(bytes));}
        if(ClassifyResultDigest(bytes.Length,digest,run,nonce,pid)!=candidate||
           ClassifyResultDigest(bytes.Length+1,digest,run,nonce,pid)!=null||
           ClassifyResultDigest(bytes.Length,digest,"124",nonce,pid)!=null||
           ClassifyResultDigest(bytes.Length,digest,run,"1123456789abcdef0123456789abcdef",pid)!=null||
           ClassifyResultDigest(bytes.Length,digest,run,nonce,pid+1)!=null)throw Refuse();
      }
      var foreign=Encoding.ASCII.GetBytes("HUB_REGISTRY_PROOF_V1 parent-rollbackx "+run+" "+nonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture));
      string foreignDigest;using(var sha=SHA256.Create()){foreignDigest=Hex(sha.ComputeHash(foreign));}
      if(ClassifyResultDigest(foreign.Length,foreignDigest,run,nonce,pid)!=null)throw Refuse();
    }
    public string ResultKind(){
      if(!ready||closed||active!=this||!witnesses.ContainsKey("result.txt")||
         (resultKind!="rolled-back"&&resultKind!="parent-rollback"))throw Refuse();
      return resultKind;
    }
    private static readonly string[] RefusalPhases={"helper-admission","helper-prepin","helper-transport","helper-postpin","native-refused","native-read-refused","native-txn-refused","native-uncertain","native-ou-size-api","native-pu-size-api","native-ou-size-len","native-pu-size-len","native-ou-read-api","native-pu-read-api","native-ou-read-len","native-pu-read-len","native-oe-read-api","native-pe-read-api","native-oe-read-len","native-pe-read-len","native-ou-meta-len","native-pu-meta-len","native-ou-sid-range","native-pu-sid-range","native-ou-sid-valid","native-pu-sid-valid","native-ou-sid-size","native-pu-sid-size","native-own-token-open","native-par-token-open","native-sid-not-equal","native-own-elevated","native-par-elevated","native-own-token-close","native-par-token-close","native-pp-alive","native-pp-snapshot","native-pp-first","native-pp-relation","native-pp-enum","native-pp-image","native-pp-late","native-other"};
    private static string ClassifyRefusalDigest(long size,string digest,string run,string nonce,uint pid){
      string phase=null;
      foreach(string candidate in RefusalPhases){
        string body="HUB_REGISTRY_PROOF_V1 refusal-"+candidate+" "+run+" "+nonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture);
        var expected=Encoding.ASCII.GetBytes(body);
        if(expected.Length!=size)continue;
        string hash;using(var sha=SHA256.Create()){hash=Hex(sha.ComputeHash(expected));}
        if(digest==hash){if(phase!=null)throw Refuse();phase=candidate;}
      }
      return phase;
    }
    public static void RefusalSelfTest(){
      const string run="123",nonce="0123456789abcdef0123456789abcdef";const uint pid=1234;
      foreach(string candidate in RefusalPhases){
        var bytes=Encoding.ASCII.GetBytes("HUB_REGISTRY_PROOF_V1 refusal-"+candidate+" "+run+" "+nonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture));
        string digest;using(var sha=SHA256.Create()){digest=Hex(sha.ComputeHash(bytes));}
        if(ClassifyRefusalDigest(bytes.Length,digest,run,nonce,pid)!=candidate||
           ClassifyRefusalDigest(bytes.Length+1,digest,run,nonce,pid)!=null||
           ClassifyRefusalDigest(bytes.Length,digest,"124",nonce,pid)!=null||
           ClassifyRefusalDigest(bytes.Length,digest,run,"1123456789abcdef0123456789abcdef",pid)!=null||
           ClassifyRefusalDigest(bytes.Length,digest,run,nonce,pid+1)!=null)throw Refuse();
      }
      var foreign=Encoding.ASCII.GetBytes("HUB_REGISTRY_PROOF_V1 refusal-unknown "+run+" "+nonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture));
      string foreignDigest;using(var sha=SHA256.Create()){foreignDigest=Hex(sha.ComputeHash(foreign));}
      if(ClassifyRefusalDigest(foreign.Length,foreignDigest,run,nonce,pid)!=null)throw Refuse();
    }
    // Nonqualifying, one-shot finite refusal read. Only after the exact observed app normally exited
    // and its caller proved both stream EOFs. The committed marker and data remain held on refusal.
    public string ReadRefusal(IntPtr process,uint pid){
      uint code;
      if(observedPid==0||observedPid!=pid||observedProcess!=process||GetProcessId(process)!=pid||
         WaitForSingleObject(process,0)!=0||!GetExitCodeProcess(process,out code)||code!=0||
         !witnesses.ContainsKey("ready.txt")||!witnesses.ContainsKey("ack.txt")||
         witnesses.ContainsKey("result.txt")||witnesses.ContainsKey("refusal.pending")||refusalReadAttempted||!resultNotFound)throw Refuse();
      refusalReadAttempted=true;
      CheckChannel();
      string markerName=channelFinal+"\\refusal.complete";
      var marker=new Pin{Directory=true};held.Add(marker);
      marker.Handle=CreateFileW(markerName,READ_ATTRIBUTES,SHARE_READ|SHARE_WRITE,IntPtr.Zero,OPEN_EXISTING,OPEN_REPARSE|BACKUP_SEMANTICS,IntPtr.Zero);
      if(marker.Handle==null||marker.Handle.IsInvalid){
        int error=Marshal.GetLastWin32Error();if(marker.Handle!=null)marker.Handle.Dispose();
        held.RemoveAt(held.Count-1);
        if(error==2||error==3||error==32)return "none";throw Refuse();
      }
      marker.Identity=Identity(marker.Handle,true);marker.Final=Final(marker.Handle);
      if(!Eq(marker.Final,markerName))throw Refuse();
      using(var entries=Directory.EnumerateFileSystemEntries(marker.Final).GetEnumerator()){if(entries.MoveNext())throw Refuse();}
      string dataName=channelFinal+"\\refusal.pending";
      var data=new Pin{Directory=false};held.Add(data);
      data.Handle=CreateFileW(dataName,GENERIC_READ,SHARE_READ,IntPtr.Zero,OPEN_EXISTING,OPEN_REPARSE,IntPtr.Zero);
      if(data.Handle==null||data.Handle.IsInvalid)throw Refuse();
      data.Identity=Identity(data.Handle,false);data.Final=Final(data.Handle);
      long size;
      if(!Eq(data.Final,dataName)||!GetFileSizeEx(data.Handle,out size)||size<1||size>256)throw Refuse();
      string digest=Digest(data.Handle,size);
      string phase=ClassifyRefusalDigest(size,digest,channelRun,channelNonce,pid);
      if(phase==null||Identity(data.Handle,false)!=data.Identity||Identity(marker.Handle,true)!=marker.Identity)throw Refuse();
      data.Size=size;data.Hash=digest;witnesses.Add("refusal.pending",data);Recheck();
      // The original result observation was exactly NAME_NOT_FOUND; require it again
      // after holding both diagnostic objects. An acquired contradictory result is retained.
      var conflict=new Pin{Directory=false};held.Add(conflict);
      conflict.Handle=CreateFileW(channelFinal+"\\result.txt",GENERIC_READ,SHARE_READ,IntPtr.Zero,OPEN_EXISTING,OPEN_REPARSE,IntPtr.Zero);
      if(conflict.Handle!=null&&!conflict.Handle.IsInvalid)throw Refuse();
      int conflictError=Marshal.GetLastWin32Error();
      if(conflict.Handle!=null)conflict.Handle.Dispose();held.RemoveAt(held.Count-1);
      if(conflictError!=2)throw Refuse();
      Recheck();return phase;
    }
    // Create closed staging file first; same-directory File.Move does not overwrite
    // final ack. Rebind the final file to exact staged identity + bytes and pin.
    public void PublishAck(uint pid){
      if(observedPid!=pid||pid==0||ackStaging!=null||witnesses.ContainsKey("ack.txt")||!witnesses.ContainsKey("ready.txt"))throw Refuse();
      CheckChannel();
      string body="HUB_REGISTRY_PROOF_V1 ack "+channelRun+" "+channelNonce+" "+pid.ToString(System.Globalization.CultureInfo.InvariantCulture);
      var bytes=Encoding.ASCII.GetBytes(body);if(bytes.Length>256)throw Refuse();
      string hash;using(var sha=SHA256.Create()){hash=Hex(sha.ComputeHash(bytes));}
      string stageName=channelFinal+"\\ack.pending",finalName=channelFinal+"\\ack.txt";
      ackStaging=CreateFileW(stageName,GENERIC_READ|GENERIC_WRITE,0,IntPtr.Zero,CREATE_NEW,OPEN_REPARSE,IntPtr.Zero);
      if(ackStaging==null||ackStaging.IsInvalid)throw Refuse();
      string identity=Identity(ackStaging,false);
      if(!Eq(Final(ackStaging),stageName))throw Refuse();
      uint written;if(!WriteFile(ackStaging,bytes,(uint)bytes.Length,out written,IntPtr.Zero)||written!=bytes.Length||
        !FlushFileBuffers(ackStaging)||Digest(ackStaging,bytes.Length)!=hash||Identity(ackStaging,false)!=identity)throw Refuse();
      if(!CloseHandle(ackStaging.DangerousGetHandle()))throw Refuse();
      ackStaging.SetHandleAsInvalid();
      CheckChannel();
      File.Move(Path.Combine(channelDos,"ack.pending"),Path.Combine(channelDos,"ack.txt"));
      Pin final=Open(finalName,false,bytes.Length,hash);
      if(final.Identity!=identity)throw Refuse();
      witnesses.Add("ack.txt",final);CheckChannel();
    }
    public void Recheck(){
      if(!ready||closed||active!=this||!Eq(Volume(drive),volume))throw Refuse();
      foreach(var x in held){
        if(x.Handle==null||x.Handle.IsInvalid||x.Handle.IsClosed||
          Identity(x.Handle,x.Directory)!=x.Identity||!Eq(Final(x.Handle),x.Final))throw Refuse();
        if(!x.Directory&&Digest(x.Handle,x.Size)!=x.Hash)throw Refuse();
      }
    }
    // Caller supplies Process.Handle of exact owned direct child, before proof ack.
    // Mapping identity beyond the parent image path is a separate requirement.
    public void ObserveLiveParent(IntPtr process,uint expectedPid){
      if(observedPid!=0||expectedPid==0||GetProcessId(process)!=expectedPid||WaitForSingleObject(process,0)!=0x102)throw Refuse();
      var name=new StringBuilder(32768);uint n=(uint)name.Capacity;
      if(!QueryFullProcessImageNameW(process,0,name,ref n)||n==0||n>=name.Capacity||
       !Eq(name.ToString(),root+"\\Diagnostic Hub.exe"))throw Refuse();
      Recheck();
      if(GetProcessId(process)!=expectedPid||WaitForSingleObject(process,0)!=0x102)throw Refuse();
      observedProcess=process;observedPid=expectedPid;
    }
    // Invoke only after controller independently proves exact process closure and
    // no lingering helper/other stream via its ordinary-custody state machine.
    // This API itself cannot attest child closure; keep it private in final driver.
    public void ReleaseAfterNormalClose(IntPtr process,uint pid){
      uint code;
      if(observedPid==0||observedPid!=pid||observedProcess!=process||GetProcessId(process)!=pid||
       WaitForSingleObject(process,0)!=0||!GetExitCodeProcess(process,out code)||code!=0)throw Refuse();
      Recheck();
      foreach(var x in held){
        if(!CloseHandle(x.Handle.DangerousGetHandle()))throw Refuse();
        x.Handle.SetHandleAsInvalid();
      }
      closed=true;active=null;
    }
}

public sealed class RegistryProofPipe {
  private readonly Task<string> completed;
  private readonly object gate=new object();
  private int count;private byte first,second;private bool overflow,finished;
  public RegistryProofPipe(Stream stream) { completed=Read(stream); }
  private async Task<string> Read(Stream stream) {
    var b=new byte[32];
    try {
      for(;;){
        int n=await stream.ReadAsync(b,0,b.Length).ConfigureAwait(false);
        if(n==0)break;
        if(n<0||n>b.Length)return "uncertain";
        lock(gate){
          for(int i=0;i<n;i++){
            if(count==0)first=b[i]; else if(count==1)second=b[i]; else overflow=true;
            if(count<3)count++;
          }
        }
      }
    } catch { return "uncertain"; }
    finally{lock(gate){finished=true;}}
    lock(gate){
      if(count==0)return "empty";
      if(!overflow&&count==2&&first==13&&second==10)return "startup-crlf";
      return "other";
    }
  }
  // A bounded observation before ACK; only the final whole-stream classification can qualify.
  public bool ObserveExactCrLfWhileOpen(){lock(gate){return !finished&&!overflow&&count==2&&first==13&&second==10;}}
  public bool IsComplete{get{return completed.IsCompleted;}}
  public string Result(){if(!completed.IsCompleted)throw new InvalidOperationException("Pipe incomplete.");return completed.GetAwaiter().GetResult();}
  public static bool NormalEofResult(string value){return value=="empty"||value=="startup-crlf"||value=="other";}
  private sealed class BrokenRefusalStream : MemoryStream {
    public override Task<int> ReadAsync(byte[] buffer,int offset,int count,System.Threading.CancellationToken cancellationToken){
      return Task.FromException<int>(new IOException("Inert refusal EOF exercise."));
    }
  }
  private sealed class PausedPrefixStream : MemoryStream {
    private readonly byte[] prefix,tail;
    private readonly TaskCompletionSource<bool> proceed=new TaskCompletionSource<bool>();
    private int reads;
    public PausedPrefixStream(byte[] prefix,byte[] tail){this.prefix=prefix;this.tail=tail;}
    public void Proceed(){proceed.SetResult(true);}
    public override async Task<int> ReadAsync(byte[] buffer,int offset,int count,System.Threading.CancellationToken cancellationToken){
      int read=reads++;
      if(read==0){Array.Copy(prefix,0,buffer,offset,prefix.Length);return prefix.Length;}
      if(read==1){
        await proceed.Task.ConfigureAwait(false);
        Array.Copy(tail,0,buffer,offset,tail.Length);return tail.Length;
      }
      return 0;
    }
  }
  public static void PreAckCrLfSelfTest(){
    using(var stream=new PausedPrefixStream(new byte[]{13,10},new byte[0])){
      var pipe=new RegistryProofPipe(stream);
      if(!pipe.ObserveExactCrLfWhileOpen())throw new InvalidOperationException("Pre-ACK sample");
      stream.Proceed();pipe.completed.GetAwaiter().GetResult();
      if(pipe.ObserveExactCrLfWhileOpen()||pipe.Result()!="startup-crlf")throw new InvalidOperationException("Whole EOF");
    }
    using(var stream=new PausedPrefixStream(new byte[]{13,10},new byte[]{65})){
      var pipe=new RegistryProofPipe(stream);
      if(!pipe.ObserveExactCrLfWhileOpen())throw new InvalidOperationException("Pre-ACK sample with later extra");
      stream.Proceed();pipe.completed.GetAwaiter().GetResult();
      if(pipe.Result()!="other")throw new InvalidOperationException("Late extra");
    }
    using(var stream=new PausedPrefixStream(new byte[]{13},new byte[]{10})){
      var pipe=new RegistryProofPipe(stream);
      if(pipe.ObserveExactCrLfWhileOpen())throw new InvalidOperationException("Incomplete early sample");
      stream.Proceed();pipe.completed.GetAwaiter().GetResult();
      if(pipe.Result()!="startup-crlf")throw new InvalidOperationException("Late pair");
    }
  }
  public static void RefusalEofSelfTest(){
    foreach(var sample in new[]{new byte[0],new byte[]{13,10},new byte[]{65}}){
      using(var stream=new MemoryStream(sample)){
        var pipe=new RegistryProofPipe(stream);pipe.completed.GetAwaiter().GetResult();
        if(!pipe.IsComplete||!NormalEofResult(pipe.Result()))throw new InvalidOperationException("Ordinary EOF.");
      }
    }
    using(var broken=new BrokenRefusalStream()){
      var pipe=new RegistryProofPipe(broken);pipe.completed.GetAwaiter().GetResult();
      if(!pipe.IsComplete||pipe.Result()!="uncertain"||NormalEofResult(pipe.Result()))throw new InvalidOperationException("Fault is not EOF.");
    }
    if(NormalEofResult(null)||NormalEofResult("unknown"))throw new InvalidOperationException("Unknown EOF.");
  }
}

public sealed class RegistryProofDriverLine {
  private readonly object gate=new object();
  private readonly List<byte> bytes=new List<byte>();
  private bool bad,eof,line;private string marker="none";
  private static readonly HashSet<string> Phases=new HashSet<string>(StringComparer.Ordinal){
    "admission","pins","launch","ready","parent","ack","closure","result","output","result-read","result-refusal-read","result-unobserved","result-streams","result-release","result-refusal-helper-admission","result-refusal-helper-prepin","result-refusal-helper-transport","result-refusal-helper-postpin","result-refusal-native-refused","result-refusal-native-read-refused","result-refusal-native-txn-refused","result-refusal-native-uncertain","result-refusal-native-ou-size-api","result-refusal-native-pu-size-api","result-refusal-native-ou-size-len","result-refusal-native-pu-size-len","result-refusal-native-ou-read-api","result-refusal-native-pu-read-api","result-refusal-native-ou-read-len","result-refusal-native-pu-read-len","result-refusal-native-oe-read-api","result-refusal-native-pe-read-api","result-refusal-native-oe-read-len","result-refusal-native-pe-read-len","result-refusal-native-ou-meta-len","result-refusal-native-pu-meta-len","result-refusal-native-ou-sid-range","result-refusal-native-pu-sid-range","result-refusal-native-ou-sid-valid","result-refusal-native-pu-sid-valid","result-refusal-native-ou-sid-size","result-refusal-native-pu-sid-size","result-refusal-native-own-token-open","result-refusal-native-par-token-open","result-refusal-native-sid-not-equal","result-refusal-native-own-elevated","result-refusal-native-par-elevated","result-refusal-native-own-token-close","result-refusal-native-par-token-close","result-refusal-native-pp-alive","result-refusal-native-pp-snapshot","result-refusal-native-pp-first","result-refusal-native-pp-relation","result-refusal-native-pp-enum","result-refusal-native-pp-image","result-refusal-native-pp-late","result-refusal-native-other","result-refusal-streams"
  };
  private static string Classify(string text){
    if(text=="HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true installerExecuted=false releaseAcceptance=false")return "pass";
    if(text=="HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true missingParentRollback=true installerExecuted=false releaseAcceptance=false")return "pass-parent-rollback";
    if(text=="HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true preAckExactCrLf=true installerExecuted=false releaseAcceptance=false")return "pass-crlf-existing";
    if(text=="HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true missingParentRollback=true preAckExactCrLf=true installerExecuted=false releaseAcceptance=false")return "pass-crlf-missing";
    if(text=="HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase=startup-crlf proofReceipt=yes normalClosure=yes branch=missing-parent")return "startup-crlf-missing";
    if(text=="HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase=startup-crlf proofReceipt=yes normalClosure=yes branch=existing-parent")return "startup-crlf-existing";
    const string prefix="HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase=";
    if(text.StartsWith(prefix,StringComparison.Ordinal)){
      string phase=text.Substring(prefix.Length);if(Phases.Contains(phase))return "refused-"+phase;
    }
    return "unknown";
  }
  public void Add(byte[] input,int count){
    lock(gate){
      if(eof||count<0||count>input.Length){bad=true;return;}
      for(int i=0;i<count;i++){
        byte b=input[i];
        if(bad)continue;
        if(line||bytes.Count>=512||b>127||(b<32&&b!=13&&b!=10)){bad=true;continue;}
        bytes.Add(b);
        if(b==10){
          line=true;int n=bytes.Count-1;if(n>0&&bytes[n-1]==13)n--;
          for(int j=0;j<n;j++)if(bytes[j]<32){bad=true;break;}
          if(!bad){marker=Classify(Encoding.ASCII.GetString(bytes.ToArray(),0,n));if(marker=="unknown")bad=true;}
        }
      }
    }
  }
  public void Finish(bool normalEof){lock(gate){if(eof||!normalEof)bad=true;eof=true;}}
  public string ObservedRefusal(){
    lock(gate){return !eof&&!bad&&line&&marker.StartsWith("refused-",StringComparison.Ordinal)?marker:"none";}
  }
  public string Final(){
    lock(gate){if(!eof||bad)return "unknown";if(bytes.Count==0)return "empty";return line?marker:"unknown";}
  }
  public static void SelfTest(){
    var a=new RegistryProofDriverLine();var pass=Encoding.ASCII.GetBytes("HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true installerExecuted=false releaseAcceptance=false\r\n");
    a.Add(pass,pass.Length);if(a.Final()!="unknown"||a.ObservedRefusal()!="none")throw new InvalidOperationException("Early pass");
    a.Finish(true);if(a.Final()!="pass")throw new InvalidOperationException("Pass");
    var branch=new RegistryProofDriverLine();var branchPass=Encoding.ASCII.GetBytes("HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true missingParentRollback=true installerExecuted=false releaseAcceptance=false\n");
    branch.Add(branchPass,branchPass.Length);if(branch.Final()!="unknown"||branch.ObservedRefusal()!="none")throw new InvalidOperationException("Branch early pass");
    branch.Finish(true);if(branch.Final()!="pass-parent-rollback"||branch.ObservedRefusal()!="none")throw new InvalidOperationException("Branch final");
    var brokenBranch=new RegistryProofDriverLine();brokenBranch.Add(branchPass,branchPass.Length);brokenBranch.Add(new byte[]{65},1);
    brokenBranch.Finish(true);if(brokenBranch.Final()!="unknown")throw new InvalidOperationException("Branch extra");
    foreach(string branchKind in new[]{"existing","missing"}){
      var accepted=new RegistryProofDriverLine();
      string text=branchKind=="missing"?"HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true missingParentRollback=true preAckExactCrLf=true installerExecuted=false releaseAcceptance=false":"HUB_REGISTRY_ROLLBACK_ACTUAL_PASS registryRollbackOnly=true preAckExactCrLf=true installerExecuted=false releaseAcceptance=false";
      var bytes=Encoding.ASCII.GetBytes(text+"\n");
      accepted.Add(bytes,bytes.Length);if(accepted.Final()!="unknown"||accepted.ObservedRefusal()!="none")throw new InvalidOperationException("Accommodated early");
      accepted.Finish(true);if(accepted.Final()!="pass-crlf-"+branchKind||accepted.ObservedRefusal()!="none")throw new InvalidOperationException("Accommodated final");
    }
    var b=new RegistryProofDriverLine();var no=Encoding.ASCII.GetBytes("HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase=ready\n");
    b.Add(no,no.Length);if(b.ObservedRefusal()!="refused-ready"||b.Final()!="unknown")throw new InvalidOperationException("Interim");
    b.Add(new byte[]{65},1);b.Finish(true);if(b.Final()!="unknown"||b.ObservedRefusal()!="none")throw new InvalidOperationException("Extra");
    var afterEof=new RegistryProofDriverLine();afterEof.Add(no,no.Length);afterEof.Finish(true);if(afterEof.ObservedRefusal()!="none"||afterEof.Final()!="refused-ready")throw new InvalidOperationException("Refusal after EOF");
    var c=new RegistryProofDriverLine();c.Add(pass,pass.Length);c.Finish(false);if(c.Final()!="unknown")throw new InvalidOperationException("Uncertain");
    var d=new RegistryProofDriverLine();d.Finish(true);if(d.Final()!="empty")throw new InvalidOperationException("Empty");
    foreach(string branchKind in new[]{"missing","existing"}){
      var sample=new RegistryProofDriverLine();
      var crlf=Encoding.ASCII.GetBytes("HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase=startup-crlf proofReceipt=yes normalClosure=yes branch="+branchKind+"-parent\n");
      sample.Add(crlf,crlf.Length);if(sample.ObservedRefusal()!="none"||sample.Final()!="unknown")throw new InvalidOperationException("CRLF");
      sample.Finish(true);if(sample.ObservedRefusal()!="none"||sample.Final()!="startup-crlf-"+branchKind)throw new InvalidOperationException("CRLF final");
    }
    foreach(string phase in new[]{"result-read","result-refusal-read","result-unobserved","result-streams","result-release","result-refusal-helper-admission","result-refusal-helper-prepin","result-refusal-helper-transport","result-refusal-helper-postpin","result-refusal-native-refused","result-refusal-native-read-refused","result-refusal-native-txn-refused","result-refusal-native-uncertain","result-refusal-native-ou-size-api","result-refusal-native-pu-size-api","result-refusal-native-ou-size-len","result-refusal-native-pu-size-len","result-refusal-native-ou-read-api","result-refusal-native-pu-read-api","result-refusal-native-ou-read-len","result-refusal-native-pu-read-len","result-refusal-native-oe-read-api","result-refusal-native-pe-read-api","result-refusal-native-oe-read-len","result-refusal-native-pe-read-len","result-refusal-native-ou-meta-len","result-refusal-native-pu-meta-len","result-refusal-native-ou-sid-range","result-refusal-native-pu-sid-range","result-refusal-native-ou-sid-valid","result-refusal-native-pu-sid-valid","result-refusal-native-ou-sid-size","result-refusal-native-pu-sid-size","result-refusal-native-own-token-open","result-refusal-native-par-token-open","result-refusal-native-sid-not-equal","result-refusal-native-own-elevated","result-refusal-native-par-elevated","result-refusal-native-own-token-close","result-refusal-native-par-token-close","result-refusal-native-pp-alive","result-refusal-native-pp-snapshot","result-refusal-native-pp-first","result-refusal-native-pp-relation","result-refusal-native-pp-enum","result-refusal-native-pp-image","result-refusal-native-pp-late","result-refusal-native-other","result-refusal-streams"}){
      var sample=new RegistryProofDriverLine();var raw=Encoding.ASCII.GetBytes("HUB_REGISTRY_ROLLBACK_ACTUAL_REFUSED phase="+phase+"\n");
      sample.Add(raw,raw.Length);if(sample.ObservedRefusal()!="refused-"+phase||sample.Final()!="unknown")throw new InvalidOperationException("Result phase");
      sample.Finish(true);if(sample.ObservedRefusal()!="none"||sample.Final()!="refused-"+phase)throw new InvalidOperationException("Result final");
    }
    var f=new RegistryProofDriverLine();var overflow=new byte[513];for(int i=0;i<overflow.Length;i++)overflow[i]=65;
    f.Add(overflow,overflow.Length);f.Finish(true);if(f.Final()!="unknown")throw new InvalidOperationException("Bound");
  }
}
public sealed class RegistryProofDriverPipe {
  private readonly RegistryProofDriverLine line=new RegistryProofDriverLine();
  private readonly Task completed;
  public RegistryProofDriverPipe(Stream stream){completed=Read(stream);}
  private async Task Read(Stream stream){
    var b=new byte[64];bool normal=false;
    try{for(;;){int n=await stream.ReadAsync(b,0,b.Length).ConfigureAwait(false);if(n==0){normal=true;break;}line.Add(b,n);}}
    finally{line.Finish(normal);}
  }
  public bool IsComplete{get{return completed.IsCompleted;}}
  public string ObservedRefusal(){return line.ObservedRefusal();}
  public string Result(){return completed.IsCompletedSuccessfully?line.Final():"unknown";}
}
