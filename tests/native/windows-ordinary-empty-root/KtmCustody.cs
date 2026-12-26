// New dormant proof-only controller pin set; no process creation, no registry calls.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

public sealed class KtmFixturePins {
    const uint READ_ATTRIBUTES = 0x80, READ_CONTROL=0x20000, DELETE=0x10000, GENERIC_READ = 0x80000000, SHARE_READ = 1, SHARE_WRITE = 2;
    const uint OPEN_EXISTING = 3, OPEN_REPARSE = 0x00200000, BACKUP_SEMANTICS = 0x02000000;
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
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32.dll",ExactSpelling=true)]
    static extern uint GetSecurityInfo(SafeFileHandle h,int objectType,uint securityInfo,out IntPtr owner,out IntPtr group,out IntPtr dacl,IntPtr sacl,out IntPtr descriptor);
    [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint GetSecurityDescriptorLength(IntPtr descriptor);
    [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFileAttributesW(string path);
    [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetFileInformationByHandle(SafeFileHandle h,int kind,[In] byte[] info,uint size);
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
    private readonly string drive,volume;
    private bool ready,closed,captured,retiring;
    private Pin stagePin,driverPin;
    private string stageSecurity,driverSecurity;
    private SecurityIdentifier hostOwner,ordinaryUser;
    // Uncertain custody must remain rooted in the caller; even admission failure
    // retains acquired handles until disposable runner containment, no auto-retry.
    private KtmFixturePins(string rootPath) {
      drive=Path.GetPathRoot(rootPath);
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
    Pin Open(string name,bool directory,long size,string expectedHash,uint sharing=SHARE_READ,bool readControl=false){
      // Allocate and retain before any validation; never lose a successful handle.
      var x=new Pin{Directory=directory,Size=size,Hash=expectedHash};
      held.Add(x);
      x.Handle=CreateFileW(name,(directory?READ_ATTRIBUTES:GENERIC_READ)|(readControl?READ_CONTROL:0),sharing,IntPtr.Zero,OPEN_EXISTING,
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
    static KtmFixturePins active;
    public static KtmFixturePins Admit(string root,string[] names,long[] sizes,string[] hashes){
      if(active!=null||String.IsNullOrEmpty(root)||root.Length>1024||root.IndexOf('/')>=0||
       !Eq(Path.GetFullPath(root),root)||root.Length<4||root[1]!=':'||root[2]!='\\'||root.EndsWith("\\")||
       names==null||sizes==null||hashes==null||names.Length!=sizes.Length||names.Length!=hashes.Length||names.Length!=1)throw Refuse();
      var p=new KtmFixturePins(root);active=p;
      string path=p.volume;p.Open(path,true,0,null);
      var parts=root.Substring(3).Split('\\');
      for(int j=0;j<parts.Length;j++){
        var part=parts[j];
        if(part.Length==0||part.EndsWith(".")||part.EndsWith(" "))throw Refuse();
        if(!path.EndsWith("\\"))path+="\\";path+=part;
        var dir=p.Open(path,true,0,null,SHARE_READ,j==parts.Length-1);
        if(j==parts.Length-1)p.stagePin=dir;
      }
      var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      var allowed=new HashSet<string>(StringComparer.Ordinal){"driver.ps1"};
      for(int i=0;i<names.Length;i++){
        if(!allowed.Contains(names[i])||!seen.Add(names[i])||sizes[i]<1||sizes[i]>1048576)throw Refuse();
        p.driverPin=p.Open(path+"\\"+names[i],false,sizes[i],hashes[i]);
      }
      if(!seen.SetEquals(allowed))throw Refuse();
      p.ready=true;p.Recheck();return p;
    }
    public void AdmitProfile(string profile){
      if(!ready||closed||active!=this||String.IsNullOrEmpty(profile)||profile.Length>1024||profile.IndexOf('/')>=0||
         !Eq(Path.GetFullPath(profile),profile)||!Eq(Path.GetPathRoot(profile),drive)||profile.EndsWith("\\"))throw Refuse();
      string path=volume;
      foreach(var part in profile.Substring(3).Split('\\')){
        if(part.Length==0||part.EndsWith(".")||part.EndsWith(" "))throw Refuse();
        if(!path.EndsWith("\\"))path+="\\";path+=part;
        Open(path,true,0,null,SHARE_READ|SHARE_WRITE);
      }
      Recheck();
    }
    private void RecheckCore(){
      if(!ready||closed||active!=this||!Eq(Volume(drive),volume))throw Refuse();
      foreach(var x in held){
        if(x.Handle==null||x.Handle.IsInvalid||x.Handle.IsClosed||Identity(x.Handle,x.Directory)!=x.Identity||!Eq(Final(x.Handle),x.Final))throw Refuse();
        if(!x.Directory&&Digest(x.Handle,x.Size)!=x.Hash)throw Refuse();
      }
    }
    public void Recheck(){
      if(retiring)throw Refuse();
      RecheckCore();
      if(captured){CheckSecurity(stagePin,stageSecurity);CheckSecurity(driverPin,driverSecurity);}
    }
    static bool Ord(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
    static void Live(ulong until){if(KtmFixtureClock.Now()>=until)throw Refuse();}
    void ExactPin(Pin x){
      if(x==null||x.Handle==null||x.Handle.IsInvalid||x.Handle.IsClosed||
        Identity(x.Handle,x.Directory)!=x.Identity||!Ord(Final(x.Handle),x.Final))throw Refuse();
      if(!x.Directory&&Digest(x.Handle,x.Size)!=x.Hash)throw Refuse();
    }
    string SecurityDigest(Pin p){
      ExactPin(p);
      IntPtr owner,group,dacl,desc;
      uint status=GetSecurityInfo(p.Handle,1,7,out owner,out group,out dacl,IntPtr.Zero,out desc);
      if(status!=0||owner==IntPtr.Zero||group==IntPtr.Zero||dacl==IntPtr.Zero||desc==IntPtr.Zero)throw Refuse();
      try{
        uint n=GetSecurityDescriptorLength(desc);if(n<20||n>4096)throw Refuse();
        byte[] bytes=new byte[n];Marshal.Copy(desc,bytes,0,bytes.Length);
        var sd=new RawSecurityDescriptor(bytes,0);
        var sys=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
        var admin=new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null);
        if(sd.BinaryLength!=bytes.Length||sd.Owner==null||sd.Group==null||sd.Owner.Equals(ordinaryUser)||
          !(sd.Owner.Equals(hostOwner)||(!p.Directory&&sd.Owner.Equals(admin)))||
          (sd.ControlFlags&ControlFlags.DiscretionaryAclPresent)==0||
          ((sd.ControlFlags&ControlFlags.DiscretionaryAclProtected)!=0)!=p.Directory||
          sd.DiscretionaryAcl==null||sd.DiscretionaryAcl.Count!=3)throw Refuse();
        bool h=false,s=false,u=false;
        var flags=p.Directory?(AceFlags.ContainerInherit|AceFlags.ObjectInherit):AceFlags.Inherited;
        foreach(GenericAce item in sd.DiscretionaryAcl){
          var ace=item as CommonAce;
          if(ace==null||ace.IsCallback||ace.AceType!=AceType.AccessAllowed||ace.AceFlags!=flags)throw Refuse();
          if(ace.SecurityIdentifier.Equals(hostOwner)){if(h||ace.AccessMask!=0x1f01ff)throw Refuse();h=true;}
          else if(ace.SecurityIdentifier.Equals(sys)){if(s||ace.AccessMask!=0x1f01ff)throw Refuse();s=true;}
          else if(ace.SecurityIdentifier.Equals(ordinaryUser)){if(u||ace.AccessMask!=0x1200a9)throw Refuse();u=true;}
          else throw Refuse();
        }
        if(!h||!s||!u)throw Refuse();
        ExactPin(p);
        using(var sha=SHA256.Create())return Hex(sha.ComputeHash(bytes));
      }finally{if(LocalFree(desc)!=IntPtr.Zero)throw Refuse();}
    }
    void CheckSecurity(Pin p,string expected){if(expected==null||SecurityDigest(p)!=expected)throw Refuse();}
    public void CaptureExactStageSecurity(string expectedHostOwner,string selectedUser,ulong until){
      Live(until);Recheck();
      if(captured||retiring||stagePin==null||driverPin==null||held.Count<3||
         !Object.ReferenceEquals(held[held.Count-2],stagePin)||!Object.ReferenceEquals(held[held.Count-1],driverPin)||
         !stagePin.Directory||driverPin.Directory||!Ord(driverPin.Final,stagePin.Final+"\\driver.ps1"))throw Refuse();
      hostOwner=new SecurityIdentifier(expectedHostOwner);ordinaryUser=new SecurityIdentifier(selectedUser);
      if(hostOwner.Equals(ordinaryUser)||hostOwner.IsWellKnown(WellKnownSidType.LocalSystemSid)||ordinaryUser.IsWellKnown(WellKnownSidType.LocalSystemSid))throw Refuse();
      stageSecurity=SecurityDigest(stagePin);Live(until);driverSecurity=SecurityDigest(driverPin);Live(until);
      captured=true;Recheck();Live(until);
    }
    void CloseExact(Pin x){
      if(x.Handle==null||x.Handle.IsInvalid||x.Handle.IsClosed||!CloseHandle(x.Handle.DangerousGetHandle()))throw Refuse();
      x.Handle.SetHandleAsInvalid();if(!x.Handle.IsClosed)throw Refuse();
    }
    void ReopenDelete(Pin x,string security,ulong until){
      Live(until);ExactPin(x);CheckSecurity(x,security);Live(until);
      // Original full identity/path/security stay in x while read-only handle retires.
      // Every replacement handle is stored immediately; never delete on unverified identity.
      CloseExact(x);Live(until);
      x.Handle=CreateFileW(x.Final,(x.Directory?READ_ATTRIBUTES:GENERIC_READ)|READ_CONTROL|DELETE,
        x.Directory?(SHARE_READ|SHARE_WRITE):SHARE_READ,IntPtr.Zero,OPEN_EXISTING,
        OPEN_REPARSE|(x.Directory?BACKUP_SEMANTICS:0),IntPtr.Zero);
      Live(until);ExactPin(x);CheckSecurity(x,security);Live(until);
    }
    void Roster(bool driverExpected,ulong until){
      Live(until);ExactPin(stagePin);CheckSecurity(stagePin,stageSecurity);
      using(var it=Directory.EnumerateFileSystemEntries(stagePin.Final).GetEnumerator()){
        if(driverExpected){
          if(!it.MoveNext()||!Ord(it.Current,driverPin.Final)||it.MoveNext())throw Refuse();
        }else if(it.MoveNext())throw Refuse();
      }
      ExactPin(stagePin);CheckSecurity(stagePin,stageSecurity);Live(until);
    }
    static void NamedAbsent(string name,ulong until){
      Live(until);uint a=GetFileAttributesW(name);int err=Marshal.GetLastWin32Error();
      if(a!=0xffffffff||err!=2)throw Refuse();
      Live(until);
    }
    void Disposition(Pin x,string security,ulong until){
      Live(until);ExactPin(x);CheckSecurity(x,security);Live(until);
      // Exact FILE_DISPOSITION_INFO BOOLEAN, normal close; no path-based deletion.
      if(!SetFileInformationByHandle(x.Handle,4,new byte[]{1},1))throw Refuse();
      Live(until);CloseExact(x);Live(until);NamedAbsent(x.Final,until);
      if(!held.Remove(x))throw Refuse();
    }
    public void RetireExactStage(ulong until){
      Live(until);Recheck();
      if(!captured||retiring||held.Count<3||!Object.ReferenceEquals(held[held.Count-2],stagePin)||
         !Object.ReferenceEquals(held[held.Count-1],driverPin))throw Refuse();
      retiring=true;Live(until);
      ReopenDelete(stagePin,stageSecurity,until);
      ReopenDelete(driverPin,driverSecurity,until);
      RecheckCore();Live(until);Roster(true,until);ExactPin(driverPin);CheckSecurity(driverPin,driverSecurity);Live(until);
      Disposition(driverPin,driverSecurity,until);
      RecheckCore();Live(until);Roster(false,until);
      Disposition(stagePin,stageSecurity,until);
      RecheckCore();Live(until);
      // Only original held ancestors remain and no other path is removed.
      for(int i=held.Count-1;i>=0;i--){Live(until);ExactPin(held[i]);CloseExact(held[i]);Live(until);}
      held.Clear();closed=true;active=null;Live(until);
    }
    // Exact child instance is admitted and observed by the outer state machine.
    // Release only after all expected direct children normal exit/EOF and independent proof.
    public void Release(){
      if(captured||retiring)throw Refuse();
      Recheck();
      foreach(var x in held){
        if(!CloseHandle(x.Handle.DangerousGetHandle()))throw Refuse();
        x.Handle.SetHandleAsInvalid();
      }
      closed=true;active=null;
    }
}
public sealed class KtmFixturePipe {
  private readonly Task<string> done;
  public KtmFixturePipe(Stream stream){done=Read(stream);}
  private static readonly HashSet<string> Allowed=new HashSet<string>(StringComparer.Ordinal){
    "before-named-absent","after-named-absent","rollback-named-empty-absent",
    "before-present","after-present","rollback-present","rollback-refused",
    "driver-named-empty-rollback","driver-refused"};
  private static async Task<string> Read(Stream stream){
    var b=new byte[64];var data=new List<byte>();bool overflow=false;
    try{
      for(;;){
        int n=await stream.ReadAsync(b,0,b.Length).ConfigureAwait(false);
        if(n==0)break;if(n<0||n>b.Length)return "uncertain";
        for(int j=0;j<n;j++)if(data.Count<96)data.Add(b[j]);else overflow=true;
      }
    }catch{return "uncertain";}
    if(overflow)return "other";if(data.Count==0)return "empty";
    foreach(byte x in data)if(x<32||x>126)return "other";
    string text=Encoding.ASCII.GetString(data.ToArray());return Allowed.Contains(text)?text:"other";
  }
  public bool IsComplete{get{return done.IsCompleted;}}
  public string Result(){if(!done.IsCompleted)throw new InvalidOperationException("Incomplete EOF.");return done.GetAwaiter().GetResult();}
  public static bool NormalEof(string r){return r!=null&&r!="uncertain"&&(r=="empty"||r=="other"||Allowed.Contains(r));}
  public static bool IsDriver(string r){return r=="driver-named-empty-rollback";}
  public static void SelfTest(){
    foreach(string s in Allowed){using(var stream=new MemoryStream(Encoding.ASCII.GetBytes(s))){var p=new KtmFixturePipe(stream);p.done.GetAwaiter().GetResult();if(p.Result()!=s)throw new InvalidOperationException("Exact marker.");}}
    foreach(string s in new[]{"rollback-named-empty-absent\\r\\n","before-named-absent ","driver-named-empty-rollbackX","",new string('x',97)}){
      using(var stream=new MemoryStream(Encoding.ASCII.GetBytes(s.Replace("\\r","\r").Replace("\\n","\n")))){var p=new KtmFixturePipe(stream);p.done.GetAwaiter().GetResult();if(p.Result()!=(s.Length==0?"empty":"other"))throw new InvalidOperationException("Refusal.");}
    }
    if(!IsDriver("driver-named-empty-rollback")||IsDriver("driver-refused")||IsDriver("rollback-named-empty-absent"))throw new InvalidOperationException("Scope.");
  }
}
public static class KtmFixtureClock {
  [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
  public static ulong Now(){return GetTickCount64();}
}

// Hosted fixture-only profile cleanup after known normal account process closure.
// No arbitrary deletion endpoint; exact SID and generated account name admitted by controller.
public static class KtmFixtureProfile {
 [DllImport("userenv.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern bool GetProfilesDirectoryW(StringBuilder path,ref uint size);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern bool DeleteProfileW(string sid,string path,string computer);
 [DllImport("advapi32.dll",CharSet=CharSet.Unicode)]
 static extern int RegOpenKeyExW(IntPtr key,string sub,uint options,uint access,out IntPtr result);
 [DllImport("advapi32.dll")]
 static extern int RegCloseKey(IntPtr key);
 private static readonly IntPtr Users=new IntPtr(unchecked((int)0x80000003));
 // Retain anomalous output/close evidence, and never requery after uncertainty.
 private static bool hiveUnknown;
 private static IntPtr retainedHive;
 public static bool HiveUnknown {get{return hiveUnknown;}}
 private static bool Absent(string leaf){
  if(hiveUnknown||retainedHive!=IntPtr.Zero)throw new InvalidOperationException("Hive custody.");
  hiveUnknown=true;
  int status=RegOpenKeyExW(Users,leaf,8,0x101,out retainedHive);
  if(status==2&&retainedHive==IntPtr.Zero){hiveUnknown=false;return true;}
  // A successful named open is present, even if a link; never follow it.
  if(status==0&&retainedHive.ToInt64()>0&&retainedHive!=Users){
    if(RegCloseKey(retainedHive)!=0)throw new InvalidOperationException("Hive close.");
    retainedHive=IntPtr.Zero;hiveUnknown=false;return false;
  }
  throw new InvalidOperationException("Unknown hive state.");
 }
 public static string Expected(string account){
  if(!System.Text.RegularExpressions.Regex.IsMatch(account??"",@"\Ahubr[0-9a-f]{12}\z"))throw new InvalidOperationException("Fixture account.");
  var b=new StringBuilder(32768);uint n=(uint)b.Capacity;
  if(!GetProfilesDirectoryW(b,ref n)||n==0||n>b.Capacity)throw new InvalidOperationException("Profile base.");
  string p=Path.Combine(b.ToString(),account);
  if(!String.Equals(p,Path.GetFullPath(p),StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("Profile path.");
  return p;
 }
 public static bool HiveAbsent(string sid){
  if(!System.Text.RegularExpressions.Regex.IsMatch(sid??"",@"\AS-1-5-21-[0-9-]+\z"))throw new InvalidOperationException("Fixture SID.");
  return Absent(sid)&&Absent(sid+"_Classes");
 }
 public static bool HiveAbsentBefore(string sid,ulong deadline){
  if(!System.Text.RegularExpressions.Regex.IsMatch(sid??"",@"\AS-1-5-21-[0-9-]+\z"))throw new InvalidOperationException("Fixture SID.");
  if(KtmFixtureClock.Now()>=deadline||!Absent(sid)||KtmFixtureClock.Now()>=deadline)return false;
  return Absent(sid+"_Classes")&&KtmFixtureClock.Now()<deadline;
 }
 public static bool RemoveExactBefore(string sid,string path,string account,ulong deadline){
  if(KtmFixtureClock.Now()>=deadline)return false;
  if(!String.Equals(Expected(account),path,StringComparison.OrdinalIgnoreCase)||KtmFixtureClock.Now()>=deadline)return false;
  if(!HiveAbsentBefore(sid,deadline)||KtmFixtureClock.Now()>=deadline)return false;
  bool removed=DeleteProfileW(sid,path,null);
  return removed&&KtmFixtureClock.Now()<deadline;
 }
}
