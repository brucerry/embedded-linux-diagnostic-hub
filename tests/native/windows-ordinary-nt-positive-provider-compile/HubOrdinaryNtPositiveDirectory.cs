// Separate dormant ordinary NT atomic positive venue capability. No negative-control or release acceptance.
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
using System.Security.Cryptography;
using Microsoft.Win32.SafeHandles;

public sealed class HubOrdinaryNtPositiveDirectory {
 private HubOrdinaryNtPositiveDirectory(){}
 static readonly bool OrdinaryNtPositiveCapabilityApproved=false;
 static readonly bool StockNtProviderApproved=false;
 const uint TOKEN_QUERY=8,RA=0x80,LD=1,RC=0x20000,DEL=0x10000,SR=1,SW=2,SD=4,OPEN=3,RP=0x400,DIR=0x10,OPEN_RP=0x00200000,BACKUP=0x02000000;
 // Original access and protected two-ACE security descriptor unchanged.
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
 // Actual prior inert SDK/pointer layout compile evidence only; no ref/out marshaling.
 // Exact actual prior pointer ABI, now used only through address-bound delegate.
 [UnmanagedFunctionPointer(CallingConvention.Winapi)]
 delegate int NtCreateFileDelegate(IntPtr fileHandle,uint access,IntPtr objectAttributes,IntPtr ioStatusBlock,
  IntPtr allocationSize,uint fileAttributes,uint sharing,uint disposition,uint options,IntPtr eaBuffer,uint eaLength);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetModuleHandleExW(uint flags,string name,out IntPtr module);
 [DllImport("kernel32.dll",EntryPoint="GetModuleHandleExW",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetModuleHandleExAddress(uint flags,IntPtr address,out IntPtr module);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint GetSystemDirectoryW(StringBuilder path,uint cap);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint GetModuleFileNameW(IntPtr module,StringBuilder path,uint cap);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 static extern uint K32GetMappedFileNameW(IntPtr process,IntPtr address,StringBuilder path,uint cap);
 [StructLayout(LayoutKind.Sequential)] struct ModuleInfo { public IntPtr Base;public uint Size;public IntPtr Entry; }
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool K32GetModuleInformation(IntPtr process,IntPtr module,out ModuleInfo info,uint size);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool FreeLibrary(IntPtr module);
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
  if(Interlocked.CompareExchange(ref emitted,1,0)==0){try{Console.WriteLine("HUB_ORDINARY_NT_POSITIVE_REFUSED phase="+phase+" detail="+detail);Console.Out.Flush();}catch{}}
  for(;;){Thread.Sleep(1000);GC.KeepAlive(this);}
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
  Need(NtParentAccess==0x00100080&&NtAttributes==0x1040&&NtOptions==0x21&&NtCreate==2&&NtOpen==1);
  var ni=UnicodeImage(4,new IntPtr(0x1000));Need(ni.Length==16&&BitConverter.ToUInt16(ni,0)==4&&BitConverter.ToUInt16(ni,2)==6&&BitConverter.ToUInt64(ni,8)==0x1000);
  var oa=AttributesImage(new IntPtr(0x20),new IntPtr(0x1000),new IntPtr(0x2000),true);Need(oa.Length==48&&BitConverter.ToUInt32(oa,0)==48&&BitConverter.ToUInt64(oa,8)==0x20&&BitConverter.ToUInt64(oa,16)==0x1000&&BitConverter.ToUInt32(oa,24)==0x1040&&BitConverter.ToUInt64(oa,32)==0x2000&&BitConverter.ToUInt64(oa,40)==0);
  Need(NtResult(0)=="nt-zero"&&NtResult(0x103)=="nt-pending"&&NtResult(unchecked((int)0xc000050b))=="nt-reparse"&&NtResult(unchecked((int)0xc0000035))=="nt-collision");
  Reject(()=>UnicodeImage(3,new IntPtr(0x1000)));Reject(()=>AttributesImage(IntPtr.Zero,new IntPtr(0x1000),new IntPtr(0x2000),true));
  return 51;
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
 // Named provider custody is source-only: no issuer of authenticated signer admission exists yet.
 // The actual stock Windows signature/certificate policy and same-job evidence remain HOLD.
 sealed class StockProvider {
  public IntPtr Module,AddressModule,Export,RawFile;
  public SafeFileHandle Safe;
  public FileStream Stream;
  public string DosPath,NtPath,Identity,Digest;
  public long Size;
  public bool SignatureAdmitted;
  public NtCreateFileDelegate Call;
 }
 StockProvider stockProvider;
 static bool EqCi(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 string ProviderName(IntPtr h,bool mapped){
  Live();var b=new StringBuilder(1024);uint n=mapped?K32GetMappedFileNameW(GetCurrentProcess(),h,b,(uint)b.Capacity):GetModuleFileNameW(h,b,(uint)b.Capacity);
  Need(n>0&&n<b.Capacity&&n==b.Length);Live();return b.ToString();
 }
 string FileName(IntPtr h,uint flags){
  Live();var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,flags);
  Need(n>0&&n<b.Capacity&&n==b.Length);Live();return b.ToString();
 }
 string ProviderIdentity(IntPtr h){
  Live();byte[] tags=new byte[8],id=new byte[24];
  Need(Valid(h)&&GetFileInformationByHandleEx(h,9,tags,8)&&GetFileInformationByHandleEx(h,18,id,24));
  uint attr=BitConverter.ToUInt32(tags,0);
  Need((attr&(DIR|RP))==0&&BitConverter.ToUInt64(id,0)!=0&&(BitConverter.ToUInt64(id,8)!=0||BitConverter.ToUInt64(id,16)!=0));
  Live();return Convert.ToHexString(id);
 }
 string ProviderDigest(FileStream stream,long expected){
  Live();Need(stream!=null&&expected>0&&expected<=67108864&&stream.Length==expected);
  stream.Position=0;using(var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256)){
   byte[] b=new byte[65536];long at=0;
   while(at<expected){Live();int n=stream.Read(b,0,(int)Math.Min(b.Length,expected-at));Need(n>0);hash.AppendData(b,0,n);at+=n;}
   Need(stream.ReadByte()==-1&&stream.Length==expected);Live();return Convert.ToHexString(hash.GetHashAndReset());
  }
 }
 void ProviderModuleCheck(StockProvider p){
  Live();detail="provider-module";Need(Object.ReferenceEquals(stockProvider,p)&&Valid(p.Module)&&p.AddressModule==p.Module&&Valid(p.Export)&&EqCi(ProviderName(p.Module,false),p.DosPath));
  Need(Marshal.SizeOf<ModuleInfo>()==24);
  ModuleInfo info;Need(K32GetModuleInformation(GetCurrentProcess(),p.Module,out info,24)&&info.Base==p.Module&&info.Size>0&&info.Size<=67108864);
  ulong start=unchecked((ulong)info.Base.ToInt64()),address=unchecked((ulong)p.Export.ToInt64());
  Need(address>=start&&address-start<info.Size&&GetProcAddress(p.Module,"NtCreateFile")==p.Export&&EqCi(ProviderName(p.Module,true),p.NtPath)&&EqCi(ProviderName(p.Export,true),p.NtPath));
  Live();
 }
 void ProviderStable(StockProvider p){
  detail="provider-file";Live();Need(Object.ReferenceEquals(stockProvider,p)&&p.Safe!=null&&!p.Safe.IsClosed&&!p.Safe.IsInvalid&&p.Safe.DangerousGetHandle()==p.RawFile&&p.Stream!=null);
  Need(Eq(ProviderIdentity(p.RawFile),p.Identity)&&EqCi(FileName(p.RawFile,0),@"\\?\"+p.DosPath)&&EqCi(FileName(p.RawFile,2),p.NtPath)&&Eq(ProviderDigest(p.Stream,p.Size),p.Digest));
  // Same name independently reopened; hold before checking exact ID then known close.
  IntPtr q=CreateFileW(p.DosPath,RA,SR,IntPtr.Zero,OPEN,OPEN_RP,IntPtr.Zero);Need(Valid(q));Keep(q);
  Need(Eq(ProviderIdentity(q),p.Identity)&&EqCi(FileName(q,0),@"\\?\"+p.DosPath)&&EqCi(FileName(q,2),p.NtPath));Close(q);
  ProviderModuleCheck(p);Live();
 }
 void AdmitStockProvider(){
  Need(StockNtProviderApproved&&stockProvider==null);Live();
  var p=new StockProvider();stockProvider=p; // owner before any acquired reference/handle
  detail="provider-system-directory";var path=new StringBuilder(512);uint n=GetSystemDirectoryW(path,(uint)path.Capacity);
  Need(n>0&&n<path.Capacity&&n==path.Length);
  string system=path.ToString();Need(Regex.IsMatch(system,@"\A[A-Z]:\\Windows\\System32\z",RegexOptions.IgnoreCase));
  p.DosPath=system+"\\ntdll.dll";Local(p.DosPath);
  detail="provider-module";bool ok=GetModuleHandleExW(0,p.DosPath,out p.Module);Need(ok&&Valid(p.Module));
  detail="provider-export";p.Export=GetProcAddress(p.Module,"NtCreateFile");Need(Valid(p.Export));
  ok=GetModuleHandleExAddress(4,p.Export,out p.AddressModule);Need(ok&&p.AddressModule==p.Module);
  detail="provider-file";p.RawFile=CreateFileW(p.DosPath,0x80000000,SR,IntPtr.Zero,OPEN,OPEN_RP,IntPtr.Zero);Need(Valid(p.RawFile));
  p.Safe=new SafeFileHandle(p.RawFile,true);p.Stream=new FileStream(p.Safe,FileAccess.Read);
  p.Identity=ProviderIdentity(p.RawFile);p.NtPath=FileName(p.RawFile,2);Need(Regex.IsMatch(p.NtPath,@"\A\\Device\\HarddiskVolume[1-9][0-9]{0,8}\\Windows\\System32\\ntdll\.dll\z",RegexOptions.IgnoreCase));
  p.Size=p.Stream.Length;p.Digest=ProviderDigest(p.Stream,p.Size);
  ProviderStable(p);
  // No independent exact signer/catalog admission has been implemented. A named mapping/bytes
  // observation is not signature provenance. This permanently refuses this candidate.
  detail="provider-signature-held";Need(false);
  // Future separately reviewed issuer alone may set SignatureAdmitted and Call; not this source.
 }
 void ProviderBeforeCall(){
  detail="provider-admission";Need(StockNtProviderApproved&&stockProvider!=null&&stockProvider.SignatureAdmitted&&stockProvider.Call!=null);
  ProviderStable(stockProvider);
 }
 void RetireStockProvider(){
  ProviderBeforeCall();var p=stockProvider;detail="provider-retire";
  Need(p.Stream!=null&&p.Safe!=null);p.Stream.Dispose();Need(p.Safe.IsClosed);p.Stream=null;p.Safe=null;p.RawFile=IntPtr.Zero;
  Need(FreeLibrary(p.AddressModule));p.AddressModule=IntPtr.Zero;Need(FreeLibrary(p.Module));p.Module=IntPtr.Zero;
  p.Call=null;p.SignatureAdmitted=false;stockProvider=null;Live();
 }
 sealed class NtFrame {
  public readonly IntPtr[] Ptr=new IntPtr[6];
  public readonly byte[][] Image=new byte[6][];
  public bool Submitted,Completed;
 }
 readonly List<NtFrame> nativeFrames=new List<NtFrame>();
 Pin nativeParent;
 string nativeParentName;
 const uint NtParentAccess=0x00100080,NtAttributes=0x1040,NtOptions=0x21,NtNormal=0x80;
 const uint NtOpen=1,NtCreate=2;
 static byte[] UnicodeImage(ushort length,IntPtr name){
  Need(length>=2&&length<=1024&&(length&1)==0&&Valid(name)&&(name.ToInt64()&7)==0);
  byte[] b=new byte[16];BitConverter.GetBytes(length).CopyTo(b,0);BitConverter.GetBytes(checked((ushort)(length+2))).CopyTo(b,2);BitConverter.GetBytes(name.ToInt64()).CopyTo(b,8);return b;
 }
 static byte[] AttributesImage(IntPtr parent,IntPtr unicode,IntPtr security,bool create){
  Need(Valid(unicode)&&(unicode.ToInt64()&7)==0&&(!create?(parent==IntPtr.Zero&&security==IntPtr.Zero):(Valid(parent)&&Valid(security)&&(security.ToInt64()&7)==0)));
  byte[] b=new byte[48];BitConverter.GetBytes(48u).CopyTo(b,0);BitConverter.GetBytes(parent.ToInt64()).CopyTo(b,8);BitConverter.GetBytes(unicode.ToInt64()).CopyTo(b,16);BitConverter.GetBytes(NtAttributes).CopyTo(b,24);BitConverter.GetBytes(security.ToInt64()).CopyTo(b,32);return b;
 }
 static string NtResult(int status){
  if(status==0)return "nt-zero";
  if(status==0x103)return "nt-pending";
  uint x=unchecked((uint)status);
  if(x==0xc000000d)return "nt-parameter";
  if(x==0xc0000022)return "nt-access";
  if(x==0xc0000035)return "nt-collision";
  if(x==0xc0000034||x==0xc000003a)return "nt-name-path";
  if(x==0xc000050b)return "nt-reparse";
  if(x==0xc0000043)return "nt-sharing";
  if(x==0xc00000bb)return "nt-unsupported";
  if(x==0xc0000103)return "nt-not-directory";
  return "nt-other";
 }
 void AllocateFrame(NtFrame f,int i,byte[] image){
  Live();detail="nt-frame-allocation";
  Need(nativeFrames.Count==1&&Object.ReferenceEquals(nativeFrames[0],f)&&!f.Submitted&&!f.Completed&&i>=0&&i<6&&f.Ptr[i]==IntPtr.Zero&&f.Image[i]==null&&image!=null&&image.Length>=4&&image.Length<=4096);
  f.Image[i]=(byte[])image.Clone();
  // Direct assignment to already-owned frame slot; no native operation intervenes.
  f.Ptr[i]=Marshal.AllocHGlobal(image.Length);
  Need(Valid(f.Ptr[i])&&(f.Ptr[i].ToInt64()&7)==0);
  for(int j=0;j<6;j++)if(j!=i)Need(f.Ptr[j]!=f.Ptr[i]);
  Marshal.Copy(f.Image[i],0,f.Ptr[i],image.Length);Live();
 }
 bool SameImage(NtFrame f,int i){
  Need(f.Image[i]!=null&&Valid(f.Ptr[i]));
  byte[] observed=new byte[f.Image[i].Length];Marshal.Copy(f.Ptr[i],observed,0,observed.Length);
  return observed.AsSpan().SequenceEqual(f.Image[i]);
 }
 void RetireFrame(NtFrame f,bool create){
  detail="nt-frame-retire";Live();
  Need(nativeFrames.Count==1&&Object.ReferenceEquals(nativeFrames[0],f)&&f.Submitted&&f.Completed);
  for(int i=5;i>=0;i--){
   if(i==5&&!create){Need(f.Ptr[i]==IntPtr.Zero&&f.Image[i]==null);continue;}
   Need(Valid(f.Ptr[i])&&f.Image[i]!=null);
   Marshal.FreeHGlobal(f.Ptr[i]);f.Ptr[i]=IntPtr.Zero;f.Image[i]=null;Live();
  }
  Need(nativeFrames.Remove(f)&&nativeFrames.Count==0);Live();
 }
 string NtName(Pin p){
  Live();detail="nt-parent-name";Need(Eq(Id(p.Handle,p.Path),p.Id));
  var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(p.Handle,b,(uint)b.Capacity,2);
  string name=b.ToString();
  Need(n>0&&n<b.Capacity&&n==b.Length&&name.Length<=512&&Regex.IsMatch(name,@"\A\\Device\\HarddiskVolume[1-9][0-9]{0,8}\\[ -~]+\z")&&name.EndsWith(p.Path.Substring(2),StringComparison.Ordinal));
  int split=name.IndexOf('\\',@"\Device\".Length);Need(split>0&&Eq(name.Substring(split),p.Path.Substring(2)));
  Need(Eq(Id(p.Handle,p.Path),p.Id));Live();return name;
 }
 void NativeParentStable(Pin original,Pin native,string expected){
  Live();detail="nt-parent-bind";Need(original!=null&&native!=null&&Eq(original.Path,native.Path)&&Eq(original.Id,native.Id)&&original.Handle!=native.Handle);
  Stable(original,false);Stable(native,false);Need(Eq(NtName(original),expected)&&Eq(NtName(native),expected));Live();
 }
 Pin NativeOpenOrCreate(string supplied,string path,Pin parent,byte[] security,bool create){
  Need(OrdinaryNtPositiveCapabilityApproved&&nativeFrames.Count==0);Live();
  if(create){
   Need(parent!=null&&Object.ReferenceEquals(parent,nativeParent)&&held.Contains(parent.Handle)&&security!=null&&security.Length>=20&&security.Length<=4096);
   Need(Regex.IsMatch(supplied,@"\AHubOrdinaryEmpty-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\z")&&Eq(path,parent.Path+"\\"+supplied));
  }else{
   Need(parent==null&&security==null&&Eq(supplied,NtName(ancestors[ancestors.Count-1]))&&Eq(path,ancestors[ancestors.Count-1].Path));
  }
  var f=new NtFrame();nativeFrames.Add(f); // ledger before first native allocation, never disposed by a finally
  byte[] name=Encoding.Unicode.GetBytes(supplied+"\0");Need(name.Length>=4&&name.Length<=1026);
  AllocateFrame(f,0,name);AllocateFrame(f,1,UnicodeImage(checked((ushort)(name.Length-2)),f.Ptr[0]));
  if(create)AllocateFrame(f,5,security);
  AllocateFrame(f,2,AttributesImage(create?parent.Handle:IntPtr.Zero,f.Ptr[1],create?f.Ptr[5]:IntPtr.Zero,create));
  byte[] io=new byte[16];BitConverter.GetBytes(int.MinValue).CopyTo(io,0);BitConverter.GetBytes(ulong.MaxValue).CopyTo(io,8);
  AllocateFrame(f,3,io);AllocateFrame(f,4,new byte[8]);
  Live();Current();
  if(create){NativeParentStable(ancestors[ancestors.Count-1],parent,nativeParentName);Absent();}else{Ancestors();Need(Eq(supplied,NtName(ancestors[ancestors.Count-1])));}
  detail="nt-frame-precall";for(int i=0;i<5;i++)Need(SameImage(f,i));if(create)Need(SameImage(f,5));
  ProviderBeforeCall();Live();f.Submitted=true;
  detail="nt-call";
  int status;
  try{status=stockProvider.Call(f.Ptr[4],create?ROOT_CREATE_ACCESS:NtParentAccess,f.Ptr[2],f.Ptr[3],IntPtr.Zero,NtNormal,SR|SW,create?NtCreate:NtOpen,NtOptions,IntPtr.Zero,0);}
  catch{detail="nt-exception";Park();throw;}
  // Pending output may still be written: preserve entire frame and do not read it.
  if(status==0x103){detail="nt-pending";Park();}
  // Record any valid returned handle immediately, even contradictory terminal status. Never retry.
  IntPtr h=Marshal.ReadIntPtr(f.Ptr[4]);if(Valid(h))Keep(h);
  detail=NtResult(status);if(status!=0||!Valid(h))Park();
  detail="nt-completion";
  int ios=Marshal.ReadInt32(f.Ptr[3],0);ulong info=unchecked((ulong)Marshal.ReadInt64(f.Ptr[3],8));
  Need(ios==0&&info==(create?2UL:1UL));Need(SameImage(f,0)&&SameImage(f,1)&&SameImage(f,2)&&(!create||SameImage(f,5)));
  f.Completed=true;Live();Pin p=new Pin{Path=path,Handle=h,Id=Id(h,path)};
  RetireFrame(f,create);return p;
 }
 Pin Create(){
  Live();var original=ancestors[ancestors.Count-1];string nt=NtName(original);nativeParentName=nt;
  At("nt-parent-open");nativeParent=NativeOpenOrCreate(nt,original.Path,null,null,false);
  NativeParentStable(original,nativeParent,nt);
  At("root-absent");Absent();At("root-pre-token");Current();Live();
  var sd=Security(user,group);CheckSecurity(sd,user,group);
  byte[] b=new byte[sd.BinaryLength];sd.GetBinaryForm(b,0);
  At("root-create");string leaf=root.Substring(original.Path.Length+1);
  Need(Eq(root,original.Path+"\\"+leaf));
  Pin p=NativeOpenOrCreate(leaf,root,nativeParent,b,true);
  NativeParentStable(original,nativeParent,nt);Need(Eq(NtName(p),nt+"\\"+leaf));return p;
 }
 void Empty(Pin p){
  Stable(p,true);Acl(p.Handle);
  detail="roster";using(var e=Directory.EnumerateFileSystemEntries(p.Path).GetEnumerator()){Need(!e.MoveNext());}
  Stable(p,true);Acl(p.Handle);NativeParentStable(ancestors[ancestors.Count-1],nativeParent,nativeParentName);Need(Eq(NtName(p),nativeParentName+"\\"+p.Path.Substring(nativeParent.Path.Length+1)));Live();
 }
 void Run(string profile,string sid,string nonce,long until){
  Need(OrdinaryNtPositiveCapabilityApproved&&StockNtProviderApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8);
  Need(Interlocked.CompareExchange(ref once,1,0)==0&&ValidNonce(nonce)&&ValidUser(sid));
  long now=Stopwatch.GetTimestamp();Need(until>now&&until-now<=Stopwatch.Frequency*120L);deadline=until;
  // Resolve only the exact documented stock API. Unavailable means refusal, no fallback.
  At("profile-path");Need(Eq(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),Local(profile)));
  root=Local(profile+"\\HubOrdinaryEmpty-"+nonce);drive=Path.GetPathRoot(root);
  At("token-open");token=Primary();At("token-no-impersonation");NoImpersonation();At("token-user");user=TokenSid(token,TokenUser,16);At("token-group");group=TokenSid(token,TokenPrimaryGroup,8);At("token-statistics");tokenId=TokenId(token);
  At("token-policy");Need(Eq(user.Value,sid)&&!user.IsWellKnown(WellKnownSidType.LocalSystemSid));Current();At("stock-provider");AdmitStockProvider();ProviderBeforeCall();
  At("profile-map");Map();At("profile-ancestors");string name=drive;ancestors.Add(Open(name,RA,SR|SW));
  foreach(string part in profile.Substring(3).Split('\\')){
   name=Path.Combine(name,part);Need(ancestors.Count<32);ancestors.Add(Open(name,RA,SR|SW));
  }
  At("profile-identity");Need(Eq(name,profile));Ancestors();At("root-absent");Absent();At("root-pre-token");Current();Live();
  At("root-create");Pin p=Create();Need(!ancestors.Exists(q=>Eq(q.Id,p.Id)));At("root-initial-empty");Empty(p);Ancestors();At("root-post-token");Current();At("root-final-empty");Empty(p);Live();
  // FileDispositionInfo is enum value 4; exact owned empty directory only.
  At("root-disposition");Need(SetFileInformationByHandle(p.Handle,4,new byte[]{1},1));At("root-close");Close(p.Handle);At("root-absence");Absent();At("root-post-identity");Ancestors();Current();Live();NativeParentStable(ancestors[ancestors.Count-1],nativeParent,nativeParentName);At("nt-parent-close");Close(nativeParent.Handle);nativeParent=null;nativeParentName=null;
  At("ancestor-close");for(int i=ancestors.Count-1;i>=0;i--)Close(ancestors[i].Handle);
  ancestors.Clear();At("stock-provider-retire");RetireStockProvider();At("token-final");Current();At("token-close");Close(token);token=IntPtr.Zero;Need(held.Count==0&&pending==IntPtr.Zero&&nativeFrames.Count==0&&nativeParent==null&&nativeParentName==null&&stockProvider==null);At("complete");Live();
 }
 public static string ObservePositiveVenue(string profile,string sid,string nonce,long until){
  var owner=new HubOrdinaryNtPositiveDirectory();
  try{owner.Run(profile,sid,nonce,until);}
  catch{owner.Park();throw;}
  return "nt-positive-venue-only";
 }
}
