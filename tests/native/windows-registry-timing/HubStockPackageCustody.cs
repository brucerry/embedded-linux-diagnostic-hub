// Dormant independent stock directory postimage physical custody.
// No descriptor, setup, process, registry, write, network or product runtime.
// Reuses reviewed Win32 identity/handle pattern, separate from stock inspector.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public sealed class HubStockPackageCustody {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 const long MAX_TOTAL=2147483648L;
 const int MAX_FILES=20000,MAX_ENTRIES=40000,MAX_DEPTH=64,MAX_PATH=4096;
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
 sealed class Pin {public SafeFileHandle Handle;public string Final,Identity,Hash;public bool Directory;public uint Sharing;public long Size;public uint Dev;public ulong Ino;}
 public sealed class Row {public string Path;public long Bytes;public string SHA256;}
 public sealed class FingerprintResult {public int Count;public long Bytes;public string SHA256;}
 readonly string root,drive,volume;
 readonly uint serial;
 readonly List<Pin> held=new List<Pin>();
 readonly Dictionary<string,bool> names=new Dictionary<string,bool>(StringComparer.Ordinal);
 readonly HashSet<string> folded=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
 readonly List<Row> rows=new List<Row>();
 readonly HashSet<string> reserved=new HashSet<string>(new[]{
  "diagnostic-hub-setup-payload.json",".diagnostic-hub-installation.json",".diagnostic-hub-release.json",".diagnostic-hub-ownership.json","Uninstall Diagnostic Hub.exe"
 },StringComparer.OrdinalIgnoreCase);
 FingerprintResult expected;
 bool admissionAttempted,admitted,released,postimage;
 long aggregate;
 public bool Admitted {get{return admitted;}}
 public bool Released {get{return released;}}
 public int Count {get{Need(admitted);return expected.Count;}}
 public long Bytes {get{Need(admitted);return expected.Bytes;}}
 public string SHA256 {get{Need(admitted);return expected.SHA256;}}
 static Exception Refuse(){return new InvalidOperationException("Stock package physical custody refused.");}
 static void Need(bool ok){if(!ok)throw Refuse();}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool FoldEq(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 static bool Sha(string x){return x!=null&&x.Length==64&&Regex.IsMatch(x,@"\A[a-f0-9]{64}\z");}
 static void Component(string s){
  Need(!String.IsNullOrEmpty(s)&&s!="."&&s!=".."&&!FoldEq(s,".git")&&!s.StartsWith(" ")&&!s.EndsWith(" ")&&!s.EndsWith("."));
  foreach(char c in s)Need(c>=32&&c<=126&&"<>:\"\\/|?*~".IndexOf(c)<0);
  string stem=s.Split('.')[0].TrimEnd();
  Need(!Regex.IsMatch(stem,@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
 }
 static string Local(string p){
  Need(!String.IsNullOrEmpty(p)&&p.Length<=240&&p.Length>=4&&p[1]==':'&&p[2]=='\\'&&p.IndexOf('/')<0&&p.IndexOf(':',2)<0&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\"));
  foreach(string s in p.Substring(3).Split('\\'))Component(s);return p;
 }
 static string Volume(string d){var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(d,b,(uint)b.Capacity));string s=b.ToString();Need(s.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&s.EndsWith("\\"));return s;}
 string FinalName(string p){Need(FoldEq(Path.GetPathRoot(Local(p)),drive));return volume+p.Substring(3);}
 static string Final(SafeFileHandle h){var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,VOLUME_GUID);Need(n>0&&n<b.Capacity);return b.ToString();}
 bool ExactFinal(string got,string want){
  return got!=null&&want!=null&&got.Length>=volume.Length&&want.Length>=volume.Length&&FoldEq(got.Substring(0,volume.Length),volume)&&FoldEq(want.Substring(0,volume.Length),volume)&&Eq(got.Substring(volume.Length),want.Substring(volume.Length));
 }
 string Identity(Pin p,bool initial){
  var tags=new byte[8];var id=new byte[24];Legacy l=default(Legacy);
  Need(p.Handle!=null&&!p.Handle.IsInvalid&&!p.Handle.IsClosed&&GetFileInformationByHandleEx(p.Handle,9,tags,(uint)tags.Length)&&GetFileInformationByHandleEx(p.Handle,18,id,(uint)id.Length)&&GetFileInformationByHandle(p.Handle,out l));
  uint attr=BitConverter.ToUInt32(tags,0);Need((attr&RP)==0&&((attr&DIR)!=0)==p.Directory&&(l.Attributes&RP)==0&&((l.Attributes&DIR)!=0)==p.Directory);
  ulong ino=((ulong)l.IdHigh<<32)|l.IdLow;
  Need(ino>0&&l.Volume==serial&&BitConverter.ToUInt32(id,0)==serial&&BitConverter.ToUInt64(id,8)==ino&&BitConverter.ToUInt64(id,16)==0);
  if(!p.Directory)Need(l.Links==1);
  if(initial){p.Dev=l.Volume;p.Ino=ino;}else Need(p.Dev==l.Volume&&p.Ino==ino);
  return Hex(id);
 }
 static void Digest(Pin p,bool initial){
  long size,at;Need(GetFileSizeEx(p.Handle,out size)&&size>=0&&size<=MAX_TOTAL&&SetFilePointerEx(p.Handle,0,out at,0)&&at==0);
  if(initial)p.Size=size;else Need(p.Size==size);
  var buf=new byte[65536];long done=0;using(var sha=System.Security.Cryptography.SHA256.Create()){
   while(done<size){uint got,want=(uint)Math.Min(buf.Length,size-done);Need(ReadFile(p.Handle,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);
    sha.TransformBlock(buf,0,(int)got,buf,0);done+=got;}
   uint extra;Need(ReadFile(p.Handle,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.Handle,out at)&&at==size);
   sha.TransformFinalBlock(new byte[0],0,0);string digest=Hex(sha.Hash);
   if(initial)p.Hash=digest;else Need(Eq(p.Hash,digest));
  }
 }
 Pin Open(string final,bool directory,uint share){
  Need(held.Count<MAX_ENTRIES+128);
  var p=new Pin{Directory=directory,Sharing=share};held.Add(p); // provisional before acquisition
  p.Handle=CreateFileW(final,directory?RA:GR,share,IntPtr.Zero,OPEN,REPARSE|(directory?BACKUP:0),IntPtr.Zero);
  p.Identity=Identity(p,true);p.Final=Final(p.Handle);Need(ExactFinal(p.Final,final));
  if(!directory)Digest(p,true);Need(Identity(p,false)==p.Identity&&ExactFinal(Final(p.Handle),p.Final));return p;
 }
 void HoldRoot(){
  string f=volume;Open(f,true,SR|SW);
  string[] parts=root.Substring(3).Split('\\');
  for(int i=0;i<parts.Length;i++){if(!f.EndsWith("\\"))f+="\\";f+=parts[i];Open(f,true,i==parts.Length-1?SR:SR|SW);}
 }
 void Named(Pin p){
  Need(held.Count<MAX_ENTRIES+129);var q=new Pin{Directory=p.Directory,Sharing=p.Sharing};
  held.Add(q); // provisional before transient acquisition
  q.Handle=CreateFileW(p.Final,p.Directory?RA:GR,p.Sharing,IntPtr.Zero,OPEN,REPARSE|(p.Directory?BACKUP:0),IntPtr.Zero);
  q.Identity=Identity(q,true);Need(Eq(q.Identity,p.Identity)&&ExactFinal(Final(q.Handle),p.Final));
  q.Handle.Dispose();Need(q.Handle.IsClosed);held.RemoveAt(held.Count-1);
 }
 void Stable(){
  Need(!released&&FoldEq(Volume(drive),volume));int count=held.Count;
  for(int i=0;i<count;i++){Pin p=held[i];Need(Identity(p,false)==p.Identity&&ExactFinal(Final(p.Handle),p.Final));if(!p.Directory)Digest(p,false);
   Need(Identity(p,false)==p.Identity&&ExactFinal(Final(p.Handle),p.Final));Named(p);}Need(held.Count==count);
 }
 void WalkAcquire(string dir,string prefix,int depth){
  Need(depth<=MAX_DEPTH);
  foreach(string path in Directory.EnumerateFileSystemEntries(dir)){
   Need(names.Count<MAX_ENTRIES);string name=Path.GetFileName(path);Component(name);string rel=prefix+name;
   Need(rel.Length<=MAX_PATH&&folded.Add(rel)&&!names.ContainsKey(rel)&&!(prefix==""&&reserved.Contains(name)));
   FileAttributes attr=File.GetAttributes(path);Need((attr&FileAttributes.ReparsePoint)==0);
   bool isDir=(attr&FileAttributes.Directory)!=0;names.Add(rel,isDir);
   if(isDir){Open(FinalName(path),true,SR);WalkAcquire(path,rel+"/",depth+1);}
   else{Need(rows.Count<MAX_FILES);Pin pin=Open(FinalName(path),false,SR);Need(aggregate<=MAX_TOTAL-pin.Size);aggregate+=pin.Size;
    rows.Add(new Row{Path=rel,Bytes=pin.Size,SHA256=pin.Hash});}
  }
 }
 void WalkNames(string dir,string prefix,int depth,HashSet<string> seen){
  Need(depth<=MAX_DEPTH);
  foreach(string path in Directory.EnumerateFileSystemEntries(dir)){
   string rel=prefix+Path.GetFileName(path);bool d;Need(names.TryGetValue(rel,out d)&&seen.Add(rel));if(d)WalkNames(path,rel+"/",depth+1,seen);
  }
 }
 void Inventory(){var seen=new HashSet<string>(StringComparer.Ordinal);WalkNames(root,"",0,seen);Need(seen.Count==names.Count);}
 // Pure independent cross-language fingerprint, exact TS framing. Does not
 // replace stock manifest validation, raw held hashes or full name inventory.
 public static FingerprintResult Fingerprint(Row[] input){
  Need(input!=null&&input.Length>0&&input.Length<=MAX_FILES);
  var sorted=new List<Row>();var aliases=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);var dirs=new HashSet<string>(StringComparer.Ordinal);
  long total=0;
  foreach(Row row in input){
   Need(row!=null&&row.Path!=null&&row.Path.Length>0&&row.Path.Length<=MAX_PATH&&row.Bytes>=0&&row.Bytes<=MAX_TOTAL&&Sha(row.SHA256));
   string[] parts=row.Path.Split('/');Need(parts.Length>0&&parts.Length<=MAX_DEPTH);string prefix="";
   for(int i=0;i<parts.Length;i++){Component(parts[i]);prefix+=(i==0?"":"/")+parts[i];bool dir=i<parts.Length-1;string previous;
    if(aliases.TryGetValue(prefix,out previous))Need(Eq(previous,prefix)&&dir&&dirs.Contains(prefix));
    else{aliases.Add(prefix,prefix);if(dir)dirs.Add(prefix);}}
   Need(total<=MAX_TOTAL-row.Bytes);total+=row.Bytes;sorted.Add(row);
  }
  sorted.Sort((x,y)=>StringComparer.Ordinal.Compare(x.Path,y.Path)); // strict ASCII order
  using(var sha=System.Security.Cryptography.SHA256.Create()){
   byte[] domain=Encoding.ASCII.GetBytes("HUB-STOCK-DIRECTORY-INVENTORY-V1\0");sha.TransformBlock(domain,0,domain.Length,domain,0);
   foreach(Row x in sorted){
    byte[] raw=Encoding.ASCII.GetBytes(x.Path.Length.ToString(CultureInfo.InvariantCulture)+"\0"+x.Path+"\0"+x.Bytes.ToString(CultureInfo.InvariantCulture)+"\0"+x.SHA256+"\0");
    sha.TransformBlock(raw,0,raw.Length,raw,0);
   }
   sha.TransformFinalBlock(new byte[0],0,0);return new FingerprintResult{Count=sorted.Count,Bytes=total,SHA256=Hex(sha.Hash)};
  }
 }
 public HubStockPackageCustody(string workspace){
  string ws=Local(workspace);root=Local(Path.Combine(ws,"release","win-unpacked"));Need(Eq(Path.GetDirectoryName(root),Path.Combine(ws,"release")));
  drive=Path.GetPathRoot(root);Need(GetDriveTypeW(drive)==3);volume=Volume(drive);
  var fs=new StringBuilder(32);uint max,flags,ser;Need(GetVolumeInformationW(drive,null,0,out ser,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));serial=ser;
 }
 public void Admit(){
  Need(!admissionAttempted&&!admitted&&!released);admissionAttempted=true;
  HoldRoot();WalkAcquire(root,"",0);
  bool exe=false,asar=false;
  foreach(Row row in rows){if(row.Path=="Diagnostic Hub.exe")exe=row.Bytes>0;if(row.Path=="resources/app.asar")asar=row.Bytes>0;}
  Need(exe&&asar);
  expected=Fingerprint(rows.ToArray());Need(expected.Bytes==aggregate);Inventory();Stable();admitted=true;
 }
 public void Recheck(int count,long bytes,string fingerprint){
  Need(admitted&&!released&&count==expected.Count&&bytes==expected.Bytes&&Eq(fingerprint,expected.SHA256));
  Inventory();Stable();FingerprintResult now=Fingerprint(rows.ToArray());
  Need(now.Count==expected.Count&&now.Bytes==expected.Bytes&&Eq(now.SHA256,expected.SHA256));postimage=true;
 }
 public void ReleaseAfterReviewed(){
  Need(admitted&&!released&&postimage);Inventory();Stable();
  for(int i=held.Count-1;i>=0;i--){Pin p=held[i];Need(p.Handle!=null&&!p.Handle.IsInvalid&&!p.Handle.IsClosed);p.Handle.Dispose();Need(p.Handle.IsClosed);}
  released=true;
 }
}
