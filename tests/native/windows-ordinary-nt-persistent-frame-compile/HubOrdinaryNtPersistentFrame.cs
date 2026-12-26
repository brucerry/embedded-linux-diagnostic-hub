// Dormant persistent unmanaged frame ABI. No NtCreateFile or allocator invocation is exposed.
using System;
using System.Runtime.InteropServices;

public static class HubOrdinaryNtPersistentFrame {
 private static readonly bool PersistentNativeApproved=false;
 private const uint CASE_INSENSITIVE_DONT_REPARSE=0x1040;
 private const uint DIR_SYNC=0x21, SHARE_RW=3, ATTRIBUTE_NORMAL=0x80;
 private const uint CREATE=2, OPEN=1, ROOT_ACCESS=0x00130081, PARENT_ACCESS=0x00100080;
 private const int StatusPending=0x103;
 private enum Slot { Name=0, Unicode=1, Attributes=2, IoStatus=3, OutHandle=4, Security=5 }
 private enum Outcome { KnownSuccess, ExactNegativeCandidate, Uncertain }
 [DllImport("ntdll.dll",ExactSpelling=true,CallingConvention=CallingConvention.Winapi)]
 private static extern int NtCreateFile(IntPtr outFileHandle,uint desiredAccess,
  IntPtr objectAttributes,IntPtr ioStatusBlock,IntPtr allocationSize,uint fileAttributes,
  uint shareAccess,uint createDisposition,uint createOptions,IntPtr eaBuffer,uint eaLength);
 private static void Need(bool ok){if(!ok)throw new InvalidOperationException("Dormant persistent NT frame refused.");}
 private static bool Valid(IntPtr h){return h!=IntPtr.Zero&&h!=new IntPtr(-1);}
 private static Outcome Classify(int status,int ioStatus,ulong information,IntPtr h,ulong expected){
  if(expected!=1&&expected!=2)return Outcome.Uncertain;
  if(status==0&&ioStatus==0&&information==expected&&Valid(h))return Outcome.KnownSuccess;
  // Descriptor only: even exact negative requires separately witnessed terminal/custody proof.
  if(status==unchecked((int)0xc000050b)&&h==IntPtr.Zero)return Outcome.ExactNegativeCandidate;
  return Outcome.Uncertain;
 }
 private static byte[] UnicodeImage(ushort length,ulong name){
  Need(length>=2&&length<=480&&(length&1)==0&&name!=0&&(name&7)==0);
  byte[] b=new byte[16];BitConverter.GetBytes(length).CopyTo(b,0);
  BitConverter.GetBytes(checked((ushort)(length+2))).CopyTo(b,2);
  BitConverter.GetBytes(name).CopyTo(b,8);return b;
 }
 private static byte[] AttributesImage(ulong parent,ulong unicode,ulong security,bool create){
  Need(unicode!=0&&(unicode&7)==0&&(!create?(parent==0&&security==0):(parent!=0&&parent!=ulong.MaxValue&&security!=0&&(security&7)==0)));
  byte[] b=new byte[48];BitConverter.GetBytes(48u).CopyTo(b,0);
  BitConverter.GetBytes(parent).CopyTo(b,8);BitConverter.GetBytes(unicode).CopyTo(b,16);
  BitConverter.GetBytes(CASE_INSENSITIVE_DONT_REPARSE).CopyTo(b,24);
  BitConverter.GetBytes(security).CopyTo(b,32);return b;
 }
 // This ledger is deliberately never instantiated by the compile-only caller.
 // Registration must be held by the future single ordinary-child custodian before any allocation.
 private sealed class Frame {
  private readonly IntPtr[] slots=new IntPtr[6];
  private readonly int[] sizes=new int[6];
  private bool registered,submitted,retainedOutput,uncertain;
  private IntPtr output;
  private Frame(){}
  private void RequireDormantRefusal(){Need(PersistentNativeApproved);}
  private void Register(){RequireDormantRefusal();Need(!registered&&!submitted);registered=true;}
  private void Allocate(Slot slot,int bytes){
   RequireDormantRefusal();Need(registered&&!submitted&&!uncertain);
   int i=(int)slot;Need(i>=0&&i<slots.Length&&slots[i]==IntPtr.Zero&&sizes[i]==0);
   Need((slot==Slot.Name&&bytes>=4&&bytes<=482&&(bytes&1)==0)||
    (slot==Slot.Unicode&&bytes==16)||(slot==Slot.Attributes&&bytes==48)||
    (slot==Slot.IoStatus&&bytes==16)||(slot==Slot.OutHandle&&bytes==8)||
    (slot==Slot.Security&&bytes>=20&&bytes<=4096));
   // Direct assignment is the provisional ledger entry; no call/validation intervenes.
   slots[i]=Marshal.AllocHGlobal(bytes);sizes[i]=bytes;
   if(!Valid(slots[i])||(slots[i].ToInt64()&7)!=0){uncertain=true;Need(false);}
   for(int j=0;j<slots.Length;j++){if(j!=i&&slots[j]==slots[i]){uncertain=true;Need(false);}}
   for(int j=0;j<bytes;j++)Marshal.WriteByte(slots[i],j,0);
  }
  private void MarkSubmitted(){
   RequireDormantRefusal();Need(registered&&!submitted&&!uncertain);
   for(int i=0;i<5;i++)Need(Valid(slots[i])&&sizes[i]>0);
   // Future external custody must separately prove exact input image, token, held parent, deadline.
   // No native call is wired here.
   submitted=true;
  }
  private void RetainOutputOnce(IntPtr observed){
   RequireDormantRefusal();Need(registered&&submitted&&!retainedOutput);
   output=observed;retainedOutput=true;
   if(!Valid(output)){uncertain=true;Need(false);}
   // Future custodian must independently verify native ID/name/ACL and hold ledger through retirement.
  }
  // No FreeHGlobal, finalizer, Dispose, native operation, submission or retirement owner is exposed.
  // Unknown/pending/contradictory outcomes must keep the same ledger alive in future actual controller.
 }
 public static int PureControls(){
  Need(!PersistentNativeApproved&&IntPtr.Size==8&&BitConverter.IsLittleEndian&&RuntimeInformation.ProcessArchitecture==Architecture.X64);
  Need(ROOT_ACCESS==0x00130081&&PARENT_ACCESS==0x00100080&&SHARE_RW==3&&DIR_SYNC==0x21&&CREATE==2&&OPEN==1&&ATTRIBUTE_NORMAL==0x80);
  var u=UnicodeImage(4,0x1000);Need(u.Length==16&&BitConverter.ToUInt16(u,0)==4&&BitConverter.ToUInt16(u,2)==6&&BitConverter.ToUInt32(u,4)==0&&BitConverter.ToUInt64(u,8)==0x1000);
  var a=AttributesImage(0x20,0x1000,0x2000,true);Need(a.Length==48&&BitConverter.ToUInt32(a,0)==48&&BitConverter.ToUInt32(a,4)==0&&BitConverter.ToUInt64(a,8)==0x20&&BitConverter.ToUInt64(a,16)==0x1000&&BitConverter.ToUInt32(a,24)==0x1040&&BitConverter.ToUInt32(a,28)==0&&BitConverter.ToUInt64(a,32)==0x2000&&BitConverter.ToUInt64(a,40)==0);
  a=AttributesImage(0,0x1000,0,false);Need(BitConverter.ToUInt64(a,8)==0&&BitConverter.ToUInt64(a,32)==0&&BitConverter.ToUInt64(a,40)==0);
  Need(Classify(0,0,2,new IntPtr(1),2)==Outcome.KnownSuccess&&Classify(0,0,1,new IntPtr(1),1)==Outcome.KnownSuccess);
  Need(Classify(StatusPending,0,2,new IntPtr(1),2)==Outcome.Uncertain&&Classify(0,StatusPending,2,new IntPtr(1),2)==Outcome.Uncertain);
  Need(Classify(0,0,1,new IntPtr(1),2)==Outcome.Uncertain&&Classify(0,0,2,IntPtr.Zero,2)==Outcome.Uncertain&&Classify(0,0,2,new IntPtr(-1),2)==Outcome.Uncertain&&Classify(0,0,7,new IntPtr(1),7)==Outcome.Uncertain);
  Need(Classify(unchecked((int)0xc000050b),0,0,IntPtr.Zero,2)==Outcome.ExactNegativeCandidate&&Classify(unchecked((int)0xc000050b),0,0,new IntPtr(1),2)==Outcome.Uncertain);
  Need(Classify(unchecked((int)0xc0000035),0,0,IntPtr.Zero,2)==Outcome.Uncertain&&Classify(unchecked((int)0xc000000d),0,0,IntPtr.Zero,2)==Outcome.Uncertain);
  Reject(()=>UnicodeImage(3,0x1000));Reject(()=>UnicodeImage(482,0x1000));Reject(()=>UnicodeImage(4,0x1001));
  Reject(()=>AttributesImage(0,0x1000,0x2000,true));Reject(()=>AttributesImage(0x20,0x1000,0,true));Reject(()=>AttributesImage(0x20,0x1000,0,false));
  return 12;
 }
 private static void Reject(Action action){bool refused=false;try{action();}catch(InvalidOperationException){refused=true;}Need(refused);}
}
