// Dormant read-only effective existing host privilege lease. No adjustment or filesystem operation.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public sealed class HubNtNegativeHostPrivilegeLease {
 private static readonly bool ReadOnlyPrivilegeObservationApproved=true;
 private static int used;
 private const uint TOKEN_QUERY=8;
 private const int TokenPrivileges=3,TokenType=8,TokenStatistics=10,TokenElevation=20;
 private const uint Enabled=2,Removed=4,Known=0x80000007;
 [StructLayout(LayoutKind.Sequential)] private struct Luid { public uint Low;public int High; }
 [DllImport("kernel32.dll",ExactSpelling=true)] private static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll",ExactSpelling=true)] private static extern IntPtr GetCurrentThread();
 [DllImport("kernel32.dll",ExactSpelling=true)] private static extern uint GetCurrentThreadId();
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] private static extern bool OpenProcessToken(IntPtr process,uint desiredAccess,out IntPtr token);
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] private static extern bool OpenThreadToken(IntPtr thread,uint desiredAccess,[MarshalAs(UnmanagedType.Bool)]bool asSelf,out IntPtr token);
 [DllImport("advapi32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] private static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,uint size,out uint returned);
 [DllImport("advapi32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] private static extern bool LookupPrivilegeValueW(string system,string name,out Luid luid);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] private static extern bool CloseHandle(IntPtr handle);
 private IntPtr token,temporary;
 private long deadline;
 private uint thread;
 private byte[] tokenIdentity;
 private ulong privilegeLuid;
 private bool admitted,retired;
 private int emitted;
 private string phase="admission";
 private HubNtNegativeHostPrivilegeLease(){}
 private static bool Valid(IntPtr h){return h!=IntPtr.Zero&&h!=new IntPtr(-1);}
 private static void Need(bool v){if(!v)throw new InvalidOperationException("Existing host privilege gate refused.");}
 private void Live(){Need(deadline>Stopwatch.GetTimestamp()&&GetCurrentThreadId()==thread);}
 private void Park(){
  if(Interlocked.CompareExchange(ref emitted,1,0)==0){try{Console.WriteLine("HUB_NT_NEGATIVE_PRIVILEGE_REFUSED phase="+phase);Console.Out.Flush();}catch{}}
  for(;;){Thread.Sleep(1000);GC.KeepAlive(this);}
 }
 private void NoThreadToken(){
  Live();phase="thread-token";Need(temporary==IntPtr.Zero);
  bool ok=OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,true,out temporary);int error=Marshal.GetLastWin32Error();
  if(ok){Need(Valid(temporary));Need(CloseHandle(temporary));temporary=IntPtr.Zero;Need(false);}
  Need(temporary==IntPtr.Zero&&error==1008);Live();
 }
 private byte[] Query(IntPtr t,int kind,uint size){
  Live();Need((t==token||t==temporary)&&Valid(t)&&size>=4&&size<=4096);
  IntPtr p=Marshal.AllocHGlobal((int)size);Need(p!=IntPtr.Zero);
  try{
   for(int i=0;i<(int)size;i++)Marshal.WriteByte(p,i,0xff);
   uint n;Need(GetTokenInformation(t,kind,p,size,out n)&&n==size);
   byte[] b=new byte[size];Marshal.Copy(p,b,0,b.Length);Live();return b;
  }finally{Marshal.FreeHGlobal(p);}
 }
 private byte[] Identity(IntPtr t){
  phase="primary-type";Need(BitConverter.ToUInt32(Query(t,TokenType,4),0)==1&&BitConverter.ToUInt32(Query(t,TokenElevation,4),0)==1);
  phase="token-statistics";byte[] s=Query(t,TokenStatistics,56);
  Need(BitConverter.ToUInt64(s,0)!=0&&BitConverter.ToUInt64(s,8)!=0&&BitConverter.ToUInt32(s,24)==1);
  // Keep token ID, authentication ID and ModifiedId, no raw fields emitted.
  byte[] id=new byte[24];Buffer.BlockCopy(s,0,id,0,16);Buffer.BlockCopy(s,48,id,16,8);return id;
 }
 private static string SelectPrivilege(byte[] b,ulong target){
  Need(BitConverter.IsLittleEndian&&b!=null&&b.Length>=4&&b.Length<=4096&&target!=0);
  uint count=BitConverter.ToUInt32(b,0);Need(count<=341&&4UL+12UL*count==(ulong)b.Length);
  var seen=new HashSet<ulong>();int matches=0;uint flags=0;
  for(int i=0;i<(int)count;i++){
   int at=4+i*12;ulong luid=BitConverter.ToUInt64(b,at);uint a=BitConverter.ToUInt32(b,at+8);
   Need(luid!=0&&seen.Add(luid)&&(a&~Known)==0);
   if(luid==target){matches++;flags=a;}
  }
  Need(matches<=1);
  if(matches==0)return "absent";
  if((flags&Removed)!=0)return "removed";
  return (flags&Enabled)==0?"disabled":"enabled";
 }
 private string ExistingPrivilege(IntPtr t){
  phase="privilege-size";Live();
  uint size;bool first=GetTokenInformation(t,TokenPrivileges,IntPtr.Zero,0,out size);int err=Marshal.GetLastWin32Error();
  Need(!first&&err==122&&size>=4&&size<=4096&&(size-4)%12==0);
  phase="privilege-read";return SelectPrivilege(Query(t,TokenPrivileges,size),privilegeLuid);
 }
 private void RecheckCore(string expected){
  Live();NoThreadToken();
  Need(tokenIdentity!=null&&Identity(token).AsSpan().SequenceEqual(tokenIdentity));
  Need(expected=="enabled"||expected=="absent"||expected=="disabled"||expected=="removed");Need(ExistingPrivilege(token)==expected);
  phase="current-primary";Need(temporary==IntPtr.Zero);
  bool ok=OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,out temporary);
  Need(ok&&Valid(temporary)&&temporary!=token);
  Need(Identity(temporary).AsSpan().SequenceEqual(tokenIdentity)&&ExistingPrivilege(temporary)==expected);
  phase="temporary-close";Need(CloseHandle(temporary));temporary=IntPtr.Zero;
  NoThreadToken();Need(Identity(token).AsSpan().SequenceEqual(tokenIdentity));Live();
 }
 // This is an internal future single-use issuer, not a public boolean capability.
 // The current flag is false and there is no caller in this source.
 internal static HubNtNegativeHostPrivilegeLease Acquire(long until){
  Need(ReadOnlyPrivilegeObservationApproved&&RuntimeInformation.IsOSPlatform(OSPlatform.Windows)&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8);
  Need(Interlocked.CompareExchange(ref used,1,0)==0);
  var p=new HubNtNegativeHostPrivilegeLease();p.deadline=until;p.thread=GetCurrentThreadId();
  try{
   long now=Stopwatch.GetTimestamp();Need(until>now&&until-now<=120*Stopwatch.Frequency&&p.thread!=0);p.NoThreadToken();
   p.phase="primary-open";bool ok=OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,out p.token);Need(ok&&Valid(p.token));
   p.tokenIdentity=p.Identity(p.token);p.phase="privilege-lookup";
   Luid luid;Need(Marshal.SizeOf<Luid>()==8);Need(LookupPrivilegeValueW(null,"SeCreateSymbolicLinkPrivilege",out luid));
   p.privilegeLuid=((ulong)unchecked((uint)luid.High)<<32)|luid.Low;Need(p.privilegeLuid!=0);
   string category=p.ExistingPrivilege(p.token);
   if(category!="enabled"){
    // Known read-only refusal: retire exact token before finite refusal; no fixture and no adjustment.
    p.RecheckCore(category);p.phase="privilege-"+category;Need(p.temporary==IntPtr.Zero&&CloseHandle(p.token));p.token=IntPtr.Zero;p.retired=true;
    throw new KnownUnavailable(category);
   }
   p.RecheckCore("enabled");p.admitted=true;return p;
  }catch{
   if(p.retired&&p.token==IntPtr.Zero&&p.temporary==IntPtr.Zero)throw;
   p.Park();throw;
  }
 }
 internal void Recheck(){
  try{Need(ReadOnlyPrivilegeObservationApproved&&admitted&&!retired);RecheckCore("enabled");}
  catch{Park();throw;}
 }
 internal void Retire(){
  try{Recheck();phase="primary-close";Need(temporary==IntPtr.Zero&&CloseHandle(token));token=IntPtr.Zero;admitted=false;retired=true;}
  catch{Park();throw;}
 }
 private sealed class KnownUnavailable:InvalidOperationException {
  internal readonly string Category;
  internal KnownUnavailable(string category):base("Existing host privilege unavailable."){
   Need(category=="absent"||category=="disabled"||category=="removed");Category=category;
  }
 }
 // Capability-only current-host observation; never creates a fixture or returns a live authority.
 public static string ObserveReadOnlyVenue(long until){
  Need(ReadOnlyPrivilegeObservationApproved);
  try{
   var lease=Acquire(until);lease.Retire();return "enabled";
  }catch(KnownUnavailable e){return e.Category;}
 }
 // Pure grammar only. No real token or privilege observation.
 private static byte[] Image(ulong target,uint attributes){
  byte[] b=new byte[16];BitConverter.GetBytes(1u).CopyTo(b,0);BitConverter.GetBytes(target).CopyTo(b,4);BitConverter.GetBytes(attributes).CopyTo(b,12);return b;
 }
 public static int PureControls(){
  Need(SelectPrivilege(Image(7,Enabled),7)=="enabled");
  Need(SelectPrivilege(Image(7,0),7)=="disabled"&&SelectPrivilege(Image(7,Removed|Enabled),7)=="removed");
  Need(SelectPrivilege(Image(8,Enabled),7)=="absent"&&SelectPrivilege(new byte[4],7)=="absent");
  return 3;
 }
}
