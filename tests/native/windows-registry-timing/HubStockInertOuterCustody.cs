// Dormant, fixed-role outer physical custody for one inert proof. No process,
// registry, write or network API. Existing Node provenance owner retains every
// signed distro byte; this adds physical ancestor/source/Node EXE identity.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public sealed class HubStockInertOuterCustody {
 const uint RA=0x80,GR=0x80000000,SR=1,SW=2,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000;
 const uint DIR=0x10,RP=0x400,VOLUME_GUID=1;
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

 sealed class VolumePin {public string Drive,Guid;public uint Serial;}
 sealed class Pin {public SafeFileHandle Handle;public VolumePin Volume;public string Final,Identity,Hash;public long Size;public bool Directory;public ulong Ino;}
 sealed class Source {public string Name,Sha;public long Bytes;public Source(string n,long b,string h){Name=n;Bytes=b;Sha=h;}}
 static readonly Source[] Sources={
  new Source("HubStockJobAbi.cs",12442L,"573c271334dd332c49c620b80aff760b62532d75e130c57c2f5d17750da1fbaa"),
  new Source("HubStockJobCommand.cs",7782L,"e1441c143b9399a9c9ad65fbf49143fb6f7b4bd749616da1e1b5d475f5ab12ac"),
  new Source("HubStockJobPureControls.cs",7287L,"d6d021be86272f182cb566327e2e15113c3e8ba5161a263b9ca1558989f4ce95"),
  new Source("HubStockJobNativeCore.cs",19632L,"35bdaae8e471b14176df51b7ac46e262fff7669eda6edd3b2bdebba3846f1065"),
  new Source("node-provenance.ps1",34003L,"e91f53fe6ac48dabf3159b2c3e13bae2e185c0cb7cf33eaaa71805e4a7406a9d"),
  new Source("build-input-admission.ps1",15853L,"0a852f8a99030d8da9113ca0a09f2dec1f0a04359da107d6916ac5a272ef7a3e"),
  new Source("HubStockJobInertNativeCaller.cs",9953L,"2424958af3d50641a66724d2aa28f68a7d73abc315b105467d2f03d2c4e11ab1"),
  new Source("stock-job-inert-fixture.js",744L,"2063ffa15d6c3a803323fb03d22f5baed555d041a8bd3f259817dc3bb680dd6f")
 };
 static readonly bool OuterPhysicalOwnerApproved=false;
 readonly string workspace,root,sourceDir,nodeDir,scratch,nodeExe;
 readonly List<Pin> ledger=new List<Pin>();
 readonly Dictionary<string,Pin> known=new Dictionary<string,Pin>(StringComparer.Ordinal);
 readonly Dictionary<string,VolumePin> volumes=new Dictionary<string,VolumePin>(StringComparer.Ordinal);
 bool attempted,admitted,released;
 public bool Admitted {get{return admitted;}}
 public bool Released {get{return released;}}
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Stock inert outer physical custody refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool FoldEq(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static bool Sha(string s){return s!=null&&Regex.IsMatch(s,@"\A[a-f0-9]{64}\z");}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 static void Component(string s){
  Need(!String.IsNullOrEmpty(s)&&s!="."&&s!=".."&&!s.StartsWith(" ")&&!s.EndsWith(" ")&&!s.EndsWith("."));
  foreach(char c in s)Need(c>=32&&c<=126&&"<>:\"\\/|?*~;%&!^".IndexOf(c)<0);
  Need(!Regex.IsMatch(s.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
 }
 static string Local(string p){
  Need(!String.IsNullOrEmpty(p)&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\"));
  foreach(string c in p.Substring(3).Split('\\'))Component(c);return p;
 }
 static string VolumeGuid(string drive){var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(drive,b,(uint)b.Capacity));string s=b.ToString();Need(s.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&s.EndsWith("\\"));return s;}
 VolumePin VolumeFor(string p){
  string d=Path.GetPathRoot(Local(p));VolumePin v;
  if(volumes.TryGetValue(d,out v))return v;
  Need(volumes.Count<3&&GetDriveTypeW(d)==3);
  var fs=new StringBuilder(32);uint max,flags,serial;Need(GetVolumeInformationW(d,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS"));
  string guid=VolumeGuid(d);foreach(VolumePin prior in volumes.Values)Need(!FoldEq(prior.Guid,guid));
  v=new VolumePin{Drive=d,Guid=guid,Serial=serial};volumes.Add(d,v);return v;
 }
 static string Final(SafeFileHandle handle){var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(handle,b,(uint)b.Capacity,VOLUME_GUID);Need(n>0&&n<b.Capacity);return b.ToString();}
 static bool ExactFinal(Pin p,string actual,string expected){string v=p.Volume.Guid;return actual!=null&&expected!=null&&actual.Length>=v.Length&&expected.Length>=v.Length&&FoldEq(actual.Substring(0,v.Length),v)&&FoldEq(expected.Substring(0,v.Length),v)&&Eq(actual.Substring(v.Length),expected.Substring(v.Length));}
 static string Identity(Pin p,bool first){
  var tags=new byte[8];var id=new byte[24];Legacy l=default(Legacy);
  Need(p.Handle!=null&&!p.Handle.IsInvalid&&!p.Handle.IsClosed&&GetFileInformationByHandleEx(p.Handle,9,tags,(uint)tags.Length)&&GetFileInformationByHandleEx(p.Handle,18,id,(uint)id.Length)&&GetFileInformationByHandle(p.Handle,out l));
  uint attr=BitConverter.ToUInt32(tags,0);Need((attr&RP)==0&&((attr&DIR)!=0)==p.Directory&&(l.Attributes&RP)==0&&((l.Attributes&DIR)!=0)==p.Directory);
  ulong ino=((ulong)l.IdHigh<<32)|l.IdLow;
  Need(ino>0&&l.Volume==p.Volume.Serial&&BitConverter.ToUInt32(id,0)==p.Volume.Serial&&BitConverter.ToUInt64(id,8)==ino&&BitConverter.ToUInt64(id,16)==0);
  if(!p.Directory)Need(l.Links==1);
  if(first)p.Ino=ino;else Need(p.Ino==ino);
  return Hex(id);
 }
 static void Digest(Pin p){
  long size,at;Need(GetFileSizeEx(p.Handle,out size)&&size==p.Size&&size>0&&size<=134217728L&&SetFilePointerEx(p.Handle,0,out at,0)&&at==0);
  var buf=new byte[65536];long done=0;using(var sha=SHA256.Create()){
   while(done<size){uint got,want=(uint)Math.Min(buf.Length,size-done);Need(ReadFile(p.Handle,buf,want,out got,IntPtr.Zero)&&got>0&&got<=want);sha.TransformBlock(buf,0,(int)got,buf,0);done+=got;}
   uint extra;Need(ReadFile(p.Handle,buf,1,out extra,IntPtr.Zero)&&extra==0&&GetFileSizeEx(p.Handle,out at)&&at==size);
   sha.TransformFinalBlock(new byte[0],0,0);Need(Eq(Hex(sha.Hash),p.Hash));
  }
 }
 Pin Open(VolumePin v,string final,bool dir,long bytes,string sha,bool provisional){
  Need(ledger.Count<128);
  var p=new Pin{Volume=v,Directory=dir,Size=bytes,Hash=sha};ledger.Add(p);
  p.Handle=CreateFileW(final,dir?RA:GR,dir?SR|SW:SR,IntPtr.Zero,OPEN,REPARSE|(dir?BACKUP:0),IntPtr.Zero);
  p.Identity=Identity(p,true);p.Final=Final(p.Handle);Need(ExactFinal(p,p.Final,final));
  if(!dir&&!provisional)Digest(p);
  Need(Identity(p,false)==p.Identity&&ExactFinal(p,Final(p.Handle),p.Final));return p;
 }
 void HoldPath(string path,bool dir,long bytes=0,string sha=null){
  path=Local(path);var v=VolumeFor(path);
  string final=v.Guid;Pin p;
  if(!known.TryGetValue(final,out p))known.Add(final,Open(v,final,true,0,null,false));else Need(p.Directory);
  string[] parts=path.Substring(3).Split('\\');
  for(int i=0;i<parts.Length;i++){
   if(!final.EndsWith("\\"))final+="\\";final+=parts[i];bool d=i<parts.Length-1||dir;
   if(known.TryGetValue(final,out p)){Need(p.Directory==d&&(d||(p.Size==bytes&&Eq(p.Hash,sha))));}
   else{Need(d||(bytes>0&&Sha(sha)));known.Add(final,Open(v,final,d,d?0:bytes,d?null:sha,false));}
  }
 }
 void Reopen(Pin p){
  Pin q=Open(p.Volume,p.Final,p.Directory,p.Size,p.Hash,true);
  Need(Eq(q.Identity,p.Identity)&&ExactFinal(p,q.Final,p.Final));
  q.Handle.Dispose();Need(q.Handle.IsClosed);ledger.RemoveAt(ledger.Count-1);
 }
 void CheckDriveMap(){
  foreach(VolumePin v in volumes.Values)Need(GetDriveTypeW(v.Drive)==3&&FoldEq(VolumeGuid(v.Drive),v.Guid));
 }
 Pin HeldInventoryDir(string path){
  VolumePin v;Pin p;
  Need(volumes.TryGetValue(Path.GetPathRoot(path),out v));
  Need(known.TryGetValue(v.Guid+path.Substring(3),out p)&&p.Directory&&p.Volume==v);
  return p;
 }
 void CheckInventoryDir(Pin p){
  Need(Identity(p,false)==p.Identity&&ExactFinal(p,Final(p.Handle),p.Final));Reopen(p);
 }
 void Inventory(){
  CheckDriveMap();
  Pin rootPin=HeldInventoryDir(root),scratchPin=HeldInventoryDir(scratch);
  CheckInventoryDir(rootPin);
  var names=new HashSet<string>(StringComparer.Ordinal);
  foreach(string p in Directory.EnumerateFileSystemEntries(rootPin.Final)){
   string n=Path.GetFileName(p);
   Need(names.Count<2&&(Eq(n,"node-proof")||Eq(n,"scratch"))&&names.Add(n));
  }
  Need(names.Count==2&&names.Contains("node-proof")&&names.Contains("scratch"));
  CheckInventoryDir(rootPin);CheckInventoryDir(scratchPin);
  using(var it=Directory.EnumerateFileSystemEntries(scratchPin.Final).GetEnumerator()){Need(!it.MoveNext());}
  CheckInventoryDir(scratchPin);CheckDriveMap();
 }
 public HubStockInertOuterCustody(string workspace,string privateRoot){
  this.workspace=Local(workspace);root=Local(privateRoot);
  Need(Regex.IsMatch(root,@"\\HubStockJobInert-[1-9][0-9]*-1\z")&&!FoldEq(root,this.workspace)&&!root.StartsWith(this.workspace+"\\",StringComparison.OrdinalIgnoreCase)&&!this.workspace.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase));
  sourceDir=Local(Path.Combine(this.workspace,@"tests\native\windows-registry-timing"));nodeDir=Local(Path.Combine(root,@"node-proof\node-verified-24.22.0-x64"));
  scratch=Local(Path.Combine(root,"scratch"));nodeExe=Local(Path.Combine(nodeDir,"node.exe"));
 }
 public void Admit(long nodeBytes,long runnerBytes,string runnerSHA,long holderBytes,string holderSHA){
  Need(OuterPhysicalOwnerApproved&&!attempted&&!admitted&&!released);
  attempted=true;
  Need(nodeBytes>0&&nodeBytes<=134217728L&&runnerBytes>0&&runnerBytes<=65536&&Sha(runnerSHA)&&holderBytes>0&&holderBytes<=65536&&Sha(holderSHA));
  HoldPath(workspace,true);HoldPath(root,true);HoldPath(nodeDir,true);HoldPath(scratch,true);
  foreach(Source s in Sources)HoldPath(Path.Combine(sourceDir,s.Name),false,s.Bytes,s.Sha);
  HoldPath(Path.Combine(sourceDir,"stock-job-inert-native-runner.ps1"),false,runnerBytes,runnerSHA);
  HoldPath(Path.Combine(sourceDir,"HubStockInertOuterCustody.cs"),false,holderBytes,holderSHA);
  HoldPath(nodeExe,false,nodeBytes,"ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c");
  Inventory();Stable();admitted=true;
 }
 void Stable(){
  Need(!released);
  foreach(VolumePin v in volumes.Values)Need(FoldEq(VolumeGuid(v.Drive),v.Guid));
  int count=ledger.Count;
  for(int i=0;i<count;i++){
   Pin p=ledger[i];Need(Identity(p,false)==p.Identity&&ExactFinal(p,Final(p.Handle),p.Final));
   if(!p.Directory)Digest(p);
   Need(Identity(p,false)==p.Identity&&ExactFinal(p,Final(p.Handle),p.Final));Reopen(p);
  }
  Need(ledger.Count==count);Inventory();
 }
 public void Recheck(){Need(admitted&&!released);Stable();}
 public void ReleaseAfterReviewed(){
  Need(admitted&&!released);Stable();
  for(int i=ledger.Count-1;i>=0;i--){Pin p=ledger[i];Need(p.Handle!=null&&!p.Handle.IsInvalid&&!p.Handle.IsClosed);p.Handle.Dispose();Need(p.Handle.IsClosed);}
  released=true;
 }
}
