// Dormant fixed-role observation of the two spellings of the current pwsh image path.
// No process creation, writes, registry, network, signing, or stock activation.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

public sealed class HubStockControllerImageIdentity {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 static readonly bool ImageIdentityObservationApproved=false;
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
 string drive,guid,basePath,lower,upper;
 uint serial;
 bool begun,observed,closed;
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Controller image identity refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 string GuidNow(){var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(drive,b,(uint)b.Capacity));string r=b.ToString();
  Need(r.Length==49&&r.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&r.EndsWith("}\\"));
  Guid value;Need(Guid.TryParseExact(r.Substring(11,36),"D",out value));return r;}
 void Map(){
  uint s,m,f;var fs=new StringBuilder(32);
  Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out s,out m,out f,fs,(uint)fs.Capacity)&&s==serial&&Eq(fs.ToString(),"NTFS")&&Fold(GuidNow(),guid));
 }
 string Final(Pin p){
  var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(p.H,b,(uint)b.Capacity,VOLUME_GUID);Need(n>0&&n<b.Capacity);
  string r=b.ToString();Need(r.Length>=guid.Length&&Fold(r.Substring(0,guid.Length),guid));return guid+r.Substring(guid.Length);
 }
 string Identity(Pin p){
  var tags=new byte[8];var id=new byte[24];Legacy l=default(Legacy);
  Need(p.H!=null&&!p.H.IsInvalid&&!p.H.IsClosed&&GetFileInformationByHandleEx(p.H,9,tags,(uint)tags.Length)&&GetFileInformationByHandleEx(p.H,18,id,(uint)id.Length)&&GetFileInformationByHandle(p.H,out l));
  uint a=BitConverter.ToUInt32(tags,0);Need((a&RP)==0&&((a&DIR)!=0)==p.Directory&&(l.Attributes&RP)==0&&((l.Attributes&DIR)!=0)==p.Directory);
  ulong ino=((ulong)l.IdHigh<<32)|l.IdLow;
  Need(ino>0&&l.Volume==serial&&BitConverter.ToUInt32(id,0)==serial&&BitConverter.ToUInt64(id,8)==ino&&BitConverter.ToUInt64(id,16)==0);
  if(!p.Directory)Need(l.Links==1);
  return Hex(id);
 }
 void Digest(Pin p,bool first){
  Need(!p.Directory);long n,at;Need(GetFileSizeEx(p.H,out n)&&n>0&&n<=268435456L&&SetFilePointerEx(p.H,0,out at,0)&&at==0);
  if(first)p.Bytes=n;else Need(n==p.Bytes);
  var buf=new byte[65536];long done=0;using(var sha=SHA256.Create()){
   while(done<n){uint got,want=(uint)Math.Min(buf.Length,n-done);Need(ReadFile(p.H,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);sha.TransformBlock(buf,0,(int)got,buf,0);done+=got;}
   uint extra;Need(ReadFile(p.H,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.H,out at)&&at==n);
   sha.TransformFinalBlock(new byte[0],0,0);string r=Hex(sha.Hash);if(first)p.Digest=r;else Need(Eq(r,p.Digest));
  }
 }
 bool FinalAllowed(Pin p,string final){
  if(p.Directory)return Eq(p.Named,final);
  return Eq(final,guid+@"Program Files\PowerShell\7\pwsh.exe")||Eq(final,guid+@"Program Files\PowerShell\7\pwsh.EXE");
 }
 Pin Open(string named,bool directory,bool hash){
  var p=new Pin{Named=named,Directory=directory};
  try{
   p.H=CreateFileW(named,directory?RA:GR,directory?SR|SW:SR,IntPtr.Zero,OPEN,REPARSE|(directory?BACKUP:0),IntPtr.Zero);
   p.Id=Identity(p);p.Final=Final(p);Need(FinalAllowed(p,p.Final));
   if(!directory&&hash)Digest(p,true);
   Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));return p;
  }catch{if(p.H!=null)p.H.Dispose();throw;}
 }
 void Add(string named,bool directory){
  Need(held.Count<8);held.Add(Open(named,directory,!directory));
 }
 void RecheckOne(Pin p){
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
  if(!p.Directory)Digest(p,false);
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
  Pin q=Open(p.Named,p.Directory,!p.Directory);
  try{Need(Eq(q.Id,p.Id)&&Eq(q.Final,p.Final)&&(p.Directory||(q.Bytes==p.Bytes&&Eq(q.Digest,p.Digest))));}
  finally{q.H.Dispose();}
 }
 void Both(){
  Need(held.Count==8);
  Pin l=held[4],u=held[5],dl=held[6],du=held[7];
  Need(!l.Directory&&!u.Directory&&!dl.Directory&&!du.Directory&&Eq(l.Id,u.Id)&&Eq(l.Id,dl.Id)&&Eq(l.Id,du.Id)&&Eq(l.Final,u.Final)&&Eq(l.Final,dl.Final)&&Eq(l.Final,du.Final)&&
    l.Bytes==u.Bytes&&l.Bytes==dl.Bytes&&l.Bytes==du.Bytes&&Eq(l.Digest,u.Digest)&&Eq(l.Digest,dl.Digest)&&Eq(l.Digest,du.Digest));
 }
 void Stable(){
  Need(!closed&&held.Count==8&&Eq(Environment.ProcessPath,upper));
  Map();foreach(Pin p in held)RecheckOne(p);Both();Map();
 }
 // Fixed-role construction and open order. The later caller must authenticate
 // the actual compiler/helper bytes; this class does not attest its own trust.
 public void Observe(){
  Need(ImageIdentityObservationApproved&&!begun&&!observed&&!closed&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
  begun=true;
  string pf=Environment.GetEnvironmentVariable("ProgramFiles");
  Need(pf!=null&&pf.Length==16&&pf[0]>='A'&&pf[0]<='Z'&&Eq(pf.Substring(1),@":\Program Files")&&Eq(Path.GetFullPath(pf),pf));
  drive=pf.Substring(0,3);basePath=pf+@"\PowerShell\7";lower=basePath+@"\pwsh.exe";upper=basePath+@"\pwsh.EXE";
  Need(Eq(Environment.ProcessPath,upper));
  uint max,flags;var fs=new StringBuilder(32);Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));
  guid=GuidNow();Map();
  Add(guid,true);Add(guid+"Program Files",true);Add(guid+@"Program Files\PowerShell",true);Add(guid+@"Program Files\PowerShell\7",true);
  Add(guid+@"Program Files\PowerShell\7\pwsh.exe",false);Add(guid+@"Program Files\PowerShell\7\pwsh.EXE",false);
  Add(lower,false);Add(upper,false);
  Stable();observed=true;
 }
 public bool Observed {get{return observed&&!closed;}}
 public void VerifyBoundHost(long expectedBytes,string expectedDigest){
  Need(Observed&&expectedBytes==held[4].Bytes&&Eq(expectedDigest,held[4].Digest));Stable();
 }
 public void CloseAfterObservation(){
  Need(Observed);Stable();
  for(int i=held.Count-1;i>=0;i--){held[i].H.Dispose();Need(held[i].H.IsClosed);}
  held.Clear();closed=true;
 }
 // Failure cleanup only releases read-only handles, never writes/deletes.
 // It cannot convert a refused attempt into an accepted observation.
 public void CloseRefused(){
  Need(begun&&!closed);for(int i=held.Count-1;i>=0;i--){held[i].H.Dispose();Need(held[i].H.IsClosed);}
  held.Clear();observed=false;closed=true;
 }
}
