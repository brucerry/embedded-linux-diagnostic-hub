// Dormant in-process stock source custody: no process, write, registry or network.
// Adapted from independently reviewed KtmRegistryTimingCustody physical pins.
// Caller supplies independently observed exact HEAD and tree, never selected
// from index itself. Actual activation and native compatibility are unproved.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public sealed class HubStockSourceCustody {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 const int MAX_INDEX=16777216,MAX_FILES=20000,MAX_PATH=4096,MAX_DEPTH=64;
 const long MAX_TOTAL=2147483648L;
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
 sealed class Pin {public SafeFileHandle Handle;public string Final,Identity,Hash,Blob;public bool Directory;public long Size;public uint Dev;public ulong Ino;}
 public sealed class Entry {public string Name,Mode,Oid;}
 sealed class Item {public string Name,Mode,Oid;public Dictionary<string,Item> Children;}
 readonly string workspace,commit,tree,drive,volume;
 readonly uint serial;
 readonly List<Pin> held=new List<Pin>();
 readonly Dictionary<string,Pin> pins=new Dictionary<string,Pin>(StringComparer.Ordinal);
 readonly Dictionary<string,bool> tracked=new Dictionary<string,bool>(StringComparer.Ordinal);
 readonly HashSet<string> folded=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
 readonly List<Entry> entries=new List<Entry>();
 readonly string[] generated={"node_modules","dist","dist-electron","release"};
 string inspectorRelative;
 bool admitted,released,admissionAttempted;
 int stage;
 long total;
 public string Workspace {get{return workspace;}}
 public string Commit {get{return commit;}}
 public string Tree {get{return tree;}}
 public bool Admitted {get{return admitted;}}
 public bool Released {get{return released;}}
 public int Stage {get{return stage;}}
 static Exception Refuse(){return new InvalidOperationException("Stock physical source custody refused.");}
 static void Need(bool ok){if(!ok)throw Refuse();}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool FoldEq(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 static bool Oid(string x){return x!=null&&x.Length==40&&Regex.IsMatch(x,@"\A[a-f0-9]{40}\z")&&x!=new string('0',40);}
 static bool Sha(string x){return x!=null&&x.Length==64&&Regex.IsMatch(x,@"\A[a-f0-9]{64}\z");}
 static byte[] FromHex(string x){Need(Oid(x));var b=new byte[20];for(int i=0;i<20;i++)b[i]=Byte.Parse(x.Substring(i*2,2),NumberStyles.HexNumber,CultureInfo.InvariantCulture);return b;}
 static void Component(string s){
  Need(!String.IsNullOrEmpty(s)&&s!="."&&s!=".."&&!FoldEq(s,".git")&&!s.StartsWith(" ")&&!s.EndsWith(" ")&&!s.EndsWith("."));
  foreach(char c in s)Need(c>=32&&c<=126&&"<>:\"\\/|?*~".IndexOf(c)<0);
  string stem=s.Split('.')[0].TrimEnd();
  Need(!Regex.IsMatch(stem,@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
 }
 static string Local(string p){
  Need(!String.IsNullOrEmpty(p)&&p.Length<=240&&p.Length>=4&&p[1]==':'&&p[2]=='\\'&&p.IndexOf('/')<0&&p.IndexOf(':',2)<0&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\"));
  foreach(string s in p.Substring(3).Split('\\')){if(FoldEq(s,".git"))Need(Eq(s,".git"));else Component(s);}return p;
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
 static byte[] ReadBounded(Pin p,int cap){
  long size,at;Need(GetFileSizeEx(p.Handle,out size)&&size>0&&size<=cap&&SetFilePointerEx(p.Handle,0,out at,0)&&at==0);
  var raw=new byte[(int)size];int done=0;var buf=new byte[65536];
  while(done<raw.Length){uint got,want=(uint)Math.Min(buf.Length,raw.Length-done);Need(ReadFile(p.Handle,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);Buffer.BlockCopy(buf,0,raw,done,(int)got);done+=(int)got;}
  uint extra;Need(ReadFile(p.Handle,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.Handle,out at)&&at==size);return raw;
 }
 static void Digest(Pin p,bool init){
  long size,at;Need(GetFileSizeEx(p.Handle,out size)&&size>=0&&size<=MAX_TOTAL&&SetFilePointerEx(p.Handle,0,out at,0)&&at==0);
  if(init)p.Size=size;else Need(p.Size==size);
  var buf=new byte[65536];long done=0;
  using(var git=SHA1.Create())using(var sha=SHA256.Create()){
   byte[] prefix=Encoding.ASCII.GetBytes("blob "+size.ToString(CultureInfo.InvariantCulture)+"\0");
   git.TransformBlock(prefix,0,prefix.Length,prefix,0);
   while(done<size){uint got,want=(uint)Math.Min(buf.Length,size-done);Need(ReadFile(p.Handle,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);
    git.TransformBlock(buf,0,(int)got,buf,0);sha.TransformBlock(buf,0,(int)got,buf,0);done+=got;}
   uint extra;Need(ReadFile(p.Handle,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.Handle,out at)&&at==size);
   git.TransformFinalBlock(new byte[0],0,0);sha.TransformFinalBlock(new byte[0],0,0);
   string blob=Hex(git.Hash),digest=Hex(sha.Hash);
   if(init){if(p.Blob!=null)Need(Eq(p.Blob,blob));p.Blob=blob;p.Hash=digest;}else Need(Eq(blob,p.Blob)&&Eq(digest,p.Hash));
  }
 }
 Pin Open(string final,bool directory,string blob){
  Need(held.Count<28000&&!pins.ContainsKey(final));
  var p=new Pin{Directory=directory,Blob=blob};held.Add(p);pins.Add(final,p); // provisional ownership
  p.Handle=CreateFileW(final,directory?RA:GR,directory?(SR|SW):SR,IntPtr.Zero,OPEN,REPARSE|(directory?BACKUP:0),IntPtr.Zero);
  p.Identity=Identity(p,true);p.Final=Final(p.Handle);Need(ExactFinal(p.Final,final));
  if(!directory)Digest(p,true);
  Need(Identity(p,false)==p.Identity&&ExactFinal(Final(p.Handle),p.Final));
  return p;
 }
 Pin HoldDirectory(string path){
  Local(path);Need(FoldEq(Path.GetPathRoot(path),drive));string f=volume;Pin p;
  if(!pins.TryGetValue(f,out p))p=Open(f,true,null);else Need(p.Directory);
  foreach(string part in path.Substring(3).Split('\\')){
   if(!f.EndsWith("\\"))f+="\\";f+=part;
   if(!pins.TryGetValue(f,out p))p=Open(f,true,null);else Need(p.Directory);
  }return p;
 }
 Pin HoldFile(string path,string blob){HoldDirectory(Path.GetDirectoryName(Local(path)));return Open(FinalName(path),false,blob);}
 void Named(Pin p){
  // Reopen the exact same named object, checking full identity and case-sensitive
  // suffix. Transient read handle is closed only after known exact acquisition.
  Need(held.Count<28001);var q=new Pin{Directory=p.Directory};
  held.Add(q); // provisional custody before transient acquisition, until known closed
  q.Handle=CreateFileW(p.Final,p.Directory?RA:GR,p.Directory?(SR|SW):SR,IntPtr.Zero,OPEN,REPARSE|(p.Directory?BACKUP:0),IntPtr.Zero);
  q.Identity=Identity(q,true);Need(Eq(q.Identity,p.Identity)&&ExactFinal(Final(q.Handle),p.Final));
  q.Handle.Dispose();Need(q.Handle.IsClosed);held.RemoveAt(held.Count-1);
 }
 void Stable(){
  Need(!released&&FoldEq(Volume(drive),volume));
  int count=held.Count;
  for(int i=0;i<count;i++){
   Pin p=held[i];Need(Identity(p,false)==p.Identity&&ExactFinal(Final(p.Handle),p.Final));
   if(!p.Directory)Digest(p,false);
   Need(Identity(p,false)==p.Identity&&ExactFinal(Final(p.Handle),p.Final));Named(p);
  }Need(held.Count==count);
 }
 static uint U32(byte[] b,int i){Need(i>=0&&i+4<=b.Length);return ((uint)b[i]<<24)|((uint)b[i+1]<<16)|((uint)b[i+2]<<8)|b[i+3];}
 static int U16(byte[] b,int i){Need(i>=0&&i+2<=b.Length);return (b[i]<<8)|b[i+1];}
 static byte[] Slice(byte[] b,int start,int n){Need(start>=0&&n>=0&&start+n<=b.Length);var x=new byte[n];Buffer.BlockCopy(b,start,x,0,n);return x;}
 static string ASCII(byte[] b,int start,int n){for(int i=start;i<start+n;i++)Need(b[i]>=32&&b[i]<=126);return Encoding.ASCII.GetString(b,start,n);}
 static void Add(Item root,Entry row){
  string[] parts=row.Name.Split('/');Need(parts.Length>0&&parts.Length<=MAX_DEPTH);Item dir=root;
  for(int i=0;i<parts.Length;i++){string s=parts[i];Component(s);string k=s.ToLowerInvariant();Item x;
   if(i==parts.Length-1){Need(!dir.Children.ContainsKey(k));dir.Children.Add(k,new Item{Name=s,Mode=row.Mode,Oid=row.Oid});}
   else if(dir.Children.TryGetValue(k,out x)){Need(x.Children!=null&&Eq(x.Name,s));dir=x;}
   else{var child=new Item{Name=s,Children=new Dictionary<string,Item>(StringComparer.Ordinal)};dir.Children.Add(k,child);dir=child;}
  }
 }
 static string TreeHash(Item dir){
  var items=new List<Item>(dir.Children.Values);
  items.Sort((x,y)=>StringComparer.Ordinal.Compare(x.Name+(x.Children!=null?"/":""),y.Name+(y.Children!=null?"/":"")));
  using(var ms=new MemoryStream()){
   foreach(Item item in items){string mode=item.Children==null?item.Mode:"40000",id=item.Children==null?item.Oid:TreeHash(item);
    byte[] head=Encoding.ASCII.GetBytes(mode+" "+item.Name+"\0"),raw=FromHex(id);ms.Write(head,0,head.Length);ms.Write(raw,0,raw.Length);}
   byte[] body=ms.ToArray(),prefix=Encoding.ASCII.GetBytes("tree "+body.Length.ToString(CultureInfo.InvariantCulture)+"\0");
   using(var hash=SHA1.Create()){hash.TransformBlock(prefix,0,prefix.Length,prefix,0);hash.TransformFinalBlock(body,0,body.Length);return Hex(hash.Hash);}
  }
 }
 // Pure port of the independently reviewed alias-corrected Git index roster.
 // Only regular stage-0 full index v2/v3, never sparse/split/extended or aliases.
 public static Entry[] ParseIndex(byte[] bytes,byte[] head,string expectedCommit,string expectedTree){
  Need(Oid(expectedCommit)&&Oid(expectedTree)&&head!=null&&(Eq(Encoding.ASCII.GetString(head),expectedCommit+"\n")||Eq(Encoding.ASCII.GetString(head),expectedCommit+"\r\n")));
  foreach(byte x in head)Need(x<128);
  Need(bytes!=null&&bytes.Length>=96&&bytes.Length<=MAX_INDEX);int end=bytes.Length-20;
  using(var sha=SHA1.Create())Need(Eq(Hex(sha.ComputeHash(bytes,0,end)),Hex(Slice(bytes,end,20))));
  Need(U32(bytes,0)==0x44495243);uint version=U32(bytes,4),count=U32(bytes,8);Need((version==2||version==3)&&count>0&&count<=MAX_FILES);
  int at=12;string prev=null;var root=new Item{Children=new Dictionary<string,Item>(StringComparer.Ordinal)};var rows=new List<Entry>();
  for(int i=0;i<count;i++){
   int start=at;Need(start+62<end);uint mode=U32(bytes,start+24);Need(mode==0x81a4||mode==0x81ed);
   string id=Hex(Slice(bytes,start+40,20));Need(Oid(id));int flags=U16(bytes,start+60);Need((flags&0xf000)==0);
   int ns=start+62,nul=ns;while(nul<end&&bytes[nul]!=0&&nul-ns<=MAX_PATH)nul++;
   Need(nul>ns&&nul<end&&bytes[nul]==0&&nul-ns<=MAX_PATH);string name=ASCII(bytes,ns,nul-ns);
   Need((flags&0xfff)==Math.Min(name.Length,0xfff)&&(prev==null||StringComparer.Ordinal.Compare(prev,name)<0));prev=name;
   int next=start+((62+name.Length+1+7)/8)*8;Need(next>nul&&next<=end);
   for(int j=nul;j<next;j++)Need(bytes[j]==0);
   var row=new Entry{Name=name,Mode=mode==0x81a4?"100644":"100755",Oid=id};Add(root,row);rows.Add(row);at=next;
  }
  var ext=new HashSet<string>(StringComparer.Ordinal);
  while(at<end){Need(at+8<=end);string sig=ASCII(bytes,at,4);Need(Regex.IsMatch(sig,@"\A[A-Z][A-Za-z0-9]{3}\z")&&ext.Add(sig)&&ext.Count<=32);
   uint n=U32(bytes,at+4);Need(n<=end-at-8);at+=8+(int)n;}
  Need(at==end&&Eq(TreeHash(root),expectedTree));return rows.ToArray();
 }
 public HubStockSourceCustody(string ws,string expectedCommit,string expectedTree){
  workspace=Local(ws);commit=expectedCommit;tree=expectedTree;Need(Oid(commit)&&Oid(tree));
  drive=Path.GetPathRoot(workspace);Need(GetDriveTypeW(drive)==3);volume=Volume(drive);
  var fs=new StringBuilder(32);uint max,flags,ser;Need(GetVolumeInformationW(drive,null,0,out ser,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));serial=ser;
 }
 public void Admit(){
  Need(!admissionAttempted&&!admitted&&!released);admissionAttempted=true;
  HoldDirectory(workspace);string git=Path.Combine(workspace,".git");HoldDirectory(git);
  Pin head=HoldFile(Path.Combine(git,"HEAD"),null),index=HoldFile(Path.Combine(git,"index"),null);
  byte[] h=ReadBounded(head,128),b=ReadBounded(index,MAX_INDEX);
  foreach(Entry row in ParseIndex(b,h,commit,tree)){
   entries.Add(row);string[] parts=row.Name.Split('/');string rel="",actual=workspace;
   for(int j=0;j<parts.Length;j++){
    string v=parts[j];Component(v);rel+=(j==0?"":"/")+v;actual=Local(Path.Combine(actual,v));bool d=j<parts.Length-1,prior;
    if(tracked.TryGetValue(rel,out prior)){Need(d&&prior);}
    else{Need(folded.Add(rel));tracked.Add(rel,d);if(d)HoldDirectory(actual);else{Pin p=HoldFile(actual,row.Oid);Need(total<=MAX_TOTAL-p.Size);total+=p.Size;}}
   }
  }
  foreach(string role in generated)Need(!folded.Contains(role));
  Need(!folded.Contains(".git")&&!folded.Contains("electron-builder.env")&&!folded.Contains("electron/registry-timing-private.ts"));
  stage=0;Inventory();Stable();admitted=true;
 }
 void Walk(string dir,string prefix,HashSet<string> seen){
  foreach(string path in Directory.EnumerateFileSystemEntries(dir)){
   string name=Path.GetFileName(path),rel=prefix+name;
   if(prefix==""&&name==".git")continue; // held HEAD/index; never inspect config/credentials
   if(prefix==""&&Array.IndexOf(generated,name)>=0){int idx=Array.IndexOf(generated,name);Need(GeneratedExpected(idx));continue;}
   if(inspectorRelative!=null&&Eq(rel,inspectorRelative))continue;
   bool d;Need(tracked.TryGetValue(rel,out d)&&seen.Add(rel));
   if(d)Walk(path,rel+"/",seen);
  }
 }
 bool GeneratedExpected(int idx){return idx==0?stage>=1:idx==3?stage>=3:stage>=2;}
 void Inventory(){
  var seen=new HashSet<string>(StringComparer.Ordinal);Walk(workspace,"",seen);Need(seen.Count==tracked.Count);
  for(int i=0;i<generated.Length;i++){
   string path=Path.Combine(workspace,generated[i]);bool exists=Directory.Exists(path)||File.Exists(path);
   Need(exists==GeneratedExpected(i));if(exists)HoldDirectory(path);
  }
 }
 public void Recheck(){Need(admitted&&!released);Inventory();Stable();}
 public void Advance(int next){
  Need(admitted&&!released&&next==stage+1&&next<=3);stage=next;Inventory();Stable();
 }
 // Only the one independently reviewed private active inspector source copy may
 // be added, after stock build/package closure. No other untracked source role.
 public void AdmitInspectorCopy(string expectedSha,long expectedSize){
  Need(admitted&&!released&&stage==3&&inspectorRelative==null&&Sha(expectedSha)&&expectedSize>0&&expectedSize<=65536);
  inspectorRelative="tests/native/windows-registry-timing/stock-directory-inspect.active.mts";
  Need(!folded.Contains(inspectorRelative));string path=Path.Combine(workspace,inspectorRelative.Replace('/','\\'));
  Pin p=HoldFile(path,null);Need(p.Size==expectedSize&&Eq(p.Hash,expectedSha));Inventory();Stable();
 }
 public void ReleaseAfterReviewed(){
  Need(admitted&&!released&&stage==3&&inspectorRelative!=null);Inventory();Stable();
  for(int i=held.Count-1;i>=0;i--){Pin p=held[i];Need(p.Handle!=null&&!p.Handle.IsInvalid&&!p.Handle.IsClosed);p.Handle.Dispose();Need(p.Handle.IsClosed);}
  released=true;
 }
}
