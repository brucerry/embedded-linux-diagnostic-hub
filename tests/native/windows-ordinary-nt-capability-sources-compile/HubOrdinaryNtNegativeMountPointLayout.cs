// Separate dormant negative-reparse fixture image grammar only.
// No filesystem open, mutation, privilege query/adjust, DeviceIoControl or NtCreateFile call.
using System;
using System.Text;
using System.Text.RegularExpressions;

public static class HubOrdinaryNtNegativeMountPointLayout {
 private static readonly bool NegativeFixtureApproved=false;
 private const uint MountPointTag=0xa0000003;
 private const int ReparseEncountered=unchecked((int)0xc000050b);
 private static void Need(bool ok){if(!ok)throw new InvalidOperationException("Dormant negative junction layout refused.");}
 private static bool TargetName(string p){
  // Only fixed synthetic ProgramData fixture shape, never profile/system or arbitrary caller path.
  return p!=null&&Regex.IsMatch(p,@"\AC:\\ProgramData\\HubNtNegative-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\\Target\z");
 }
 private static byte[] MakeMountPoint(string target){
  Need(TargetName(target)&&BitConverter.IsLittleEndian);
  byte[] sn=Encoding.Unicode.GetBytes(@"\??\"+target),pn=Encoding.Unicode.GetBytes(target);
  Need(sn.Length>0&&pn.Length>0&&sn.Length<=512&&pn.Length<=512);
  int printOffset=sn.Length+2,dataLength=8+sn.Length+2+pn.Length+2;
  Need(dataLength<=2048&&printOffset<=ushort.MaxValue);
  byte[] body=new byte[8+dataLength];
  BitConverter.GetBytes(MountPointTag).CopyTo(body,0);
  BitConverter.GetBytes(checked((ushort)dataLength)).CopyTo(body,4);
  // Reserved and SubstituteNameOffset zero. All offsets relative to PathBuffer.
  BitConverter.GetBytes(checked((ushort)sn.Length)).CopyTo(body,10);
  BitConverter.GetBytes(checked((ushort)printOffset)).CopyTo(body,12);
  BitConverter.GetBytes(checked((ushort)pn.Length)).CopyTo(body,14);
  sn.CopyTo(body,16);pn.CopyTo(body,16+printOffset);
  return body;
 }
 private static bool ExactMountPoint(string target,byte[] received){
  if(!TargetName(target)||received==null||received.Length<16||received.Length>2056)return false;
  byte[] expected=MakeMountPoint(target);
  return received.AsSpan().SequenceEqual(expected);
 }
 private static bool ExactNegativeStatus(int status,IntPtr output){
  // Mere status candidate: actual completion and unchanged fixture must be proved separately.
  return status==ReparseEncountered&&output==IntPtr.Zero;
 }
 public static int PureControls(){
  Need(!NegativeFixtureApproved&&BitConverter.IsLittleEndian);
  const string t=@"C:\ProgramData\HubNtNegative-12345678-1234-4abc-8abc-123456789abc\Target";
  Need(TargetName(t)&&!TargetName(t+"\n")&&!TargetName(@"C:\Windows\Target")&&!TargetName(t+"\\Other"));
  byte[] b=MakeMountPoint(t);Need(BitConverter.ToUInt32(b,0)==MountPointTag&&BitConverter.ToUInt16(b,4)==b.Length-8&&BitConverter.ToUInt16(b,6)==0&&BitConverter.ToUInt16(b,8)==0);
  Need(ExactMountPoint(t,b));byte[] drift=(byte[])b.Clone();drift[0]^=1;Need(!ExactMountPoint(t,drift));
  drift=(byte[])b.Clone();drift[12]^=2;Need(!ExactMountPoint(t,drift));drift=(byte[])b.Clone();drift[drift.Length-1]=1;Need(!ExactMountPoint(t,drift));
  Need(!ExactMountPoint(t,new byte[b.Length-1])&&!ExactMountPoint(t,new byte[b.Length+1])&&!ExactMountPoint(t,null));
  Need(ExactNegativeStatus(ReparseEncountered,IntPtr.Zero)&&!ExactNegativeStatus(ReparseEncountered,new IntPtr(-1))&&!ExactNegativeStatus(ReparseEncountered,new IntPtr(1)));
  Need(!ExactNegativeStatus(0,IntPtr.Zero)&&!ExactNegativeStatus(unchecked((int)0xc0000035),IntPtr.Zero)&&!ExactNegativeStatus(unchecked((int)0xc0000022),IntPtr.Zero));
  return 8;
 }
}
