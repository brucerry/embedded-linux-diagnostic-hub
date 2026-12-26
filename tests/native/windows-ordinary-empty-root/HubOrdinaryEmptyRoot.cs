// Separate dormant ordinary controller / empty-root custody only.
// No runtime, archive, product, registry, child process, privilege adjustment or token substitution.
using System;
using System.Collections.Generic;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public sealed class HubOrdinaryEmptyRoot {
 private HubOrdinaryEmptyRoot(){}
 static readonly bool OrdinaryEmptyRootApproved=false;
 const uint TOKEN_QUERY=8,RA=0x80,LD=1,RC=0x20000,DEL=0x10000,SR=1,SW=2,SD=4,OPEN=3,RP=0x400,DIR=0x10,OPEN_RP=0x00200000,BACKUP=0x02000000;
 // CreateDirectory2W documented SYNCHRONIZE wait access; existing FullControl ACL already includes it.
 const uint ROOT_CREATE_ACCESS=RA|LD|RC|DEL|0x00100000;
 const int FULL=0x1f01ff,TokenUser=1,TokenPrimaryGroup=5,TokenType=8,TokenStatistics=10,TokenElevationType=18,TokenElevation=20;
 const uint INVALID_ATTRIBUTES=0xffffffff;
 [StructLayout(LayoutKind.Sequential)]
 struct SA { public uint Length;public IntPtr Descriptor;public int Inherit; }
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr GetCurrentThread();
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool OpenThreadToken(IntPtr thread,uint access,[MarshalAs(UnmanagedType.Bool)]bool asSelf,out IntPtr token);
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,uint bytes,out uint returned);
 [DllImport("advapi32.dll",ExactSpelling=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool IsValidSid(IntPtr sid);
 [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint GetLengthSid(IntPtr sid);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr GetModuleHandleW(string name);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Ansi,SetLastError=true)] static extern IntPtr GetProcAddress(IntPtr module,string name);
 // Official WinSDK recompiled fileapi.h blob a599200b88a3f8a6dd666b45c95864ef9e8e4cb3.
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern IntPtr CreateDirectory2W(string path,uint access,uint sharing,uint directoryFlags,ref SA security);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern IntPtr CreateFileW(string path,uint access,uint sharing,IntPtr security,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint GetFinalPathNameByHandleW(IntPtr h,StringBuilder p,uint cap,uint flags);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint GetFileAttributesW(string p);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode)] static extern uint GetDriveTypeW(string p);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetVolumeInformationW(string root,IntPtr name,uint nc,out uint serial,out uint max,out uint flags,StringBuilder fs,uint fc);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandleEx(IntPtr h,int kind,[Out] byte[] info,uint size);
 [DllImport("advapi32.dll",ExactSpelling=true)]
 static extern uint GetSecurityInfo(IntPtr handle,int objectType,uint securityInfo,out IntPtr owner,out IntPtr group,out IntPtr dacl,IntPtr sacl,out IntPtr descriptor);
 [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint GetSecurityDescriptorLength(IntPtr descriptor);
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr LocalFree(IntPtr memory);
 // FILE_DISPOSITION_INFO.DeleteFile is one BOOLEAN, not a Win32 BOOL.
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetFileInformationByHandle(IntPtr h,int kind,[In] byte[] info,uint size);

 sealed class Pin { public string Path,Id;public IntPtr Handle; }
 readonly List<Pin> ancestors=new List<Pin>();
 readonly List<IntPtr> held=new List<IntPtr>();
 IntPtr token,pending;
 SecurityIdentifier user,group;
 byte[] tokenId;
 string root,drive;
 ulong volume;
 long deadline;
 string phase="context",detail="none";
 int emitted;
 static int once;
 static void Need(bool v){if(!v)throw new InvalidOperationException("Ordinary empty root refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Valid(IntPtr h){return h!=IntPtr.Zero&&h!=new IntPtr(-1);}
 void At(string selected){phase=selected;detail="none";}
 void Park(){
  if(Interlocked.CompareExchange(ref emitted,1,0)==0){try{Console.WriteLine("HUB_ORDINARY_CONTROLLER_NATIVE_REFUSED phase="+phase+" detail="+detail);Console.Out.Flush();}catch{}}
  for(;;)Thread.Sleep(1000);
 }
 void Live(){if(!(Stopwatch.GetTimestamp()<deadline)){detail="deadline";Need(false);}}
 static string Local(string p){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\",StringComparison.Ordinal));
  foreach(string c in p.Substring(3).Split('\\')){
   Need(c.Length>0&&c!="."&&c!=".."&&!c.StartsWith(" ",StringComparison.Ordinal)&&!c.EndsWith(" ",StringComparison.Ordinal)&&!c.EndsWith(".",StringComparison.Ordinal));
   foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
   Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
  }return p;
 }
 static bool ValidNonce(string p){return p!=null&&Regex.IsMatch(p,@"\A[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\z");}
 static bool ValidUser(string p){return p!=null&&Regex.IsMatch(p,@"\AS-1-5-21-[0-9]{1,10}-[0-9]{1,10}-[0-9]{1,10}-[0-9]{1,10}\z");}
 // Pure input grammar only; does not call Context or any native observation.
 public static int PureControls(){
  Need(ValidNonce("12345678-1234-4abc-8abc-123456789abc")&&!ValidNonce("12345678-1234-4abc-8abc-123456789abc\n")&&!ValidNonce("12345678-1234-3abc-8abc-123456789abc"));
  Need(ValidUser("S-1-5-21-1-2-3-4")&&!ValidUser("S-1-5-18")&&!ValidUser("S-1-5-21-1-2-3-4\n"));
  Need(Eq(Local(@"C:\Users\fixture"),@"C:\Users\fixture"));
  Reject(()=>Local(@"C:\Users\..\fixture"));Reject(()=>Local(@"C:\Users\fixture."));
  var u=new SecurityIdentifier("S-1-5-21-1-2-3-4");var g=new SecurityIdentifier("S-1-5-21-1-2-3-5");
  var s=Security(u,g);CheckSecurity(s,u,g);
  Reject(()=>CheckSecurity(s,g,g));Reject(()=>CheckSecurity(s,u,u));
  var wrong=Security(u,g);wrong.SetFlags(ControlFlags.DiscretionaryAclPresent|ControlFlags.SelfRelative);Reject(()=>CheckSecurity(wrong,u,g));
  var extra=Security(u,g);extra.DiscretionaryAcl.InsertAce(2,new CommonAce(AceFlags.ContainerInherit|AceFlags.ObjectInherit,AceQualifier.AccessAllowed,FULL,g,false,null));Reject(()=>CheckSecurity(extra,u,g));
  var mask=Security(u,g);((CommonAce)mask.DiscretionaryAcl[0]).AccessMask=(int)RA;Reject(()=>CheckSecurity(mask,u,g));
  Need(CreationFailure(IntPtr.Zero,5)=="root-create-null-access"&&CreationFailure(new IntPtr(-1),87)=="root-create-minus-one-parameter");
  Need(CreationFailure(IntPtr.Zero,0)=="root-create-null-no-error"&&CreationFailure(new IntPtr(-1),1307)=="root-create-minus-one-owner");
  Need(CreationFailure(IntPtr.Zero,1308)=="root-create-null-group"&&CreationFailure(IntPtr.Zero,1314)=="root-create-null-privilege");
  Need(CreationFailure(IntPtr.Zero,1336)=="root-create-null-acl"&&CreationFailure(IntPtr.Zero,1337)=="root-create-null-sid"&&CreationFailure(IntPtr.Zero,1338)=="root-create-null-descriptor");
  Need(CreationFailure(IntPtr.Zero,32)=="root-create-null-sharing"&&CreationFailure(IntPtr.Zero,183)=="root-create-null-exists"&&CreationFailure(IntPtr.Zero,3)=="root-create-null-path");
  Need(CreationFailure(IntPtr.Zero,50)=="root-create-null-unsupported"&&CreationFailure(IntPtr.Zero,4393)=="root-create-null-reparse"&&CreationFailure(IntPtr.Zero,4395)=="root-create-null-reparse"&&CreationFailure(IntPtr.Zero,6)=="root-create-null-handle");
  Need(CreationFailure(IntPtr.Zero,int.MinValue)=="root-create-null-other");
  Reject(()=>CreationFailure(new IntPtr(1),5));
  Need(CreationException(new EntryPointNotFoundException())=="root-create-exception-entry"&&CreationException(new DllNotFoundException())=="root-create-exception-dll");
  Need(CreationException(new MarshalDirectiveException())=="root-create-exception-marshal"&&CreationException(new BadImageFormatException())=="root-create-exception-bad-image");
  Need(CreationException(new SEHException())=="root-create-exception-seh"&&CreationException(new ArgumentException())=="root-create-exception-argument");
  Need(CreationException(new TypeLoadException())=="root-create-exception-type"&&CreationException(new PlatformNotSupportedException())=="root-create-exception-platform");
  Need(CreationException(new System.Security.SecurityException())=="root-create-exception-security"&&CreationException(new AccessViolationException())=="root-create-exception-access-violation");
  Need(CreationException(new InvalidOperationException())=="root-create-exception-other");
  Need(ROOT_CREATE_ACCESS==0x00130081&&(ROOT_CREATE_ACCESS&(uint)FULL)==ROOT_CREATE_ACCESS);
  return 46;
 }
 static void Reject(Action action){bool rejected=false;try{action();}catch(InvalidOperationException){rejected=true;}Need(rejected);}
 void Keep(IntPtr h){detail="handle-retain";if(pending!=IntPtr.Zero)Park();pending=h;if(!Valid(h)||held.Contains(h)||held.Count>=64)Park();held.Add(h);pending=IntPtr.Zero;}
 void Close(IntPtr h){detail="handle-close";Need(held.Contains(h));if(!CloseHandle(h))Park();Need(held.Remove(h));}
 IntPtr Primary(){
  Live();detail="primary-open";IntPtr h;bool ok;
  try{ok=OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,out h);}catch{Park();throw;}
  if(!ok){if(h!=IntPtr.Zero)Park();Need(false);}
  if(!Valid(h))Park();Keep(h);Live();return h;
 }
 void NoImpersonation(){
  Live();detail="thread-token";IntPtr h;bool ok;
  try{ok=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,true,out h);}catch{Park();throw;}
  int e=Marshal.GetLastWin32Error();
  if(ok){if(!Valid(h))Park();Keep(h);Close(h);Need(false);}
  if(h!=IntPtr.Zero)Park();
  Need(e==1008);Live();
 }
 byte[] FixedToken(IntPtr h,int kind,uint bytes){
  Need(held.Contains(h)&&bytes>=4&&bytes<=128);Live();
  detail=kind==TokenType?"token-type":kind==TokenElevation?"token-elevation":kind==TokenElevationType?"token-elevation-type":kind==TokenStatistics?"token-statistics":"token-fixed-other";
  IntPtr p=Marshal.AllocHGlobal((int)bytes);Need(p!=IntPtr.Zero);
  try{
   for(int i=0;i<(int)bytes;i++)Marshal.WriteByte(p,i,0xff);
   uint n;Need(GetTokenInformation(h,kind,p,bytes,out n)&&n==bytes);
   byte[] b=new byte[bytes];Marshal.Copy(p,b,0,b.Length);Live();return b;
  }finally{Marshal.FreeHGlobal(p);}
 }
 int Dword(IntPtr h,int kind){return BitConverter.ToInt32(FixedToken(h,kind,4),0);}
 byte[] TokenId(IntPtr h){
  byte[] b=FixedToken(h,TokenStatistics,56),id=new byte[8];Buffer.BlockCopy(b,0,id,0,8);
  Need(BitConverter.ToUInt64(id,0)!=0&&BitConverter.ToUInt32(b,24)==1);
  return id;
 }
 SecurityIdentifier TokenSid(IntPtr h,int kind,int layout){
  Live();detail="sid-size";uint n;bool first=GetTokenInformation(h,kind,IntPtr.Zero,0,out n);int err=Marshal.GetLastWin32Error();
  Need(held.Contains(h)&&!first&&err==122&&n>=layout+8&&n<=1024);
  IntPtr p=Marshal.AllocHGlobal((int)n);Need(p!=IntPtr.Zero);
  try{
   detail="sid-read";uint got;Need(GetTokenInformation(h,kind,p,n,out got)&&got==n);
   detail="sid-layout";IntPtr sid=Marshal.ReadIntPtr(p);ulong s=unchecked((ulong)sid.ToInt64()),b=unchecked((ulong)p.ToInt64());
   Need(s>=b&&s-b>=(ulong)layout&&s-b<=got-8);
   int count=Marshal.ReadByte(sid,1);Need(Marshal.ReadByte(sid,0)==1&&count<=15);
   int len=8+count*4;Need(s-b+(ulong)len<=got&&IsValidSid(sid)&&GetLengthSid(sid)==(uint)len);
   byte[] copy=new byte[len];Marshal.Copy(sid,copy,0,len);
   var id=new SecurityIdentifier(copy,0);Need(id.BinaryLength==len);Live();return id;
  }finally{Marshal.FreeHGlobal(p);}
 }
 void CheckPolicy(IntPtr h){
  Need(Dword(h,TokenType)==1&&Dword(h,TokenElevation)==0&&Dword(h,TokenElevationType)==1);
  Need(TokenSid(h,TokenUser,16).Equals(user)&&TokenSid(h,TokenPrimaryGroup,8).Equals(group)&&TokenId(h).AsSpan().SequenceEqual(tokenId));
 }
 void Current(){
  Live();NoImpersonation();CheckPolicy(token);
  IntPtr h=Primary();CheckPolicy(h);Close(h);NoImpersonation();Live();
 }
 void Map(){
  Live();detail="volume-map";uint serial,max,flags;var fs=new StringBuilder(32);
  Need(GetDriveTypeW(drive)==3&&GetVolumeInformationW(drive,IntPtr.Zero,0,out serial,out max,out flags,fs,(uint)fs.Capacity)&&Eq(fs.ToString(),"NTFS")&&(flags&8)!=0);
  Live();
 }
 string Id(IntPtr h,string p){
  Live();detail="file-info";Need(held.Contains(h));
  byte[] tags=new byte[8],id=new byte[24];
  Need(GetFileInformationByHandleEx(h,9,tags,8)&&GetFileInformationByHandleEx(h,18,id,24));
  uint attr=BitConverter.ToUInt32(tags,0);
  Need((attr&DIR)!=0&&(attr&RP)==0&&BitConverter.ToUInt64(id,0)!=0&&(BitConverter.ToUInt64(id,8)!=0||BitConverter.ToUInt64(id,16)!=0));
  ulong v=BitConverter.ToUInt64(id,0);if(volume==0)volume=v;else Need(volume==v);
  detail="final-path";var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,0);
  Need(n>0&&n<b.Capacity&&n==b.Length&&Eq(b.ToString(),@"\\?\"+p));
  Live();return Convert.ToHexString(id);
 }
 Pin Open(string path,uint access,uint share){
  Live();detail="open-name";IntPtr h;
  try{h=CreateFileW(path,access,share,IntPtr.Zero,OPEN,BACKUP|OPEN_RP,IntPtr.Zero);}catch{Park();throw;}
  Need(Valid(h));Keep(h);return new Pin{Path=path,Handle=h,Id=Id(h,path)};
 }
 void Stable(Pin p,bool rootPin){
  Live();Need(Eq(Id(p.Handle,p.Path),p.Id));
  Pin q=Open(p.Path,RA|(rootPin?RC:0),SR|SW|(rootPin?SD:0));
  Need(Eq(q.Id,p.Id));if(rootPin)Acl(q.Handle);
  Close(q.Handle);Need(Eq(Id(p.Handle,p.Path),p.Id));Live();
 }
 void Ancestors(){Map();foreach(Pin p in ancestors)Stable(p,false);Map();}
 void Absent(){
  Live();detail="named-absence";uint a=GetFileAttributesW(root);int e=Marshal.GetLastWin32Error();
  Need(a==INVALID_ATTRIBUTES&&e==2);Live();
 }
 static RawSecurityDescriptor Security(SecurityIdentifier u,SecurityIdentifier g){
  var a=new RawAcl(2,2);var system=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
  const AceFlags flags=AceFlags.ContainerInherit|AceFlags.ObjectInherit;
  a.InsertAce(0,new CommonAce(flags,AceQualifier.AccessAllowed,FULL,u,false,null));
  a.InsertAce(1,new CommonAce(flags,AceQualifier.AccessAllowed,FULL,system,false,null));
  return new RawSecurityDescriptor(ControlFlags.DiscretionaryAclPresent|ControlFlags.DiscretionaryAclProtected|ControlFlags.SelfRelative,u,g,null,a);
 }
 static void CheckSecurity(RawSecurityDescriptor s,SecurityIdentifier user,SecurityIdentifier group){
  var sys=new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null);
   Need(s.Owner.Equals(user)&&s.Group.Equals(group)&&
        (s.ControlFlags&(ControlFlags.DiscretionaryAclPresent|ControlFlags.DiscretionaryAclProtected))==(ControlFlags.DiscretionaryAclPresent|ControlFlags.DiscretionaryAclProtected)&&s.DiscretionaryAcl!=null&&s.DiscretionaryAcl.Count==2);
   bool u=false,y=false;
   foreach(GenericAce x in s.DiscretionaryAcl){
    var z=x as CommonAce;Need(z!=null&&z.AceType==AceType.AccessAllowed&&z.AceFlags==(AceFlags.ContainerInherit|AceFlags.ObjectInherit)&&z.AccessMask==FULL&&!z.IsCallback);
    if(z.SecurityIdentifier.Equals(user)){Need(!u);u=true;}else if(z.SecurityIdentifier.Equals(sys)){Need(!y);y=true;}else Need(false);
   }
   Need(u&&y);
 }
 void Acl(IntPtr h){
  Live();detail="security-query";IntPtr a,b,c,d;
  uint status=GetSecurityInfo(h,1,7,out a,out b,out c,IntPtr.Zero,out d);
  if(status!=0){if(d!=IntPtr.Zero)Park();Need(false);}
  Need(a!=IntPtr.Zero&&b!=IntPtr.Zero&&c!=IntPtr.Zero&&d!=IntPtr.Zero);
  try{
   detail="security-parse";uint n=GetSecurityDescriptorLength(d);Need(n>=20&&n<=4096);
   byte[] raw=new byte[n];Marshal.Copy(d,raw,0,raw.Length);
   var s=new RawSecurityDescriptor(raw,0);Need(s.BinaryLength==raw.Length);CheckSecurity(s,user,group);
  }finally{if(LocalFree(d)!=IntPtr.Zero){detail="security-free";Park();}}
  Live();
 }
 // Closed classification only; no raw Win32 value, exception, path, descriptor or handle.
 static string CreationFailure(IntPtr h,int error){
  Need(!Valid(h));
  string reason;
  switch(error){
   case 0:reason="no-error";break;
   case 1:case 50:case 120:case 127:reason="unsupported";break;
   case 2:case 3:case 123:case 206:reason="path";break;
   case 5:reason="access";break;
   case 6:reason="handle";break;
   case 32:case 33:reason="sharing";break;
   case 80:case 183:reason="exists";break;
   case 87:reason="parameter";break;
   case 1307:reason="owner";break;
   case 1308:reason="group";break;
   case 1314:reason="privilege";break;
   case 1336:reason="acl";break;
   case 1337:reason="sid";break;
   case 1338:reason="descriptor";break;
   case 681:case 4390:case 4391:case 4392:case 4393:case 4394:case 4395:reason="reparse";break;
   default:reason="other";break;
  }
  return "root-create-"+(h==IntPtr.Zero?"null":"minus-one")+"-"+reason;
 }
 static string CreationException(Exception e){
  string kind=e is EntryPointNotFoundException?"entry":
   e is DllNotFoundException?"dll":
   e is MarshalDirectiveException?"marshal":
   e is BadImageFormatException?"bad-image":
   e is SEHException?"seh":
   e is ArgumentException?"argument":
   e is TypeLoadException?"type":
   e is PlatformNotSupportedException?"platform":
   e is System.Security.SecurityException?"security":
   e is AccessViolationException?"access-violation":"other";
  return "root-create-exception-"+kind;
 }
 Pin Create(){
  Live();var sd=Security(user,group);byte[] b=new byte[sd.BinaryLength];sd.GetBinaryForm(b,0);
  IntPtr memory=Marshal.AllocHGlobal(b.Length);Need(memory!=IntPtr.Zero);
  try{
   Marshal.Copy(b,0,memory,b.Length);SA sa=new SA{Length=(uint)Marshal.SizeOf<SA>(),Descriptor=memory,Inherit=0};
   Need(sa.Length==24);
   detail="root-create-native";IntPtr h;
   try{h=CreateDirectory2W(root,ROOT_CREATE_ACCESS,SR|SW,1,ref sa);}
   catch(Exception e){detail=CreationException(e);Park();throw;}
   // Pure sentinel check, then immediately read cached P/Invoke error before other calls.
   // Any native failure is an uncertain creation. Never try another pathname or fallback.
   if(!Valid(h)){int error=Marshal.GetLastWin32Error();detail=CreationFailure(h,error);Park();}
   Keep(h);
   return new Pin{Path=root,Handle=h,Id=Id(h,root)};
  }finally{Marshal.FreeHGlobal(memory);}
 }
 void Empty(Pin p){
  Stable(p,true);Acl(p.Handle);
  detail="roster";using(var e=Directory.EnumerateFileSystemEntries(p.Path).GetEnumerator()){Need(!e.MoveNext());}
  Stable(p,true);Acl(p.Handle);Live();
 }
 void Run(string profile,string sid,string nonce,long until){
  Need(OrdinaryEmptyRootApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8);
  Need(Interlocked.CompareExchange(ref once,1,0)==0&&ValidNonce(nonce)&&ValidUser(sid));
  long now=Stopwatch.GetTimestamp();Need(until>now&&until-now<=Stopwatch.Frequency*120L);deadline=until;
  // Resolve only the exact documented stock API. Unavailable means refusal, no fallback.
  At("sdk-export");IntPtr k=GetModuleHandleW("kernel32.dll");Need(Valid(k)&&Valid(GetProcAddress(k,"CreateDirectory2W")));
  At("profile-path");Need(Eq(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),Local(profile)));
  root=Local(profile+"\\HubOrdinaryEmpty-"+nonce);drive=Path.GetPathRoot(root);
  At("token-open");token=Primary();At("token-no-impersonation");NoImpersonation();At("token-user");user=TokenSid(token,TokenUser,16);At("token-group");group=TokenSid(token,TokenPrimaryGroup,8);At("token-statistics");tokenId=TokenId(token);
  At("token-policy");Need(Eq(user.Value,sid)&&!user.IsWellKnown(WellKnownSidType.LocalSystemSid));Current();
  At("profile-map");Map();At("profile-ancestors");string name=drive;ancestors.Add(Open(name,RA,SR|SW));
  foreach(string part in profile.Substring(3).Split('\\')){
   name=Path.Combine(name,part);Need(ancestors.Count<32);ancestors.Add(Open(name,RA,SR|SW));
  }
  At("profile-identity");Need(Eq(name,profile));Ancestors();At("root-absent");Absent();At("root-pre-token");Current();Live();
  At("root-create");Pin p=Create();Need(!ancestors.Exists(q=>Eq(q.Id,p.Id)));At("root-initial-empty");Empty(p);Ancestors();At("root-post-token");Current();At("root-final-empty");Empty(p);Live();
  // FileDispositionInfo is enum value 4; exact owned empty directory only.
  At("root-disposition");Need(SetFileInformationByHandle(p.Handle,4,new byte[]{1},1));At("root-close");Close(p.Handle);At("root-absence");Absent();At("root-post-identity");Ancestors();Current();Live();
  At("ancestor-close");for(int i=ancestors.Count-1;i>=0;i--)Close(ancestors[i].Handle);
  ancestors.Clear();At("token-final");Current();At("token-close");Close(token);token=IntPtr.Zero;Need(held.Count==0&&pending==IntPtr.Zero);At("complete");Live();
 }
 public static string Observe(string profile,string sid,string nonce,long until){
  var owner=new HubOrdinaryEmptyRoot();
  try{owner.Run(profile,sid,nonce,until);}
  catch{owner.Park();throw;}
  return "primary-non-elevated";
 }
}
