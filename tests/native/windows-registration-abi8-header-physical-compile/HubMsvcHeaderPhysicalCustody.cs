// Dormant read-only four fixed-header physical custody observation. No catalog/WinTrust/SDK process or networking APIs.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public static class HubMsvcHeaderPhysicalCustody {
 static readonly bool HeaderPhysicalCustodyApproved=false;
 const int FileAttributeTagInfo=9,FileIdInfo=18;
 const uint VolumeNameGuid=1,ReadAttributes=0x80,ShareRead=1,OpenExisting=3,BackupSemantics=0x02000000,OpenReparsePoint=0x00200000;
 const long HeaderCap=4194304;
 const int DirectoryCap=64;
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out] byte[] value,uint bytes);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder name,uint length,uint flags);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetDriveTypeW(string root);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetVolumeNameForVolumeMountPointW(string root,StringBuilder name,uint length);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetWindowsDirectoryW(StringBuilder buffer,uint length);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetSystemDirectoryW(StringBuilder buffer,uint length);
 public sealed class Row {
  public readonly int Role;
  public readonly string HeaderSHA256;
  public readonly long Bytes;
  public readonly bool NamedPhysicalEquivalent,Qualified;
  internal Row(int role,string sha,long bytes){Role=role;HeaderSHA256=sha;Bytes=bytes;NamedPhysicalEquivalent=true;Qualified=false;}
 }
 sealed class DirPin {
  internal readonly string Path,Final,Volume;
  internal readonly byte[] Identity;
  internal readonly SafeFileHandle Handle;
  internal DirPin(string path,string final,string volume,byte[] id,SafeFileHandle handle){Path=path;Final=final;Volume=volume;Identity=id;Handle=handle;}
 }
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Header physical custody refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static void SafeComponent(string c){
  Need(c!=null&&c.Length>0&&c.Length<=180&&c!="."&&c!=".."&&!c.StartsWith(" ")&&!c.EndsWith(" ")&&!c.EndsWith("."));
  foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
  Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
 }
 static void PlainNamed(string p,bool directory){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p));
  var parts=p.Substring(3).Split('\\');string current=p.Substring(0,3);
  for(int i=0;i<parts.Length;i++){
   SafeComponent(parts[i]);current=Path.Combine(current,parts[i]);FileAttributes attr=File.GetAttributes(current);
   Need((attr&FileAttributes.ReparsePoint)==0&&((attr&FileAttributes.Directory)!=0)==(i<parts.Length-1||directory));
  }
 }
 static void RolePath(string p,int role){
  PlainNamed(p,false);
  string suffix=role==0?@"\\Microsoft Visual Studio\\(2022|2026|18)\\(Enterprise|Professional|Community|BuildTools)\\VC\\Tools\\MSVC\\14\.52\.37025\\include\\vcruntime\.h\z":
   role==1?@"\\Windows Kits\\10\\Include\\10\.0\.26100\.0\\ucrt\\corecrt\.h\z":
   role==2?@"\\Windows Kits\\10\\Include\\10\.0\.26100\.0\\shared\\sdkddkver\.h\z":
   @"\\Windows Kits\\10\\Include\\10\.0\.26100\.0\\um\\Windows\.h\z";
  Need(role>=0&&role<4&&Regex.IsMatch(p,suffix,RegexOptions.IgnoreCase));
 }
 static string Final(SafeFileHandle handle){
  var b=new StringBuilder(512);uint n=GetFinalPathNameByHandleW(handle,b,(uint)b.Capacity,VolumeNameGuid);
  Need(n>0&&n<b.Capacity&&b.Length==(int)n);
  string p=b.ToString();Need(Regex.IsMatch(p,@"\A\\\\\?\\Volume\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}\\"));
  return p;
 }
 static byte[] Identity(SafeFileHandle handle,bool directory){
  Need(handle!=null&&!handle.IsInvalid&&!handle.IsClosed);
  var tag=new byte[8];var id=new byte[24];
  Need(GetFileInformationByHandleEx(handle,FileAttributeTagInfo,tag,8)&&GetFileInformationByHandleEx(handle,FileIdInfo,id,24));
  uint attr=BitConverter.ToUInt32(tag,0);Need((attr&0x400U)==0&&((attr&0x10U)!=0)==directory&&BitConverter.ToUInt32(tag,4)==0);
  bool nonzero=false;for(int i=8;i<24;i++)nonzero|=id[i]!=0;Need(nonzero);
  return id;
 }
 static string HashHeld(FileStream f,long bytes){
  Need(f!=null&&f.CanRead&&f.CanSeek&&!f.CanWrite&&f.Length==bytes&&bytes>0&&bytes<=HeaderCap);
  f.Position=0;var h=SHA256.Create();
  try{
   var raw=new byte[65536];long read=0;
   while(read<bytes){int n=f.Read(raw,0,(int)Math.Min(raw.Length,bytes-read));Need(n>0);h.TransformBlock(raw,0,n,null,0);read+=n;}
   Need(f.ReadByte()==-1&&f.Length==bytes);h.TransformFinalBlock(Array.Empty<byte>(),0,0);
   return Convert.ToHexString(h.Hash).ToLowerInvariant();
  }finally{h.Dispose();f.Position=0;}
 }
 static void Stable(FileStream held,string path,string final,byte[] id,long bytes,string sha){
  PlainNamed(path,false);
  Need(Final(held.SafeFileHandle)==final&&Identity(held.SafeFileHandle,false).AsSpan().SequenceEqual(id)&&Eq(HashHeld(held,bytes),sha));
  using(var fresh=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
   Need(Final(fresh.SafeFileHandle)==final&&Identity(fresh.SafeFileHandle,false).AsSpan().SequenceEqual(id)&&Eq(HashHeld(fresh,bytes),sha));
  }
  PlainNamed(path,false);
 }
 // Explicit absolute DOS root, never a drive-relative "C:" nor an inferred default current directory.
 static string RootOf(string path){
  Need(path!=null&&path.Length>=3&&path[0]>='A'&&path[0]<='Z'&&path[1]==':'&&path[2]=='\\'&&Eq(Path.GetFullPath(path),path));
  return path.Substring(0,3);
 }
 static string Volume(string root){
  Need(root!=null&&Regex.IsMatch(root,@"\A[A-Z]:\\\z")&&GetDriveTypeW(root)==3);
  var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(root,b,(uint)b.Capacity));
  string p=b.ToString();Need(Regex.IsMatch(p,@"\A\\\\\?\\Volume\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}\\\z"));
  return p;
 }
 static bool FinalMatches(string got,string dos,string volume){
  Need(got!=null&&dos!=null&&volume!=null&&got.Length>=volume.Length&&dos.Length>=3);
  // Case-folded spelling is conditional only: the caller's separate held and fresh physical IDs must agree.
  return Fold(got.Substring(0,volume.Length),volume)&&Fold(got.Substring(volume.Length),dos.Substring(3));
 }
 static SafeFileHandle OpenAttributes(string path){
  var h=CreateFileW(path,ReadAttributes,ShareRead,IntPtr.Zero,OpenExisting,BackupSemantics|OpenReparsePoint,IntPtr.Zero);
  if(h==null||h.IsInvalid||h.IsClosed){if(h!=null)h.Dispose();Need(false);}return h;
 }
 static void SameFresh(SafeFileHandle held,string path,string final,string volume,byte[] id,bool directory){
  Need(Fold(Volume(RootOf(path)),volume)&&Eq(Final(held),final)&&Identity(held,directory).AsSpan().SequenceEqual(id)&&FinalMatches(final,path,volume));
  using(var named=OpenAttributes(path)){Need(Eq(Final(named),final)&&Identity(named,directory).AsSpan().SequenceEqual(id));}
  // Canonical volume-GUID reopen is a second independently opened physical name; never only a case comparison.
  using(var canonical=OpenAttributes(final)){Need(Eq(Final(canonical),final)&&Identity(canonical,directory).AsSpan().SequenceEqual(id));}
  Need(Fold(Volume(RootOf(path)),volume)&&Eq(Final(held),final)&&Identity(held,directory).AsSpan().SequenceEqual(id));
 }
 static void HoldDir(string path,Dictionary<string,DirPin> pins){
  if(pins.TryGetValue(path,out DirPin existing)){Need(Eq(existing.Path,path));return;}
  Need(pins.Count<DirectoryCap);
  string root=RootOf(path);
  if(!Eq(path,root))PlainNamed(path,true);
  // The root pin is opened directly through its independently resolved canonical volume GUID path.
  string volume=Volume(root);SafeFileHandle h=OpenAttributes(Eq(path,root)?volume:path);bool retained=false;
  try{
   string final=Final(h);byte[] id=Identity(h,true);Need(FinalMatches(final,path,volume));
   var p=new DirPin(path,final,volume,id,h);
   SameFresh(h,path,final,volume,id,true);
   pins.Add(path,p);retained=true;
  }finally{if(!retained)h.Dispose();}
 }
 static void HoldAncestors(string path,Dictionary<string,DirPin> pins){
  string root=RootOf(path);
  HoldDir(root,pins);string current=root;
  foreach(string part in path.Substring(3).Split('\\')){if(part.Length==0){Need(Eq(path,root));continue;}SafeComponent(part);current=Path.Combine(current,part);HoldDir(current,pins);}
  Need(Eq(current,path));
 }
 static void RecheckDirs(Dictionary<string,DirPin> pins){
  Need(pins.Count>0&&pins.Count<=DirectoryCap);
  // Repeated identity observations, not an exclusive namespace guarantee.
  foreach(var p in pins.Values){if(!Eq(p.Path,RootOf(p.Path)))PlainNamed(p.Path,true);SameFresh(p.Handle,p.Path,p.Final,p.Volume,p.Identity,true);}
 }
 static string FixedWindowsDir(bool system){
  var b=new StringBuilder(260);uint n=system?GetSystemDirectoryW(b,(uint)b.Capacity):GetWindowsDirectoryW(b,(uint)b.Capacity);
  Need(n>0&&n<b.Capacity&&b.Length==(int)n);string p=b.ToString();PlainNamed(p,true);return p;
 }
 public static Row[] ObserveDormant(FileStream[] held,string[] expected,string[] roots,string systemRoot){
  Need(HeaderPhysicalCustodyApproved&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
  Need(held!=null&&expected!=null&&roots!=null&&held.Length==4&&expected.Length==4&&roots.Length==4);
  string nativeWindows=FixedWindowsDir(false),nativeSystem=FixedWindowsDir(true),systemDir=Path.Combine(systemRoot,"System32");
  Need(Fold(nativeWindows,systemRoot)&&Fold(nativeSystem,systemDir));
  string[] leaf={"vcruntime.h","corecrt.h","sdkddkver.h","Windows.h"};
  var pins=new Dictionary<string,DirPin>(StringComparer.OrdinalIgnoreCase);
  var ids=new byte[4][];var finals=new string[4];var volumes=new string[4];var paths=new string[4];var sizes=new long[4];
  try{
   HoldAncestors(systemRoot,pins);HoldAncestors(systemDir,pins);
   DirPin win=pins[systemRoot],sys=pins[systemDir];
   SameFresh(win.Handle,nativeWindows,win.Final,win.Volume,win.Identity,true);
   SameFresh(sys.Handle,nativeSystem,sys.Final,sys.Volume,sys.Identity,true);
   for(int i=0;i<4;i++){
    Need(held[i]!=null&&expected[i]!=null&&Regex.IsMatch(expected[i],@"\A[a-f0-9]{64}\z")&&held[i].CanRead&&!held[i].CanWrite&&held[i].CanSeek);
    string p=held[i].Name;RolePath(p,i);Need(Eq(Path.Combine(roots[i],leaf[i]),p));PlainNamed(roots[i],true);HoldAncestors(roots[i],pins);
    string volume=Volume(RootOf(p));byte[] id=Identity(held[i].SafeFileHandle,false);string final=Final(held[i].SafeFileHandle);
    Need(FinalMatches(final,p,volume));SameFresh(held[i].SafeFileHandle,p,final,volume,id,false);
    for(int j=0;j<i;j++)Need(!ReferenceEquals(held[i],held[j])&&!id.AsSpan().SequenceEqual(ids[j])&&!Fold(final,finals[j])&&!Fold(roots[i],roots[j]));
    ids[i]=id;finals[i]=final;volumes[i]=volume;paths[i]=p;sizes[i]=held[i].Length;
    Stable(held[i],p,final,id,sizes[i],expected[i]);
   }
   RecheckDirs(pins);
   var rows=new Row[4];
   for(int i=0;i<4;i++){
    SameFresh(held[i].SafeFileHandle,paths[i],finals[i],volumes[i],ids[i],false);
    Stable(held[i],paths[i],finals[i],ids[i],sizes[i],expected[i]);
    rows[i]=new Row(i,expected[i],sizes[i]);
   }
   RecheckDirs(pins);return rows;
  }finally{foreach(var p in pins.Values){p.Handle.Dispose();Need(p.Handle.IsClosed);}}
 }
}
