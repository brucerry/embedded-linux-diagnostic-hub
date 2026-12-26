// Dormant fixed controller outputs and private receipt custody. No creation, process/runtime launch, or output disclosure.
// Reuses reviewed canonical NTFS hold/reopen/digest/roster mechanics.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal sealed class HubDotnetRuntimeLaunchOutputs {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
 static readonly bool RuntimeLaunchOutputsApproved=false;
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
 static readonly string[] Dirs={"","scratch"};
 static readonly string[] Files={"HubStockRuntimeReadOnly.dll","HubStockRuntimeReadOnly.runtimeconfig.json","HubStockRuntimeReadOnly.deps.json"};
 const string Receipt="observation.receipt";
 readonly Dictionary<string,HashSet<string>> roster=new Dictionary<string,HashSet<string>>(StringComparer.Ordinal);
 readonly HashSet<string> allIds=new HashSet<string>(StringComparer.Ordinal);
 string root,drive,guid;uint serial;
 bool begun,observed,closed,receiptRead;long until;
 SecurityIdentifier owner;
 string nonce;
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Runtime launch output custody refused.");}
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
  try{Need(held.Count<64&&allIds.Add(p.Id));held.Add(p);known.Add(p.Final,p);}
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
   else{Need(held.Count<64&&(d||(bytes>0&&sha!=null&&Regex.IsMatch(sha,@"\A[a-f0-9]{64}\z"))));p=Open(final,d,d?0:bytes,d?null:sha,final,!d);Keep(p);}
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
 void Stable(){Live();Need(!closed&&held.Count>Dirs.Length&&held.Count<=64&&allIds.Count==held.Count);Map();foreach(Pin p in held)Recheck(p);Inventory();Map();Live();}

 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint GetSystemWindowsDirectoryW(StringBuilder buffer,uint chars);
 static void Context(){Need(RuntimeLaunchOutputsApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8);}
 static DirectorySecurity DirAcl(string path){return FileSystemAclExtensions.GetAccessControl(new DirectoryInfo(path),AccessControlSections.Owner|AccessControlSections.Access);}
 static FileSecurity FileAcl(string path){return FileSystemAclExtensions.GetAccessControl(new FileInfo(path),AccessControlSections.Owner|AccessControlSections.Access);}
 void RecheckIdentityOnly(Pin p,string named){
  Map();Need(p!=null&&Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
  long size; if(!p.Directory)Need(p.Bytes>0&&GetFileSizeEx(p.H,out size)&&size==p.Bytes);
  Pin q=Open(named,p.Directory,p.Bytes,p.Digest,p.Final,false);
  try{
   Need(Eq(q.Id,p.Id)&&Eq(q.Final,p.Final));
   if(!p.Directory)Need(GetFileSizeEx(q.H,out size)&&size==p.Bytes);
   Need(Eq(Identity(q),p.Id)&&Eq(Final(q),p.Final));
  }finally{q.H.Dispose();}
  Need(Eq(Identity(p),p.Id)&&Eq(Final(p),p.Final));
  if(!p.Directory)Need(GetFileSizeEx(p.H,out size)&&size==p.Bytes);
  Map();
 }
 void Acl(Pin p,bool hash=true){
  if(hash)Recheck(p);else RecheckIdentityOnly(p,p.Named);
  FileSystemSecurity acl=p.Directory?(FileSystemSecurity)DirAcl(p.Final):FileAcl(p.Final);
  var actual=acl.GetOwner(typeof(SecurityIdentifier)) as SecurityIdentifier;
  Need(actual!=null&&!actual.IsWellKnown(WellKnownSidType.LocalSystemSid));
  if(owner==null){Need(p.Directory&&Eq(p.Final,FixedPin(root).Final));owner=actual;}else Need(actual.Equals(owner));
  Need(acl.AreAccessRulesProtected==p.Directory);
  var sys=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
  var rules=acl.GetAccessRules(true,true,typeof(SecurityIdentifier));Need(rules.Count==2);
  bool userSeen=false,sysSeen=false;
  foreach(AuthorizationRule rule in rules){
   var r=rule as FileSystemAccessRule;Need(r!=null&&r.IdentityReference is SecurityIdentifier&&r.AccessControlType==AccessControlType.Allow&&r.FileSystemRights==FileSystemRights.FullControl&&r.PropagationFlags==PropagationFlags.None);
   var id=(SecurityIdentifier)r.IdentityReference;
   if(id.Equals(owner)){Need(!userSeen);userSeen=true;}else if(id.Equals(sys)){Need(!sysSeen);sysSeen=true;}else Need(false);
   Need(r.IsInherited!=p.Directory&&r.InheritanceFlags==(p.Directory?(InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit):InheritanceFlags.None));
  }
  Need(userSeen&&sysSeen);if(hash)Recheck(p);else RecheckIdentityOnly(p,p.Named);
 }
 void AclAll(){
  Map();
  foreach(string dir in Dirs)Acl(FixedPin(dir.Length==0?root:root+"\\"+dir));
  foreach(string file in Files)Acl(FixedPin(root+"\\"+file));
  if(receiptRead)Acl(FixedPin(root+"\\"+Receipt));
  Map();
 }
 void BuildRoster(){
  roster.Add("",new HashSet<string>(StringComparer.Ordinal){"scratch",Files[0],Files[1],Files[2]});
  roster.Add("scratch",new HashSet<string>(StringComparer.Ordinal));
 }
 // Expected bytes/digests must be obtained from exact same-job compiler output and separately reviewed config/deps.
 // No arbitrary caller-supplied file digest is admitted while this explicit prerequisite remains unimplemented.
 static void RequireExactCompilerAndConfiguration(){throw new InvalidOperationException("Runtime launch exact compiler/config/deps receipt unimplemented.");}
 internal void HoldDormant(string controllerRoot,long[] bytes,string[] digest,long outerUntil){
  Context();RequireExactCompilerAndConfiguration();
  Need(!begun&&!closed&&bytes!=null&&digest!=null&&bytes.Length==3&&digest.Length==3);
  long now=Stopwatch.GetTimestamp();Need(outerUntil>now&&outerUntil-now<=Stopwatch.Frequency*240L);until=outerUntil;begun=true;
  root=Local(controllerRoot);Need(Regex.IsMatch(root,@"\\HubStockDotnetRuntimeLaunch-[1-9][0-9]*-1\z"));
  drive=Path.GetPathRoot(root);uint max,flags;var fs=new StringBuilder(32);
  Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));
  guid=GuidNow();Map();BuildRoster();
  foreach(string dir in Dirs){string dos=dir.Length==0?root:root+"\\"+dir;HoldPath(dos,true);CheckDos(FixedPin(dos),dos);}
  Acl(FixedPin(root));Need(owner!=null);HubDotnetRuntimeLaunchToken.CheckParent(owner);Acl(FixedPin(root));Acl(FixedPin(root+"\\scratch"));
  for(int i=0;i<3;i++){
   Need(bytes[i]>0&&bytes[i]<=(i==0?67108864L:65536L)&&digest[i]!=null&&Regex.IsMatch(digest[i],@"\A[a-f0-9]{64}\z"));
   string dos=root+"\\"+Files[i];HoldPath(dos,false,bytes[i],digest[i]);CheckDos(FixedPin(dos),dos);
  }
  // Exact roster excludes receipt, and the scratch directory is empty. No File.Exists false-on-error admission.
  Stable();AclAll();Stable();Need(owner!=null);nonce=Hex(RandomNumberGenerator.GetBytes(32));Need(Regex.IsMatch(nonce,@"\A[a-f0-9]{64}\z"));observed=true;
 }
 internal sealed class LaunchText {
  internal readonly string Image,Command,Directory,EnvironmentBlock;
  internal readonly SecurityIdentifier Owner;
  internal LaunchText(string image,string command,string dir,string environment,SecurityIdentifier own){Image=image;Command=command;Directory=dir;EnvironmentBlock=environment;Owner=own;}
 }
 static string Quote(string path){Local(path);Need(!path.Contains("\"")&&!path.EndsWith("\\"));return "\""+path+"\"";}
 internal LaunchText ExactLaunchText(HubDotnetFullRuntimeSignatureCustody runtime,string exactMuxer){
  Context();Need(observed&&!receiptRead&&!closed&&runtime!=null&&runtime.Observed&&owner!=null&&nonce!=null);
  Stable();AclAll();Stable();runtime.CheckRuntimeLaunchNamedImage(exactMuxer);
  Need(Local(exactMuxer).EndsWith(@"\runtime\dotnet.exe",StringComparison.Ordinal));
  var w=new StringBuilder(512);uint len=GetSystemWindowsDirectoryW(w,(uint)w.Capacity);Need(len>0&&len<w.Capacity&&w.Length==len);
  string windows=Local(w.ToString());Need(Eq(windows,Environment.GetEnvironmentVariable("SystemRoot"))&&Eq(windows,Environment.GetEnvironmentVariable("WINDIR")));
  string command=Quote(exactMuxer)+" exec --runtimeconfig "+Quote(root+"\\"+Files[1])+" --depsfile "+Quote(root+"\\"+Files[2])+" "+Quote(root+"\\"+Files[0])+" "+Quote(root)+" "+nonce;
  // Fixed ASCII paths and fixed non-secret nonce; no other caller text, environment inheritance or PATH discovery.
  string env="DOTNET_EnableDiagnostics=0\0SystemRoot="+windows+"\0TEMP="+root+"\\scratch\0TMP="+root+"\\scratch\0WINDIR="+windows+"\0\0";
  Need(command.Length<=2048&&env.Length<=4096);
  Stable();AclAll();Stable();return new LaunchText(exactMuxer,command,root,env,owner);
 }
 // Future native owner must establish actual direct zero/retirement under its held job before any receipt read.
 // This gate remains an unconditional HOLD; no caller-provided bool or PID substitutes for its proof.
 static void RequireExactNaturalRetirementOwner(){throw new InvalidOperationException("Runtime launch natural retirement owner unimplemented.");}
 byte[] ReadReceipt(Pin p){
  Need(!p.Directory&&p.Bytes>0&&p.Bytes<=16384);
  long pos;Need(SetFilePointerEx(p.H,0,out pos,0)&&pos==0);
  byte[] raw=new byte[(int)p.Bytes],buf=new byte[4096];int done=0;
  while(done<raw.Length){Live();uint got,want=(uint)Math.Min(buf.Length,raw.Length-done);Need(ReadFile(p.H,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);Buffer.BlockCopy(buf,0,raw,done,(int)got);done+=(int)got;}
  uint extra;Need(ReadFile(p.H,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.H,out pos)&&pos==p.Bytes);
  return raw;
 }
 internal byte[] HoldReceiptDormant(){
  Context();RequireExactNaturalRetirementOwner();Need(observed&&!closed&&!receiptRead&&owner!=null&&nonce!=null);
  // Preserve prelaunch directory holder. A fresh exact roster with the receipt alone is now required.
  Map();Pin dir=FixedPin(root);Recheck(dir);Acl(dir);HubDotnetRuntimeLaunchToken.CheckParent(owner);Acl(dir);Map();
  Need(roster[""].Add(Receipt));Roster("",roster[""]);Roster("scratch",roster["scratch"]);Map();
  string dos=root+"\\"+Receipt,final=dir.Final+"\\"+Receipt;Pin p=Open(final,false,0,null,final,false);
  // Once opened, retain through all subsequent refusal and normal closure, before reading its contents.
  Keep(p);long size;Need(GetFileSizeEx(p.H,out size)&&size>0&&size<=16384);p.Bytes=size;
  // Before any receipt content read, authenticate canonical held identity, DOS alias, bounded size and exact private ACL owner.
  RecheckIdentityOnly(p,dos);Acl(p,false);RecheckIdentityOnly(p,dos);Acl(dir);HubDotnetRuntimeLaunchToken.CheckParent(owner);Acl(dir);RecheckIdentityOnly(p,dos);
  byte[] raw=ReadReceipt(p);p.Digest=Hex(SHA256.HashData(raw));
  receiptRead=true;Recheck(p);CheckDos(p,dos);Acl(p);Stable();AclAll();Stable();
  // Canonical receipt schema and exact nonce comparison intentionally remain separate, private owner-side prerequisites.
  // No receipt is sent to CI logs or public artifacts.
  return raw;
 }
 // Exact private parser must validate the nonce and role schema before ordinary closure. Not implemented.
 static void RequireExactReceiptSchema(){throw new InvalidOperationException("Runtime launch exact receipt schema unimplemented.");}
 internal void CloseVerifiedDormant(){
  Context();RequireExactReceiptSchema();Need(observed&&receiptRead&&!closed);Stable();AclAll();Stable();
  for(int i=held.Count-1;i>=0;i--){held[i].H.Dispose();Need(held[i].H.IsClosed);}
  held.Clear();known.Clear();allIds.Clear();roster.Clear();closed=true;
 }
 // No refusal disposal path while process/receipt custody is unresolved; future outer owner retains this object.
}
