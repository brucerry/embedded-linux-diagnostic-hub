// Separate parent-token read-only diagnostic. No child, account, registry, directory or launch effects.
// Exact query framing copied from reviewed HubDotnetRuntimeLaunchToken.cs. Original source unchanged.
using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;

public static class HubDotnetRuntimeParentTokenClassification {
 static readonly bool ParentTokenClassificationApproved=true;
 const uint TOKEN_QUERY=0x0008;
 const int TokenUser=1,TokenType=8,TokenElevation=20,ERROR_INSUFFICIENT_BUFFER=122;
 const int SID_MIN=8,SID_MAX=68,TOKEN_USER_X64=16,TOKEN_CAP=1024;
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr GetCurrentProcess();
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetTokenInformation(TokenOwner token,int kind,IntPtr data,uint bytes,out uint returned);
 [DllImport("advapi32.dll",ExactSpelling=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool IsValidSid(IntPtr sid);
 [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint GetLengthSid(IntPtr sid);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CloseHandle(IntPtr handle);
 sealed class TokenOwner:SafeHandleZeroOrMinusOneIsInvalid {
  internal TokenOwner(IntPtr handle):base(true){SetHandle(handle);}
  bool closeSucceeded;
  protected override bool ReleaseHandle(){closeSucceeded=CloseHandle(handle);return closeSucceeded;}
  internal void CloseExact(){Dispose();Need(IsClosed&&closeSucceeded);}
 }
 static IntPtr retainedRaw;
 static TokenOwner retained;
 static int submitted;
 // Fixed diagnostic labels only, read by the held-source caller on refusal.
 static string diagnosticPhase="not-entered";
 static void Need(bool b){if(!b)throw new InvalidOperationException("Parent token classification refused.");}
 static void Park(){for(;;)System.Threading.Thread.Sleep(1000);}
 static void Context(){
  Need(ParentTokenClassificationApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8);
 }
 static IntPtr Read(TokenOwner token,int kind,uint min,uint max,out uint n){
  string prefix=diagnosticPhase;
  diagnosticPhase=prefix+"-admission";
  Need(token!=null&&!token.IsInvalid&&!token.IsClosed&&min>0&&max>=min&&max<=TOKEN_CAP);
  diagnosticPhase=prefix+"-size";
  uint cap;bool first=GetTokenInformation(token,kind,IntPtr.Zero,0,out cap);int err=Marshal.GetLastWin32Error();
  Need(!first&&err==ERROR_INSUFFICIENT_BUFFER&&cap>=min&&cap<=max);
  diagnosticPhase=prefix+"-allocate";
  IntPtr p=Marshal.AllocHGlobal((int)cap);Need(p!=IntPtr.Zero);
  diagnosticPhase=prefix+"-read";
  try{Need(GetTokenInformation(token,kind,p,cap,out n)&&n==cap);return p;}
  catch{Marshal.FreeHGlobal(p);throw;}
 }
 // TOKEN_ELEVATION is a documented fixed DWORD; no null-buffer sizing query.
 // Keep the same held token and exact four-byte result, with no retry or fallback.
 static int ReadExactElevation(TokenOwner token){
  string prefix=diagnosticPhase;
  diagnosticPhase=prefix+"-fixed-admission";
  Need(token!=null&&!token.IsInvalid&&!token.IsClosed);
  diagnosticPhase=prefix+"-fixed-allocate";
  IntPtr p=Marshal.AllocHGlobal(4);Need(p!=IntPtr.Zero);
  try{
   Marshal.WriteInt32(p,-1);
   diagnosticPhase=prefix+"-fixed-query";
   uint n;bool ok=GetTokenInformation(token,TokenElevation,p,4,out n);
   int err=Marshal.GetLastWin32Error();
   if(!ok){
    diagnosticPhase=prefix+(err==5?"-fixed-denied":err==87?"-fixed-invalid":err==ERROR_INSUFFICIENT_BUFFER?"-fixed-insufficient":"-fixed-other-error");
    Need(false);
   }
   diagnosticPhase=prefix+"-fixed-length";Need(n==4);
   diagnosticPhase=prefix+"-fixed-value";
   return Marshal.ReadInt32(p);
  }finally{Marshal.FreeHGlobal(p);}
 }
 static int ReadExactDword(TokenOwner token,int kind){
  if(kind==TokenElevation)return ReadExactElevation(token);
  string prefix=diagnosticPhase;
  uint got;IntPtr p=Read(token,kind,4,4,out got);
  try{diagnosticPhase=prefix+"-value";Need(got==4);return Marshal.ReadInt32(p);}
  finally{Marshal.FreeHGlobal(p);}
 }
 static byte[] ReadUser(TokenOwner token){
  string prefix=diagnosticPhase;
  uint got;IntPtr p=Read(token,TokenUser,TOKEN_USER_X64+SID_MIN,TOKEN_CAP,out got);
  try{
   diagnosticPhase=prefix+"-layout";
   IntPtr sid=Marshal.ReadIntPtr(p);ulong begin=unchecked((ulong)p.ToInt64()),addr=unchecked((ulong)sid.ToInt64());
   Need(sid!=IntPtr.Zero&&addr>=begin&&addr-begin>=TOKEN_USER_X64&&addr-begin<=got-SID_MIN);
   ulong offset=addr-begin;int count=Marshal.ReadByte(sid,1);Need(Marshal.ReadByte(sid,0)==1&&count<=15);
   int n=8+4*count;Need(n>=SID_MIN&&n<=SID_MAX&&offset+(ulong)n<=got&&IsValidSid(sid)&&GetLengthSid(sid)==(uint)n);
   diagnosticPhase=prefix+"-copy";
   var copy=new byte[n];Marshal.Copy(sid,copy,0,n);
   diagnosticPhase=prefix+"-managed";
   var check=new SecurityIdentifier(copy,0);Need(check.BinaryLength==n);return copy;
  }finally{Marshal.FreeHGlobal(p);}
 }

 // Finite result only after exact held token normal close, no raw identities or proof of private-root ownership.
 // Does not call or activate the original launch-token CheckParent/CheckSuspendedChild.
 public static string ObserveCurrent(){
  diagnosticPhase="context";
  Context();diagnosticPhase="submit";Need(System.Threading.Interlocked.CompareExchange(ref submitted,1,0)==0&&retainedRaw==IntPtr.Zero&&retained==null);
  diagnosticPhase="process";
  IntPtr process=GetCurrentProcess();Need(process!=IntPtr.Zero);
  bool ok;
  diagnosticPhase="open";
  try{ok=OpenProcessToken(process,TOKEN_QUERY,out retainedRaw);}
  catch{Park();throw;}
  if(!ok){if(retainedRaw!=IntPtr.Zero)Park();Need(false);}
  if(retainedRaw==IntPtr.Zero||retainedRaw==new IntPtr(-1))Park();
  try{retained=new TokenOwner(retainedRaw);retainedRaw=IntPtr.Zero;}
  catch{Park();throw;}
  diagnosticPhase="owner";
  Need(retained!=null&&!retained.IsInvalid&&!retained.IsClosed&&retainedRaw==IntPtr.Zero);
  string result="unknown";
  try{
   diagnosticPhase="type";
   int type=ReadExactDword(retained,TokenType);
   diagnosticPhase="elevation";
   int elevation=ReadExactDword(retained,TokenElevation);
   diagnosticPhase="user";
   byte[] sid=ReadUser(retained);
   diagnosticPhase="identity";var identity=new SecurityIdentifier(sid,0);
   diagnosticPhase="policy";
   Need(type==1&&(elevation==0||elevation==1)&&!identity.IsWellKnown(WellKnownSidType.LocalSystemSid));
   diagnosticPhase="repeat-elevation";Need(ReadExactDword(retained,TokenElevation)==elevation);
   diagnosticPhase="repeat-type";Need(ReadExactDword(retained,TokenType)==type);
   diagnosticPhase="repeat-user";Need(ReadUser(retained).AsSpan().SequenceEqual(sid));
   result=elevation==0?"primary-non-elevated":"primary-elevated";
  }finally{
   try{retained.CloseExact();retained=null;}catch{Park();throw;}
  }
  diagnosticPhase="closed";
  Need(retainedRaw==IntPtr.Zero&&retained==null);
  return result;
 }
}
