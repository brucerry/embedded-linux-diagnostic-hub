// Dormant read-only actual process token identity/elevation gate for the future isolated max-one launcher.
// No alternate token, impersonation, token mutation, process creation or output.
using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;

internal static class HubDotnetRuntimeLaunchToken {
 static readonly bool RuntimeLaunchTokenObservationApproved=false;
 const uint TOKEN_QUERY=0x0008;
 const int TokenUser=1,TokenType=8,TokenElevation=20,ERROR_INSUFFICIENT_BUFFER=122;
 const int SID_MIN=8,SID_MAX=68,TOKEN_USER_X64=16,TOKEN_CAP=1024;
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr GetCurrentProcess();
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool OpenProcessToken(IntPtr process,uint access,out SafeAccessTokenHandle token);
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetTokenInformation(SafeAccessTokenHandle token,int kind,IntPtr data,uint bytes,out uint returned);
 [DllImport("advapi32.dll",ExactSpelling=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool IsValidSid(IntPtr sid);
 [DllImport("advapi32.dll",ExactSpelling=true)] static extern uint GetLengthSid(IntPtr sid);
 static void Need(bool b){if(!b)throw new InvalidOperationException("Runtime launch token refused.");}
 static void Context(){
  Need(RuntimeLaunchTokenObservationApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8);
 }
 static byte[] Expected(SecurityIdentifier sid){
  Need(sid!=null&&!sid.IsWellKnown(WellKnownSidType.LocalSystemSid)&&sid.BinaryLength>=SID_MIN&&sid.BinaryLength<=SID_MAX);
  var raw=new byte[sid.BinaryLength];sid.GetBinaryForm(raw,0);Need(raw[0]==1&&raw[1]<=15&&raw.Length==8+4*raw[1]);return raw;
 }
 static IntPtr Read(SafeAccessTokenHandle token,int kind,uint min,uint max,out uint n){
  Need(token!=null&&!token.IsInvalid&&!token.IsClosed&&min>0&&max>=min&&max<=TOKEN_CAP);
  uint cap;bool first=GetTokenInformation(token,kind,IntPtr.Zero,0,out cap);int err=Marshal.GetLastWin32Error();
  Need(!first&&err==ERROR_INSUFFICIENT_BUFFER&&cap>=min&&cap<=max);
  IntPtr p=Marshal.AllocHGlobal((int)cap);Need(p!=IntPtr.Zero);
  try{Need(GetTokenInformation(token,kind,p,cap,out n)&&n==cap);return p;}
  catch{Marshal.FreeHGlobal(p);throw;}
 }
 static int ReadExactDword(SafeAccessTokenHandle token,int kind){
  uint got;IntPtr p=Read(token,kind,4,4,out got);
  try{Need(got==4);return Marshal.ReadInt32(p);}
  finally{Marshal.FreeHGlobal(p);}
 }
 static byte[] ReadUser(SafeAccessTokenHandle token){
  uint got;IntPtr p=Read(token,TokenUser,TOKEN_USER_X64+SID_MIN,TOKEN_CAP,out got);
  try{
   IntPtr sid=Marshal.ReadIntPtr(p);ulong begin=unchecked((ulong)p.ToInt64()),addr=unchecked((ulong)sid.ToInt64());
   Need(sid!=IntPtr.Zero&&addr>=begin&&addr-begin>=TOKEN_USER_X64&&addr-begin<=got-SID_MIN);
   ulong offset=addr-begin;int count=Marshal.ReadByte(sid,1);Need(Marshal.ReadByte(sid,0)==1&&count<=15);
   int n=8+4*count;Need(n>=SID_MIN&&n<=SID_MAX&&offset+(ulong)n<=got&&IsValidSid(sid)&&GetLengthSid(sid)==(uint)n);
   var copy=new byte[n];Marshal.Copy(sid,copy,0,n);
   var check=new SecurityIdentifier(copy,0);Need(check.BinaryLength==n);return copy;
  }finally{Marshal.FreeHGlobal(p);}
 }
 static void Check(IntPtr process,byte[] expected){
  Need(process!=IntPtr.Zero);
  SafeAccessTokenHandle token=null;
  try{
   Need(OpenProcessToken(process,TOKEN_QUERY,out token)&&token!=null&&!token.IsInvalid&&!token.IsClosed);
   // Process token must be primary; TOKEN_ELEVATION is an exact DWORD, not a group heuristic.
   Need(ReadExactDword(token,TokenType)==1&&ReadExactDword(token,TokenElevation)==0);
   byte[] sid=ReadUser(token);Need(sid.AsSpan().SequenceEqual(expected));
   // Retain one exact token handle and repeat elevation/type around the identity observation.
   Need(ReadExactDword(token,TokenElevation)==0&&ReadExactDword(token,TokenType)==1);
  }finally{if(token!=null){token.Dispose();Need(token.IsClosed);}}
 }
 // expectedOwner must come from the already-held canonical controller parent directory ACL.
 // The launcher calls this immediately before CreateProcessW; current process only, never a thread token.
 internal static void CheckParent(SecurityIdentifier expectedOwner){
  Context();byte[] expected=Expected(expectedOwner);IntPtr process=GetCurrentProcess();
  Need(process!=IntPtr.Zero);Check(process,expected); // pseudo handle is never closed.
 }
 // The launcher alone owns the still-suspended child process handle. No arbitrary PID opening.
 // Caller must also have admitted actual parent, job membership and image identity, before one resume.
 internal static void CheckSuspendedChild(SafeHandle process,SecurityIdentifier expectedOwner){
  Context();byte[] expected=Expected(expectedOwner);Need(process!=null&&!process.IsInvalid&&!process.IsClosed);
  bool held=false;
  try{process.DangerousAddRef(ref held);Need(held&&!process.IsInvalid&&!process.IsClosed);Check(process.DangerousGetHandle(),expected);}
  finally{if(held)process.DangerousRelease();}
 }
}
