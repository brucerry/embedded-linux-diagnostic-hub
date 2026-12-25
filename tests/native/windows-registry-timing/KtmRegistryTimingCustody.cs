// Diagnostic-only expansion of reviewed KtmFixturePins custody mechanics.
// No registry/process API, no writes, no executable helper. Caller owns ordinary fixture.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public sealed class KtmRegistryTimingCustody {
 const uint RA=0x80, GR=0x80000000, SR=1, SW=2, OPEN=3, REPARSE=0x00200000, BACKUP=0x02000000;
 const uint DIR=0x10, RP=0x400, VOLUME_GUID=1;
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
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr h);
 [StructLayout(LayoutKind.Sequential)]
 struct Legacy { public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Create,Access,Write;
  public uint Volume,SizeHigh,SizeLow,Links,IdHigh,IdLow; }
 sealed class Pin { public SafeFileHandle Handle; public string Final,Identity,Hash; public bool Directory;
  public long Size; public uint Dev; public ulong Ino; }
 static KtmRegistryTimingCustody active;
 readonly List<Pin> held=new List<Pin>();
 readonly string drive,volume,stage,package;
 readonly uint serial;
 readonly Dictionary<string,bool> packageNames=new Dictionary<string,bool>(StringComparer.Ordinal);
 readonly HashSet<string> packageFolded=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
 readonly Dictionary<string,bool> scratchNames=new Dictionary<string,bool>(StringComparer.Ordinal);
 string profile,destination,channel,metadata,request,response,scratch,bootstrap;
 Pin parentPin,descriptorPin,requestPin,metadataPin; bool profileReady,metadataReady,post,closed,ready,bootstrapReady;
 public string ParentDev {get{Need(profileReady&&parentPin!=null);return parentPin.Dev.ToString(CultureInfo.InvariantCulture);}}
 public string ParentIno {get{Need(profileReady&&parentPin!=null);return parentPin.Ino.ToString(CultureInfo.InvariantCulture);}}
 static Exception Refuse(){return new InvalidOperationException("Registry timing physical custody refused.");}
 static void Need(bool ok){if(!ok)throw Refuse();}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 static string Hash(byte[] b){using(var x=SHA256.Create())return Hex(x.ComputeHash(b));}
 static bool IsHash(string s){return s!=null&&Regex.IsMatch(s,@"\A[a-f0-9]{64}\z");}
 static string Local(string p){
  Need(!String.IsNullOrEmpty(p)&&p.Length<=240&&p.Length>=4&&p[1]==':'&&p[2]=='\\'&&
   p.IndexOf('/')<0&&p.IndexOf(':',2)<0&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\"));
  foreach(char c in p)Need(c>=32&&c<=126&&c!='"'&&c!='<'&&c!='>'&&c!='|'&&c!='?'&&c!='*');
  foreach(string part in p.Substring(3).Split('\\'))Need(part.Length>0&&!part.EndsWith(".")&&!part.EndsWith(" ")&&!Regex.IsMatch(part,@"\A(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|\z)",RegexOptions.IgnoreCase));
  return p;
 }
 static string Volume(string d){
  var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(d,b,(uint)b.Capacity));
  string s=b.ToString();Need(s.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&s.EndsWith("\\"));return s;
 }
 string FinalName(string p){Need(Eq(Path.GetPathRoot(Local(p)),drive));return volume+p.Substring(3);}
 static string Final(SafeFileHandle h){
  var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,VOLUME_GUID);
  Need(n>0&&n<b.Capacity);return b.ToString();
 }
 string Identity(Pin p,bool initial){
  var tags=new byte[8];var id=new byte[24];Legacy l=default(Legacy);
  Need(p.Handle!=null&&!p.Handle.IsInvalid&&!p.Handle.IsClosed&&
   GetFileInformationByHandleEx(p.Handle,9,tags,(uint)tags.Length)&&
   GetFileInformationByHandleEx(p.Handle,18,id,(uint)id.Length)&&GetFileInformationByHandle(p.Handle,out l));
  uint attr=BitConverter.ToUInt32(tags,0);Need((attr&RP)==0&&((attr&DIR)!=0)==p.Directory&&
   (l.Attributes&RP)==0&&((l.Attributes&DIR)!=0)==p.Directory);
  ulong ino=((ulong)l.IdHigh<<32)|l.IdLow;
  Need(ino>0&&l.Volume==serial&&BitConverter.ToUInt32(id,0)==serial&&BitConverter.ToUInt64(id,8)==ino&&BitConverter.ToUInt64(id,16)==0);
  if(!p.Directory)Need(l.Links==1);
  if(initial){p.Dev=l.Volume;p.Ino=ino;}else Need(p.Dev==l.Volume&&p.Ino==ino);
  return Hex(id); // retain full volume serial + all 128 file-ID bits, no widening.
 }
 static byte[] ReadSmall(Pin p,long n){
  long sz,at;Need(n>0&&n<=65536&&GetFileSizeEx(p.Handle,out sz)&&sz==n&&SetFilePointerEx(p.Handle,0,out at,0)&&at==0);
  var raw=new byte[(int)n];int done=0;var buf=new byte[4096];
  while(done<raw.Length){uint got,want=(uint)Math.Min(buf.Length,raw.Length-done);Need(ReadFile(p.Handle,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);Buffer.BlockCopy(buf,0,raw,done,(int)got);done+=(int)got;}
  uint extra;Need(ReadFile(p.Handle,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.Handle,out sz)&&sz==n);return raw;
 }
 static string Digest(Pin p,long n){
  long size,at;Need(n>=0&&n<=2147483648L&&GetFileSizeEx(p.Handle,out size)&&size==n&&SetFilePointerEx(p.Handle,0,out at,0)&&at==0);
  var b=new byte[65536];long count=0;using(var sha=SHA256.Create()){
   while(count<n){uint want=(uint)Math.Min(b.Length,n-count),got;Need(ReadFile(p.Handle,b,want,out got,IntPtr.Zero)&&got>0&&got<=want);sha.TransformBlock(b,0,(int)got,b,0);count+=got;}
   uint extra;Need(ReadFile(p.Handle,b,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.Handle,out size)&&size==n);sha.TransformFinalBlock(new byte[0],0,0);return Hex(sha.Hash);
  }
 }
 Pin Open(string final,bool dir,long n,string hash,uint sharing,bool read){
  Need(held.Count<28000);var p=new Pin{Directory=dir,Size=n,Hash=hash};held.Add(p); // provisional custody before every acquisition
  p.Handle=CreateFileW(final,dir||!read?RA:GR,sharing,IntPtr.Zero,OPEN,REPARSE|(dir?BACKUP:0),IntPtr.Zero);
  p.Identity=Identity(p,true);p.Final=Final(p.Handle);Need(Eq(p.Final,final));
  if(hash!=null)Need(!dir&&IsHash(hash)&&Digest(p,n)==hash);
  Need(Identity(p,false)==p.Identity&&Eq(Final(p.Handle),p.Final));return p;
 }
 Pin HoldDir(string path,bool mutable){
  Local(path);Need(Eq(Path.GetPathRoot(path),drive));string f=volume;Open(f,true,0,null,SR|SW,false);
  string[] parts=path.Substring(3).Split('\\');Pin p=null;
  for(int i=0;i<parts.Length;i++){if(!f.EndsWith("\\"))f+="\\";f+=parts[i];p=Open(f,true,0,null,(i<parts.Length-1||mutable)?SR|SW:SR,false);}
  return p;
 }
 Pin HoldFile(string path,long n,string hash){return Open(FinalName(path),false,n,hash,SR,true);}
 static void ExactNames(string dir,params string[] wanted){
  var set=new HashSet<string>(wanted,StringComparer.Ordinal);Need(set.Count==wanted.Length);
  foreach(string p in Directory.EnumerateFileSystemEntries(dir))Need(set.Remove(Path.GetFileName(p)));
  Need(set.Count==0);
 }
 void WalkPackage(string dir,string prefix,HashSet<string> seen){
  foreach(string p in Directory.EnumerateFileSystemEntries(dir)){
   string name=prefix+Path.GetFileName(p);bool d;Need(packageNames.TryGetValue(name,out d)&&seen.Add(name));
   if(d)WalkPackage(p,name+"/",seen);
  }
 }
 void Inventory(){var seen=new HashSet<string>(StringComparer.Ordinal);WalkPackage(package,"",seen);Need(seen.Count==packageNames.Count);}
 void Stable(bool hash){
  Need(active==this&&!closed&&Eq(Volume(drive),volume));
  foreach(var p in held){Need(Identity(p,false)==p.Identity&&Eq(Final(p.Handle),p.Final));if(p.Hash!=null&&hash)Need(Digest(p,p.Size)==p.Hash);}
 }
 KtmRegistryTimingCustody(string s,string p){
  stage=Local(s);package=Local(p);Need(Path.GetDirectoryName(package)==stage&&Path.GetFileName(package)=="payload");
  drive=Path.GetPathRoot(stage);Need(GetDriveTypeW(drive)==3&&Eq(Path.GetPathRoot(package),drive));
  volume=Volume(drive);var fs=new StringBuilder(32);uint max,flags,ser;
  Need(GetVolumeInformationW(drive,null,0,out ser,out max,out flags,fs,(uint)fs.Capacity)&&fs.ToString()=="NTFS");serial=ser;
 }
 public static KtmRegistryTimingCustody AdmitPackage(string stage,string package,string[] names,long[] sizes,string[] hashes){
  Need(active==null&&names!=null&&sizes!=null&&hashes!=null&&names.Length>1&&names.Length<=20001&&names.Length==sizes.Length&&names.Length==hashes.Length);
  var x=new KtmRegistryTimingCustody(stage,package);active=x;
  string leaf=Path.GetFileName(stage);Need(Regex.IsMatch(leaf,@"\AHubRegistryTiming-[a-f0-9]{32}\z"));
  x.HoldDir(stage,true);x.HoldDir(package,false);long total=0;bool descriptor=false,exe=false;
  for(int i=0;i<names.Length;i++){
   string n=names[i];Need(!String.IsNullOrEmpty(n)&&n.Length<=200&&n.IndexOf('\\')<0&&!n.StartsWith("/")&&!n.EndsWith("/")&&sizes[i]>=0&&IsHash(hashes[i]));
   string[] parts=n.Split('/');Need(parts.Length<=24);
   string rel="",actual=package;
   for(int j=0;j<parts.Length;j++){
    string v=parts[j];Need(v.Length>0&&v!="."&&v!="..");rel+=(j==0?"":"/")+v;actual=Local(Path.Combine(actual,v));
    bool d=j<parts.Length-1,prior;
    if(x.packageNames.TryGetValue(rel,out prior)){Need(d&&prior);}else{
     Need(x.packageFolded.Add(rel));x.packageNames.Add(rel,d);
     if(d)x.Open(x.FinalName(actual),true,0,null,SR,false);else {
      var pin=x.HoldFile(actual,sizes[i],hashes[i]);if(n=="diagnostic-hub-setup-payload.json")x.descriptorPin=pin;
     }
    }
   }
   Need(total<=2147483648L+4194304L-sizes[i]);total+=sizes[i];
   if(n=="diagnostic-hub-setup-payload.json"){Need(sizes[i]>0&&sizes[i]<=4194304);descriptor=true;}
   if(n=="Diagnostic Hub.exe"){Need(sizes[i]>0);exe=true;}
  }
  Need(descriptor&&exe&&x.descriptorPin!=null);x.Inventory();ExactNames(stage,"payload");x.Stable(true);x.ready=true;return x;
 }
 public void AdmitBootstrap(string path){
  Need(ready&&!bootstrapReady&&!profileReady&&!metadataReady&&active==this);bootstrap=Local(path);
  Need(Path.GetDirectoryName(bootstrap)==Path.GetDirectoryName(stage)&&Path.GetFileName(bootstrap)=="HubRegistryTimingBootstrap-"+Path.GetFileName(stage).Substring("HubRegistryTiming-".Length));
  HoldDir(bootstrap,true);ExactNames(bootstrap);Stable(false);bootstrapReady=true;
 }
 public void AdmitProfileChannel(string p,string dest,string chan,long requestSize,string requestHash){
  Need(ready&&bootstrapReady&&!profileReady&&!metadataReady&&active==this);
  profile=Local(p);destination=Local(dest);channel=Local(chan);
  Need(Path.GetDirectoryName(destination)==profile&&Path.GetDirectoryName(channel)==profile&&
   Regex.IsMatch(Path.GetFileName(destination),@"\AHubRegistryTimingDestination-[a-f0-9]{32}\z")&&
   Regex.IsMatch(Path.GetFileName(channel),@"\AHubRegistryTimingChannel-[a-f0-9]{32}\z")&&destination!=channel);
  HoldDir(profile,true);parentPin=HoldDir(destination,false);HoldDir(channel,true);
  request=Path.Combine(channel,"setup-request.ini");response=Path.Combine(channel,"setup-response.ini");
  Need(requestSize>0&&requestSize<=16384);requestPin=HoldFile(request,requestSize,requestHash);
  ExactNames(destination);ExactNames(channel,"setup-request.ini");Stable(false);profileReady=true;
 }
 public void AdmitMetadata(string path,long size,string hash){
  Need(ready&&profileReady&&!metadataReady&&path==Path.Combine(stage,"registry-timing-plan.json")&&size>0&&size<=8192);
  metadata=path;metadataPin=HoldFile(path,size,hash);metadataReady=true;BeforeGrant();
 }
 public void BeforeGrant(){
  Need(ready&&profileReady&&metadataReady&&!post&&!closed);Stable(false);Inventory();
  ExactNames(stage,"payload","registry-timing-plan.json");ExactNames(destination);ExactNames(channel,"setup-request.ini");
  Need(descriptorPin!=null&&requestPin!=null&&metadataPin!=null&&
   Digest(descriptorPin,descriptorPin.Size)==descriptorPin.Hash&&Digest(requestPin,requestPin.Size)==requestPin.Hash&&
   Digest(metadataPin,metadataPin.Size)==metadataPin.Hash);
 }
 void ScratchTree(string dir,string prefix,int depth,ref int count){
  Need(depth<=24);foreach(string p in Directory.EnumerateFileSystemEntries(dir)){
   Need(++count<=4096);var info=File.GetAttributes(p);Need((info&FileAttributes.ReparsePoint)==0);
   bool d=(info&FileAttributes.Directory)!=0;
   string name=prefix+Path.GetFileName(p);scratchNames.Add(name,d);
   Open(FinalName(p),d,0,null,SR|SW,false);
   if(d)ScratchTree(p,name+"/",depth+1,ref count);
  }
 }
 void CheckScratch(string dir,string prefix,HashSet<string> seen){
  foreach(string p in Directory.EnumerateFileSystemEntries(dir)){
   string name=prefix+Path.GetFileName(p);bool d;Need(scratchNames.TryGetValue(name,out d)&&seen.Add(name));
   if(d)CheckScratch(p,name+"/",seen);
  }
 }
 void ScratchInventory(){var seen=new HashSet<string>(StringComparer.Ordinal);CheckScratch(scratch,"channel/",seen);CheckScratch(bootstrap,"bootstrap/",seen);Need(seen.Count==scratchNames.Count);}
 public byte[] AfterNormalWorkerClose(){
  Need(ready&&profileReady&&metadataReady&&!post&&!closed);Stable(true);Inventory();ExactNames(stage,"payload","registry-timing-plan.json");ExactNames(destination);
  int channels=0;foreach(string p in Directory.EnumerateFileSystemEntries(channel)){Need(++channels<=3);string n=Path.GetFileName(p);if(Regex.IsMatch(n,@"\Aworker-state-[A-Za-z0-9]{6}\z")){Need(scratch==null);scratch=p;}}Need(channels==3);
  Need(scratch!=null);ExactNames(channel,"setup-request.ini","setup-response.ini",Path.GetFileName(scratch));
  Open(FinalName(scratch),true,0,null,SR|SW,false);int count=0;ScratchTree(scratch,"channel/",0,ref count);ScratchTree(bootstrap,"bootstrap/",0,ref count);
  var file=Open(FinalName(response),false,0,null,SR,true);long size;Need(GetFileSizeEx(file.Handle,out size)&&size>0&&size<=65536);
  byte[] raw=ReadSmall(file,size);file.Size=size;file.Hash=Hash(raw);
  Stable(true);Inventory();ExactNames(destination);ExactNames(channel,"setup-request.ini","setup-response.ini",Path.GetFileName(scratch));
  ScratchInventory();post=true;return raw;
 }
 public void ReleaseAfterReviewedPostimage(){
  Need(ready&&post&&!closed);Stable(true);Inventory();ExactNames(destination);ExactNames(channel,"setup-request.ini","setup-response.ini",Path.GetFileName(scratch));ScratchInventory();
  foreach(var p in held){Need(CloseHandle(p.Handle.DangerousGetHandle()));p.Handle.SetHandleAsInvalid();}
  closed=true;active=null;
 }
}
