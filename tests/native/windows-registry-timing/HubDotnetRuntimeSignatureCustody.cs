// Dormant fixed five-file runtime signature custody. No process/runtime execution.
// Reuses exact full NTFS identity and read-only handle APIs from reviewed holders.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

public sealed class HubDotnetRuntimeSignatureCustody {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 static readonly bool RuntimeSignatureCustodyApproved=false;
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
 readonly Dictionary<string,Pin> known=new Dictionary<string,Pin>(StringComparer.Ordinal);
 static readonly string[] Roles={@"runtime\dotnet.exe",@"runtime\host\fxr\10.0.16\hostfxr.dll",@"runtime\shared\Microsoft.NETCore.App\10.0.16\coreclr.dll",@"runtime\shared\Microsoft.NETCore.App\10.0.16\hostpolicy.dll",@"runtime\shared\Microsoft.NETCore.App\10.0.16\clrjit.dll"};
 string root,drive,guid;uint serial;
 bool begun,observed,closed;long until;
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Runtime signature custody refused.");}
 void Live(){Need(until>Stopwatch.GetTimestamp());}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 static string Local(string p){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\"));
  foreach(string c in p.Substring(3).Split('\\')){
   Need(c.Length>0&&c!="."&&c!=".."&&!c.StartsWith(" ")&&!c.EndsWith(" ")&&!c.EndsWith("."));
   foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
   Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
  }return p;
 }
 string GuidNow(){
  var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(drive,b,(uint)b.Capacity));string r=b.ToString();
  Need(r.Length==49&&r.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&r.EndsWith("}\\"));
  Guid value;Need(Guid.TryParseExact(r.Substring(11,36),"D",out value));return r;
 }
 void Map(){uint s,m,f;var fs=new StringBuilder(32);Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out s,out m,out f,fs,(uint)fs.Capacity)&&s==serial&&Eq(fs.ToString(),"NTFS")&&Fold(GuidNow(),guid));}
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
  if(!p.Directory)Need(l.Links==1);return Hex(id);
 }
 void Digest(Pin p){
  Need(!p.Directory);long n,at;Need(GetFileSizeEx(p.H,out n)&&n==p.Bytes&&n>0&&n<=67108864L&&SetFilePointerEx(p.H,0,out at,0)&&at==0);
  var buf=new byte[65536];long done=0;using(var sha=SHA256.Create()){
   while(done<n){Live();uint got,want=(uint)Math.Min(buf.Length,n-done);Need(ReadFile(p.H,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);sha.TransformBlock(buf,0,(int)got,buf,0);done+=got;}
   uint extra;Need(ReadFile(p.H,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.H,out at)&&at==n);
   sha.TransformFinalBlock(new byte[0],0,0);Need(Eq(Hex(sha.Hash),p.Digest));
  }
 }
 Pin Open(string named,bool directory,long bytes,string sha,string expectedFinal,bool hash){
  var p=new Pin{Named=named,Directory=directory,Bytes=bytes,Digest=sha};
  try{
   p.H=CreateFileW(named,directory?RA:GR,directory?SR|SW:SR,IntPtr.Zero,OPEN,REPARSE|(directory?BACKUP:0),IntPtr.Zero);
   p.Id=Identity(p);p.Final=Final(p);Need(Eq(p.Final,expectedFinal));
   if(!directory&&hash)Digest(p);
   Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));return p;
  }catch{if(p.H!=null)p.H.Dispose();throw;}
 }
 void HoldPath(string dos,bool dir,long bytes=0,string sha=null){
  Need(Eq(drive,Path.GetPathRoot(Local(dos))));
  string final=guid;Pin p;
  if(!known.TryGetValue(final,out p)){p=Open(final,true,0,null,final,false);held.Add(p);known.Add(final,p);}
  string[] parts=dos.Substring(3).Split('\\');
  for(int i=0;i<parts.Length;i++){
   if(!final.EndsWith("\\"))final+="\\";final+=parts[i];bool d=i<parts.Length-1||dir;
   if(known.TryGetValue(final,out p)){Need(p.Directory==d&&(d||(p.Bytes==bytes&&Eq(p.Digest,sha))));}
   else{Need(held.Count<64&&(d||(bytes>0&&sha!=null&&Regex.IsMatch(sha,@"\A[a-f0-9]{64}\z"))));p=Open(final,d,d?0:bytes,d?null:sha,final,!d);held.Add(p);known.Add(final,p);}
  }
 }
 void Recheck(Pin p){
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));if(!p.Directory)Digest(p);
  Pin q=Open(p.Named,p.Directory,p.Bytes,p.Digest,p.Final,!p.Directory);
  try{Need(Eq(q.Id,p.Id)&&Eq(q.Final,p.Final));}finally{q.H.Dispose();}
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
 }
 Pin FixedPin(string dos){
  Pin p=null;Need(Eq(Path.GetPathRoot(Local(dos)),drive)&&known.TryGetValue(guid+dos.Substring(3),out p));return p;
 }
 void Roster(string relative,string[] expected){
  Pin p=FixedPin(relative.Length==0?root:root+"\\"+relative);Need(p.Directory);Recheck(p);
  var names=new HashSet<string>(StringComparer.Ordinal);
  foreach(string child in Directory.EnumerateFileSystemEntries(p.Final)){
   string leaf=Path.GetFileName(child);bool match=false;foreach(string name in expected)if(Eq(name,leaf))match=true;
   Need(match&&names.Count<expected.Length&&names.Add(leaf));
  }
  Need(names.Count==expected.Length);Recheck(p);
 }
 void Inventory(){
  Map();Roster("",new[]{"runtime"});Roster("runtime",new[]{"dotnet.exe","host","shared"});
  Roster(@"runtime\host",new[]{"fxr"});Roster(@"runtime\host\fxr",new[]{"10.0.16"});Roster(@"runtime\host\fxr\10.0.16",new[]{"hostfxr.dll"});
  Roster(@"runtime\shared",new[]{"Microsoft.NETCore.App"});Roster(@"runtime\shared\Microsoft.NETCore.App",new[]{"10.0.16"});
  Roster(@"runtime\shared\Microsoft.NETCore.App\10.0.16",new[]{"coreclr.dll","hostpolicy.dll","clrjit.dll"});Map();
 }
 void Stable(){Live();Need(!closed&&held.Count>5&&held.Count<=64);Map();foreach(Pin p in held)Recheck(p);Inventory();Map();Live();}
 // Exact caller supplies archive-validated digests/lengths in fixed role order.
 // It retains complete archive bytes and independently verifies private ACL.
 public HubDotnetRuntimeSignatureAudit.Observation[] Observe(string privateRoot,long[] bytes,string[] sha,long outerUntil){
  Need(RuntimeSignatureCustodyApproved&&!begun&&!observed&&!closed&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
  begun=true;long now=Stopwatch.GetTimestamp();Need(outerUntil>now&&outerUntil-now<=Stopwatch.Frequency*240L);until=outerUntil;root=Local(privateRoot);Need(Regex.IsMatch(root,@"\\HubStockDotnetRuntime-[1-9][0-9]*-1\z")&&bytes!=null&&sha!=null&&bytes.Length==5&&sha.Length==5);
  drive=Path.GetPathRoot(root);uint max,flags;var fs=new StringBuilder(32);
  Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));
  guid=GuidNow();Map();HoldPath(root,true);
  for(int i=0;i<5;i++)HoldPath(root+"\\"+Roles[i],false,bytes[i],sha[i]);
  Stable();var result=new HubDotnetRuntimeSignatureAudit.Observation[5];
  for(int i=0;i<5;i++){
   Map();string dos=root+"\\"+Roles[i];Pin p=FixedPin(dos);Need(!p.Directory);Recheck(p);
   // Bind the DOS path actually passed to WinTrust to the already-held canonical file.
   Pin q=Open(dos,false,p.Bytes,p.Digest,p.Final,true);
   try{
    Need(Eq(q.Id,p.Id));Live();result[i]=HubDotnetRuntimeSignatureAudit.Observe(dos,p.H);Live();
    Need(result[i]!=null&&Eq(Identity(q),p.Id)&&Eq(Final(q),p.Final));Digest(q);Recheck(p);
   }finally{q.H.Dispose();}
   Map();
  }
  Stable();observed=true;return result;
 }
 public bool Observed {get{return observed&&!closed;}}
 public void CloseAfterObservation(){Need(Observed);Stable();Close();}
 public void CloseRefused(){Need(begun&&!closed);observed=false;Close();}
 void Close(){for(int i=held.Count-1;i>=0;i--){held[i].H.Dispose();Need(held[i].H.IsClosed);}held.Clear();known.Clear();closed=true;}
}
