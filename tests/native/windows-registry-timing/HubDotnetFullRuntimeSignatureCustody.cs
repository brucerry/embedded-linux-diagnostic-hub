// Full authenticated runtime archive held signature coverage. No process/runtime execution.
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

public sealed class HubDotnetFullRuntimeSignatureCustody {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 static readonly bool FullRuntimeSignatureCustodyApproved=true;
 // Separate runtime launch role comparison remains dormant; no process or runtime admission.
 static readonly bool RuntimeLaunchRoleObservationApproved=false;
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
 static readonly string[] Dirs={"","runtime",@"runtime\host",@"runtime\host\fxr",@"runtime\host\fxr\10.0.16",@"runtime\shared",@"runtime\shared\Microsoft.NETCore.App",@"runtime\shared\Microsoft.NETCore.App\10.0.16"};
 readonly Dictionary<string,HashSet<string>> roster=new Dictionary<string,HashSet<string>>(StringComparer.Ordinal);
 readonly HashSet<string> allIds=new HashSet<string>(StringComparer.Ordinal);
 string root,drive,guid;uint serial;
 bool begun,observed,closed,allKnownObserved;long until;
 public string LastPhase {get;private set;}="entry";
 string[] admittedPaths,admittedKinds;
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Full runtime data custody refused.");}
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
 void Keep(Pin p){
  try{Need(held.Count<544&&allIds.Add(p.Id));held.Add(p);known.Add(p.Final,p);}
  catch{if(!held.Contains(p))p.H.Dispose();throw;}
 }
 void HoldPath(string dos,bool dir,long bytes=0,string sha=null){
  Need(Eq(drive,Path.GetPathRoot(Local(dos))));
  string final=guid;Pin p;
  if(!known.TryGetValue(final,out p)){p=Open(final,true,0,null,final,false);Keep(p);}
  string[] parts=dos.Substring(3).Split('\\');
  for(int i=0;i<parts.Length;i++){
   if(!final.EndsWith("\\"))final+="\\";final+=parts[i];bool d=i<parts.Length-1||dir;
   if(known.TryGetValue(final,out p)){Need(p.Directory==d&&(d||(p.Bytes==bytes&&Eq(p.Digest,sha))));}
   else{Need(held.Count<544&&(d||(bytes>0&&sha!=null&&Regex.IsMatch(sha,@"\A[a-f0-9]{64}\z"))));p=Open(final,d,d?0:bytes,d?null:sha,final,!d);Keep(p);}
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
 void Roster(string relative,HashSet<string> expected){
  Pin p=FixedPin(relative.Length==0?root:root+"\\"+relative);Need(p.Directory);Recheck(p);
  var names=new HashSet<string>(StringComparer.Ordinal);
  foreach(string child in Directory.EnumerateFileSystemEntries(p.Final)){
   Live();string leaf=Path.GetFileName(child);Need(Eq(child,p.Final+"\\"+leaf)&&expected.Contains(leaf)&&names.Count<expected.Count&&names.Add(leaf));
  }
  Need(names.Count==expected.Count);Recheck(p);
 }
 void Inventory(){
  Map();foreach(string dir in Dirs)Roster(dir,roster[dir]);Map();
 }
 void CheckDos(Pin p,string dos){
  Map();Pin q=Open(dos,p.Directory,p.Bytes,p.Digest,p.Final,!p.Directory);
  try{Need(Eq(q.Id,p.Id)&&Eq(q.Final,p.Final)&&Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));}finally{q.H.Dispose();}
  Map();
 }
 void Stable(){Live();Need(!closed&&held.Count>Dirs.Length&&held.Count<=544&&allIds.Count==held.Count);Map();foreach(Pin p in held)Recheck(p);Inventory();Map();Live();}
 static bool AllowedFile(string path){
  if(path==@"runtime\dotnet.exe"||path==@"runtime\LICENSE.txt"||path==@"runtime\ThirdPartyNotices.txt"||path==@"runtime\host\fxr\10.0.16\hostfxr.dll")return true;
  const string prefix=@"runtime\shared\Microsoft.NETCore.App\10.0.16\";
  if(!path.StartsWith(prefix,StringComparison.Ordinal))return false;
  string leaf=path.Substring(prefix.Length);
  return leaf==".version"||Regex.IsMatch(leaf,@"\A[A-Za-z0-9._-]{1,170}\.(dll|exe|json|txt|xml)\z");
 }
 void BuildRoster(string[] paths,long[] bytes,string[] sha){
  Need(paths!=null&&bytes!=null&&sha!=null&&paths.Length>=5&&paths.Length<=512&&bytes.Length==paths.Length&&sha.Length==paths.Length);
  foreach(string d in Dirs)roster.Add(d,new HashSet<string>(StringComparer.Ordinal));
  foreach(string d in Dirs)if(d.Length>0){string par=Path.GetDirectoryName(d)??"";Need(roster.ContainsKey(par)&&roster[par].Add(Path.GetFileName(d)));}
  var folded=new HashSet<string>(StringComparer.OrdinalIgnoreCase);long total=0;string before=null;
  for(int i=0;i<paths.Length;i++){
   string p=paths[i];Need(p!=null&&p.Length<=240&&AllowedFile(p)&&folded.Add(p)&&(before==null||StringComparer.Ordinal.Compare(before,p)<0)&&bytes[i]>0&&bytes[i]<=67108864L&&total<=536870912L-bytes[i]&&sha[i]!=null&&Regex.IsMatch(sha[i],@"\A[a-f0-9]{64}\z"));
   string par=Path.GetDirectoryName(p);Need(roster.ContainsKey(par)&&roster[par].Add(Path.GetFileName(p)));total+=bytes[i];before=p;
  }
  Need(folded.Contains(@"runtime\dotnet.exe")&&folded.Contains(@"runtime\host\fxr\10.0.16\hostfxr.dll")&&folded.Contains(@"runtime\shared\Microsoft.NETCore.App\10.0.16\coreclr.dll")&&folded.Contains(@"runtime\shared\Microsoft.NETCore.App\10.0.16\hostpolicy.dll")&&folded.Contains(@"runtime\shared\Microsoft.NETCore.App\10.0.16\clrjit.dll"));
 }
 // Caller supplies exact authenticated archive relative paths/hashes/sizes and structural PE kinds; one cache-only verification per PE.
 public HubDotnetFullRuntimeSignatureAudit.Observation[] Observe(string privateRoot,string[] paths,long[] bytes,string[] sha,string[] kinds,long outerUntil){
  Need(FullRuntimeSignatureCustodyApproved&&!begun&&!observed&&!closed&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
  begun=true;long now=Stopwatch.GetTimestamp();Need(outerUntil>now&&outerUntil-now<=Stopwatch.Frequency*240L);until=outerUntil;root=Local(privateRoot);Need(Regex.IsMatch(root,@"\\HubStockDotnetFullRuntimeSignature-[1-9][0-9]*-1\z"));
  LastPhase="roster";BuildRoster(paths,bytes,sha);Need(kinds!=null&&kinds.Length==paths.Length);
  admittedPaths=(string[])paths.Clone();admittedKinds=(string[])kinds.Clone();int peCount=0;
  for(int i=0;i<admittedPaths.Length;i++){
   bool pe=admittedPaths[i].EndsWith(".dll",StringComparison.Ordinal)||admittedPaths[i].EndsWith(".exe",StringComparison.Ordinal);
   Need(pe?(admittedKinds[i]=="native"||admittedKinds[i]=="managed"):admittedKinds[i]=="data");if(pe)peCount++;
  }Need(peCount>=5&&peCount<=512);
  drive=Path.GetPathRoot(root);uint max,flags;var fs=new StringBuilder(32);
  Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));
  LastPhase="volume";guid=GuidNow();Map();
  LastPhase="hold-dirs";foreach(string d in Dirs){string dos=d.Length==0?root:root+"\\"+d;HoldPath(dos,true);CheckDos(FixedPin(dos),dos);}
  LastPhase="hold-files";for(int i=0;i<admittedPaths.Length;i++){Live();string dos=root+"\\"+admittedPaths[i];HoldPath(dos,false,bytes[i],sha[i]);CheckDos(FixedPin(dos),dos);}
  LastPhase="pre-signature-stable";Stable();
  var result=new HubDotnetFullRuntimeSignatureAudit.Observation[peCount];int k=0;
  for(int i=0;i<admittedPaths.Length;i++){
   if(admittedKinds[i]=="data")continue;
   LastPhase="signature-r"+i.ToString(System.Globalization.CultureInfo.InvariantCulture);
   Map();string dos=root+"\\"+admittedPaths[i];Pin p=FixedPin(dos);Need(!p.Directory);Recheck(p);
   Pin q=Open(dos,false,p.Bytes,p.Digest,p.Final,true);
   try{
    Need(Eq(q.Id,p.Id));Live();result[k]=HubDotnetFullRuntimeSignatureAudit.Observe(dos,p.H,p.Digest);Live();
    Need(result[k]!=null&&Eq(Identity(q),p.Id)&&Eq(Final(q),p.Final));Digest(q);Recheck(p);k++;
   }finally{q.H.Dispose();}
   Map();
  }
  LastPhase="post-signature-stable";Need(k==peCount);Stable();
  int nativeKnown=0,managedKnown=0,seen=0;bool everyKnown=true;
  for(int i=0;i<admittedPaths.Length;i++){
   if(admittedKinds[i]=="data")continue;
   var o=result[seen++];bool known=o!=null&&Eq(o.Category,"selected-microsoft-publisher")&&o.SelectedSignatureWindowsTrusted&&o.MicrosoftPublisher&&!o.IndependentSignerPin&&!o.RuntimeQualified;
   everyKnown=everyKnown&&known;
   if(known&&admittedKinds[i]=="native")nativeKnown++;
   if(known&&admittedKinds[i]=="managed")managedKnown++;
  }
  allKnownObserved=everyKnown&&seen==188&&nativeKnown==16&&managedKnown==172;
  observed=true;LastPhase="complete";return result;
 }
 public bool Observed {get{return observed&&!closed;}}
 // The existing caller must still independently enforce the exact selected/extra role facts and strict counts.
 // No caller-supplied success boolean, arbitrary path discovery or loaded-memory claim.
 public void CheckRuntimeLaunchNamedImage(string actualNamedImage){
  Need(RuntimeLaunchRoleObservationApproved&&Observed&&allKnownObserved);Stable();
  string expected=root+@"\runtime\dotnet.exe";Pin p=FixedPin(expected);
  Need(!p.Directory&&Fold(Local(actualNamedImage),expected));CheckDos(p,actualNamedImage);Stable();
 }
 public void CheckRuntimeLaunchRoleIndices(int[] nativeIndices,int[] managedIndices){
  Need(RuntimeLaunchRoleObservationApproved&&Observed&&allKnownObserved);
  Need(nativeIndices!=null&&managedIndices!=null&&nativeIndices.Length>0&&nativeIndices.Length<=16&&managedIndices.Length>0&&managedIndices.Length<=172);
  int before=-1;foreach(int i in nativeIndices){Need(i>before&&i<admittedPaths.Length&&Eq(admittedKinds[i],"native"));before=i;}
  before=-1;foreach(int i in managedIndices){Need(i>before&&i<admittedPaths.Length&&Eq(admittedKinds[i],"managed"));before=i;}
  Stable();
  foreach(int i in nativeIndices){string dos=root+"\\"+admittedPaths[i];CheckDos(FixedPin(dos),dos);}
  foreach(int i in managedIndices){string dos=root+"\\"+admittedPaths[i];CheckDos(FixedPin(dos),dos);}
  Stable();
 }

 public void CloseAfterObservation(){Need(Observed);Stable();Close();}
 public void CloseRefused(){Need(begun&&!closed);observed=false;Close();}
 void Close(){for(int i=held.Count-1;i>=0;i--){held[i].H.Dispose();Need(held[i].H.IsClosed);}held.Clear();known.Clear();allIds.Clear();roster.Clear();admittedPaths=null;admittedKinds=null;closed=true;}
}
