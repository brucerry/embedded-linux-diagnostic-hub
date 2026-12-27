// Dormant fixed-role observation of the two spellings of the current pwsh image path.
// No process creation, writes, registry, network, signing, or stock activation.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Diagnostics;
using System.Text;
using Microsoft.Win32.SafeHandles;

public sealed class HubStockControllerImageIdentity {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 static readonly bool ImageIdentityObservationApproved=true;
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern SafeFileHandle CreateFileW(string p,uint access,uint sharing,IntPtr security,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder p,uint cap,uint flags);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern bool GetVolumeNameForVolumeMountPointW(string p,StringBuilder volume,uint cap);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern bool GetVolumeInformationW(string root,StringBuilder name,uint nc,out uint serial,out uint max,out uint flags,StringBuilder fs,uint fc);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern uint GetDriveTypeW(string p);
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out] byte[] info,uint size);
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool GetFileInformationByHandle(SafeFileHandle h,out Legacy info);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileSizeEx(SafeFileHandle h,out long n);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetFilePointerEx(SafeFileHandle h,long move,out long at,uint method);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool ReadFile(SafeFileHandle h,[Out] byte[] bytes,uint n,out uint read,IntPtr overlapped);
 [StructLayout(LayoutKind.Sequential)]
 struct Legacy {public uint Attributes;public System.Runtime.InteropServices.ComTypes.FILETIME Create,Access,Write;
  public uint Volume,SizeHigh,SizeLow,Links,IdHigh,IdLow;}
 sealed class Pin {public SafeFileHandle H;public string Named,Final,Id,Digest;public bool Directory;public long Bytes;}
 readonly List<Pin> held=new List<Pin>();
 readonly List<Pin> owned=new List<Pin>();
 string drive,guid,basePath,lower,upper,selected;
 bool pending;
 long until;
 sealed class NamedFacts {public string Path,Acl;public FileAttributes Attributes;public DateTime Created,Written;public long Bytes;public bool Directory;}
 readonly List<NamedFacts> protectedNames=new List<NamedFacts>();
 uint serial;
 bool begun,observed,closed;
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Controller image identity refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 void Live(){Need(Stopwatch.GetTimestamp()<until);}
 static bool Trusted(string sid){return Eq(sid,"S-1-5-18")||Eq(sid,"S-1-5-32-544")||Eq(sid,"S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464");}
 NamedFacts Facts(string name,bool dir,bool root){
  Live();
  FileSystemInfo info=dir?(FileSystemInfo)new DirectoryInfo(name):new FileInfo(name);
  info.Refresh();Need(info.Exists&&Eq(info.FullName,name)&&(info.Attributes&FileAttributes.ReparsePoint)==0&&((info.Attributes&FileAttributes.Directory)!=0)==dir);
  var acl=dir?(FileSystemSecurity)FileSystemAclExtensions.GetAccessControl((DirectoryInfo)info):FileSystemAclExtensions.GetAccessControl((FileInfo)info);
  Need(Trusted(acl.GetOwner(typeof(SecurityIdentifier)).Value));
  FileSystemRights rights=FileSystemRights.DeleteSubdirectoriesAndFiles|FileSystemRights.ChangePermissions|FileSystemRights.TakeOwnership;
  if(!root)rights|=FileSystemRights.Write|FileSystemRights.Delete;
  foreach(FileSystemAccessRule r in acl.GetAccessRules(true,true,typeof(SecurityIdentifier))){
   if(r.AccessControlType==AccessControlType.Allow&&(r.FileSystemRights&rights)!=0&&(r.PropagationFlags&PropagationFlags.InheritOnly)==0)Need(Trusted(r.IdentityReference.Value));
  }
  long bytes=dir?0:((FileInfo)info).Length;Need(dir||(bytes>0&&bytes<=134217728L));
  return new NamedFacts{Path=name,Directory=dir,Bytes=bytes,Created=info.CreationTimeUtc,Written=info.LastWriteTimeUtc,Attributes=info.Attributes,Acl=acl.GetSecurityDescriptorSddlForm(AccessControlSections.Access|AccessControlSections.Owner|AccessControlSections.Group)};
 }
 void CaptureProtected(){
  Need(protectedNames.Count==0);
  protectedNames.Add(Facts(@"C:\",true,true));protectedNames.Add(Facts(@"C:\Program Files",true,false));
  protectedNames.Add(Facts(@"C:\Program Files\PowerShell",true,false));protectedNames.Add(Facts(basePath,true,false));
  protectedNames.Add(Facts(lower,false,false));protectedNames.Add(Facts(upper,false,false));
 }
 void CheckProtected(){
  Live();Need(protectedNames.Count==6&&Eq(Environment.ProcessPath,selected));
  for(int i=0;i<protectedNames.Count;i++){
   var a=protectedNames[i];var b=Facts(a.Path,a.Directory,i==0);
   Need(Eq(a.Path,b.Path)&&Eq(a.Acl,b.Acl)&&a.Bytes==b.Bytes&&a.Created==b.Created&&a.Written==b.Written&&a.Attributes==b.Attributes);
  }
 }
 void ClosePin(Pin p){
  Need(!pending&&p!=null&&owned.Contains(p)&&p.H!=null&&!p.H.IsInvalid&&!p.H.IsClosed);
  pending=true;p.H.Dispose();Need(p.H.IsClosed);Need(owned.Remove(p));pending=false;
  CheckProtected();
 }

 string GuidNow(){Live();var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(drive,b,(uint)b.Capacity));string r=b.ToString();
  Need(r.Length==49&&r.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&r.EndsWith("}\\"));
  Guid value;Need(Guid.TryParseExact(r.Substring(11,36),"D",out value));return r;}
 void Map(){
  Live();
  uint s,m,f;var fs=new StringBuilder(32);
  Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out s,out m,out f,fs,(uint)fs.Capacity)&&s==serial&&Eq(fs.ToString(),"NTFS")&&Fold(GuidNow(),guid));
 }
 string Final(Pin p){
  Live();
  var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(p.H,b,(uint)b.Capacity,VOLUME_GUID);Need(n>0&&n<b.Capacity);
  string r=b.ToString();Need(r.Length>=guid.Length&&Fold(r.Substring(0,guid.Length),guid));return guid+r.Substring(guid.Length);
 }
 string Identity(Pin p){
  Live();
  var tags=new byte[8];var id=new byte[24];Legacy l=default(Legacy);
  Need(p.H!=null&&!p.H.IsInvalid&&!p.H.IsClosed&&GetFileInformationByHandleEx(p.H,9,tags,(uint)tags.Length)&&GetFileInformationByHandleEx(p.H,18,id,(uint)id.Length)&&GetFileInformationByHandle(p.H,out l));
  uint a=BitConverter.ToUInt32(tags,0);Need((a&RP)==0&&((a&DIR)!=0)==p.Directory&&(l.Attributes&RP)==0&&((l.Attributes&DIR)!=0)==p.Directory);
  ulong ino=((ulong)l.IdHigh<<32)|l.IdLow;
  Need(ino>0&&l.Volume==serial&&BitConverter.ToUInt32(id,0)==serial&&BitConverter.ToUInt64(id,8)==ino&&BitConverter.ToUInt64(id,16)==0);
  if(!p.Directory)Need(l.Links==1);
  return Hex(id);
 }
 void Digest(Pin p,bool first){
  CheckProtected();Need(!p.Directory);long n,at;Need(GetFileSizeEx(p.H,out n)&&n>0&&n<=134217728L&&SetFilePointerEx(p.H,0,out at,0)&&at==0);
  if(first)p.Bytes=n;else Need(n==p.Bytes);
  var buf=new byte[65536];long done=0;using(var sha=SHA256.Create()){
   while(done<n){Live();uint got,want=(uint)Math.Min(buf.Length,n-done);Need(ReadFile(p.H,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);sha.TransformBlock(buf,0,(int)got,buf,0);done+=got;}
   uint extra;Need(ReadFile(p.H,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.H,out at)&&at==n);
   sha.TransformFinalBlock(new byte[0],0,0);string r=Hex(sha.Hash);if(first)p.Digest=r;else Need(Eq(r,p.Digest));
  }
  CheckProtected();
 }
 bool FinalAllowed(Pin p,string final){
  if(p.Directory)return Eq(p.Named,final);
  return Eq(final,guid+@"Program Files\PowerShell\7\pwsh.exe")||Eq(final,guid+@"Program Files\PowerShell\7\pwsh.EXE");
 }
 Pin Open(string named,bool directory,bool hash){
  CheckProtected();Need(!pending&&owned.Count<9);
  var p=new Pin{Named=named,Directory=directory};
  pending=true;owned.Add(p); // before CreateFileW; never drop a failed/unknown acquisition
  p.H=CreateFileW(named,directory?RA:GR,directory?SR|SW:SR,IntPtr.Zero,OPEN,REPARSE|(directory?BACKUP:0),IntPtr.Zero);
  p.Id=Identity(p);p.Final=Final(p);Need(FinalAllowed(p,p.Final));
  if(!directory&&hash)Digest(p,true);
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));CheckProtected();pending=false;return p;
 }
 void Add(string named,bool directory){
  Need(held.Count<8);held.Add(Open(named,directory,!directory));
 }
 void RecheckOne(Pin p){
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
  if(!p.Directory)Digest(p,false);
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
  Pin q=Open(p.Named,p.Directory,!p.Directory);
  Need(Eq(q.Id,p.Id)&&Eq(q.Final,p.Final)&&(p.Directory||(q.Bytes==p.Bytes&&Eq(q.Digest,p.Digest))));
  ClosePin(q);
 }
 void Both(){
  Need(held.Count==8);
  Pin l=held[4],u=held[5],dl=held[6],du=held[7];
  Need(!l.Directory&&!u.Directory&&!dl.Directory&&!du.Directory&&Eq(l.Id,u.Id)&&Eq(l.Id,dl.Id)&&Eq(l.Id,du.Id)&&Eq(l.Final,u.Final)&&Eq(l.Final,dl.Final)&&Eq(l.Final,du.Final)&&
    l.Bytes==u.Bytes&&l.Bytes==dl.Bytes&&l.Bytes==du.Bytes&&Eq(l.Digest,u.Digest)&&Eq(l.Digest,dl.Digest)&&Eq(l.Digest,du.Digest));
 }
 void Stable(){
  Need(!closed&&!pending&&held.Count==8&&owned.Count==8&&Eq(Environment.ProcessPath,selected));
  CheckProtected();Map();foreach(Pin p in held)RecheckOne(p);Both();Map();CheckProtected();Need(owned.Count==8&&!pending);
 }
 // Fixed-role construction and open order. The later caller must authenticate
 // the actual compiler/helper bytes; this class does not attest its own trust.
 public void Observe(){
  Need(ImageIdentityObservationApproved&&!begun&&!observed&&!closed&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
  begun=true;until=Stopwatch.GetTimestamp()+Stopwatch.Frequency*90;
  string pf=Environment.GetEnvironmentVariable("ProgramFiles");
  Need(Eq(pf,@"C:\Program Files")&&Eq(Path.GetFullPath(pf),pf));
  drive=pf.Substring(0,3);basePath=pf+@"\PowerShell\7";lower=basePath+@"\pwsh.exe";upper=basePath+@"\pwsh.EXE";
  string reported=Environment.ProcessPath;Need(Eq(reported,lower)||Eq(reported,upper));
  selected=Eq(reported,lower)?lower:upper;CaptureProtected();CheckProtected();
  uint max,flags;var fs=new StringBuilder(32);Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));
  guid=GuidNow();Map();
  Add(guid,true);Add(guid+"Program Files",true);Add(guid+@"Program Files\PowerShell",true);Add(guid+@"Program Files\PowerShell\7",true);
  Add(guid+@"Program Files\PowerShell\7\pwsh.exe",false);Add(guid+@"Program Files\PowerShell\7\pwsh.EXE",false);
  Add(lower,false);Add(upper,false);
  Stable();observed=true;
 }
 public bool Observed {get{return observed&&!closed&&!pending;}}
 public bool Outstanding {get{return pending||owned.Count!=0;}}
 public bool Closed {get{return closed;}}
 public void VerifyBoundHost(long expectedBytes,string expectedDigest){
  Need(Observed&&expectedBytes==held[4].Bytes&&Eq(expectedDigest,held[4].Digest));Stable();
 }
 public void CloseAfterObservation(){
  Need(Observed);Stable();
  for(int i=held.Count-1;i>=0;i--)ClosePin(held[i]);
  Need(!pending&&owned.Count==0);held.Clear();closed=true;
 }
 // On any uncertainty the caller retains the owner and parks; no guessed cleanup.
}
