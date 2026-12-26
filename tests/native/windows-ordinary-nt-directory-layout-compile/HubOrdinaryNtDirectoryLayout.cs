// Dormant compile/API-layout contract only. No native call is exposed or made.
using System;
using System.Runtime.InteropServices;

public static class HubOrdinaryNtDirectoryLayout {
 private static readonly bool NativeCapabilityApproved=false;
 private const uint ROOT_ACCESS=0x00130081;
 private const uint PARENT_ACCESS=0x00100080;
 private const uint SHARE_READ_WRITE=3;
 private const uint FILE_CREATE=2, FILE_OPEN=1;
 private const uint DIRECTORY_SYNC_NONALERT=0x21;
 private const uint ATTRIBUTES_CASE_INSENSITIVE_DONT_REPARSE=0x1040;
 private const uint FILE_ATTRIBUTE_NORMAL=0x80;
 [StructLayout(LayoutKind.Sequential)]
 private struct UnicodeString { public ushort Length,MaximumLength; public IntPtr Buffer; }
 [StructLayout(LayoutKind.Sequential)]
 private struct ObjectAttributes {
  public uint Length; public IntPtr RootDirectory,ObjectName; public uint Attributes;
  public IntPtr SecurityDescriptor,SecurityQualityOfService;
 }
 [StructLayout(LayoutKind.Explicit,Size=16)]
 private struct IoStatusBlock {
  [FieldOffset(0)] public int Status;
  [FieldOffset(0)] public IntPtr Pointer;
  [FieldOffset(8)] public UIntPtr Information;
 }
 [DllImport("ntdll.dll",ExactSpelling=true,CallingConvention=CallingConvention.Winapi)]
 private static extern int NtCreateFile(out IntPtr fileHandle,uint desiredAccess,
  ref ObjectAttributes objectAttributes,ref IoStatusBlock ioStatusBlock,
  IntPtr allocationSize,uint fileAttributes,uint shareAccess,uint createDisposition,
  uint createOptions,IntPtr eaBuffer,uint eaLength);
 private static bool Valid(IntPtr h) { return h!=IntPtr.Zero&&h!=new IntPtr(-1); }
 private static bool Complete(int status,IoStatusBlock io,IntPtr h,ulong expected) {
  return status==0&&io.Status==0&&io.Information.ToUInt64()==expected&&Valid(h);
 }
 private static void Need(bool v) { if(!v)throw new InvalidOperationException("Dormant NT directory layout refused."); }
 private static int Off<T>(string name) { return Marshal.OffsetOf(typeof(T),name).ToInt32(); }
 public static int PureControls() {
  Need(!NativeCapabilityApproved&&IntPtr.Size==8&&RuntimeInformation.ProcessArchitecture==Architecture.X64);
  Need(Marshal.SizeOf(typeof(UnicodeString))==16&&Off<UnicodeString>("Length")==0&&Off<UnicodeString>("MaximumLength")==2&&Off<UnicodeString>("Buffer")==8);
  Need(Marshal.SizeOf(typeof(ObjectAttributes))==48&&Off<ObjectAttributes>("Length")==0&&Off<ObjectAttributes>("RootDirectory")==8&&Off<ObjectAttributes>("ObjectName")==16&&Off<ObjectAttributes>("Attributes")==24&&Off<ObjectAttributes>("SecurityDescriptor")==32&&Off<ObjectAttributes>("SecurityQualityOfService")==40);
  Need(Marshal.SizeOf(typeof(IoStatusBlock))==16&&Off<IoStatusBlock>("Status")==0&&Off<IoStatusBlock>("Pointer")==0&&Off<IoStatusBlock>("Information")==8);
  Need(ROOT_ACCESS==0x00130081&&PARENT_ACCESS==0x00100080&&SHARE_READ_WRITE==3&&FILE_CREATE==2&&FILE_OPEN==1&&DIRECTORY_SYNC_NONALERT==0x21&&ATTRIBUTES_CASE_INSENSITIVE_DONT_REPARSE==0x1040&&FILE_ATTRIBUTE_NORMAL==0x80);
  var io=new IoStatusBlock{Status=0,Information=new UIntPtr(2)};
  Need(Complete(0,io,new IntPtr(1),2));
  Need(!Complete(0x103,io,new IntPtr(1),2)&&!Complete(unchecked((int)0xc000000d),io,new IntPtr(1),2));
  Need(!Complete(0,io,IntPtr.Zero,2)&&!Complete(0,io,new IntPtr(-1),2)&&!Complete(0,io,new IntPtr(1),1));
  io.Status=unchecked((int)0xc000000d);Need(!Complete(0,io,new IntPtr(1),2));
  io.Status=0;io.Information=new UIntPtr(1);Need(Complete(0,io,new IntPtr(1),1)&&!Complete(0,io,new IntPtr(1),2));
  return 10;
 }
}
