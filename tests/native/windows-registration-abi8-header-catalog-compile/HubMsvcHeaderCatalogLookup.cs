// Dormant data-only first catalog-lookup observations for four fixed stock header roles.
// No catalog file open, verifier invocation, catalog/store mutation, download, process or admission.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public static class HubMsvcHeaderCatalogLookup {
 static readonly bool HeaderCatalogLookupApproved=false;
 const int FileAttributeTagInfo=9,FileIdInfo=18;
 const uint VolumeNameGuid=1;
 const long HeaderCap=4194304;
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out] byte[] value,uint bytes);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder name,uint length,uint flags);
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CryptCATAdminAcquireContext2(out IntPtr admin,IntPtr subsystem,[MarshalAs(UnmanagedType.LPWStr)]string algorithm,IntPtr policy,uint flags);
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CryptCATAdminCalcHashFromFileHandle2(IntPtr admin,IntPtr file,ref uint bytes,[Out] byte[] hash,uint flags);
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true)]
 static extern IntPtr CryptCATAdminEnumCatalogFromHash(IntPtr admin,[In] byte[] hash,uint bytes,uint flags,IntPtr previous);
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct CatalogInfo {
  public uint Size;
  [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)]public string Path;
 }
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CryptCATCatalogInfoFromContext(IntPtr catalog,ref CatalogInfo info,uint flags);
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CryptCATAdminReleaseCatalogContext(IntPtr admin,IntPtr catalog,uint flags);
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool CryptCATAdminReleaseContext(IntPtr admin,uint flags);
 public sealed class Row {
  public readonly int Role;
  public readonly string Category,HeaderSHA256;
  public readonly bool RawSipEqual,FoundFirst,StockCatalogPathShape,Qualified;
  internal Row(int role,string cat,string sha,bool raw,bool found,bool shape){Role=role;Category=cat;HeaderSHA256=sha;RawSipEqual=raw;FoundFirst=found;StockCatalogPathShape=shape;Qualified=false;}
 }
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Header catalog lookup refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static void SafeComponent(string c){
  Need(c!=null&&c.Length>0&&c.Length<=180&&c!="."&&c!=".."&&!c.StartsWith(" ")&&!c.EndsWith(" ")&&!c.EndsWith("."));
  foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
  Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
 }
 static void PlainFile(string p){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p));
  var parts=p.Substring(3).Split('\\');string current=p.Substring(0,3);
  for(int i=0;i<parts.Length;i++){
   SafeComponent(parts[i]);current=Path.Combine(current,parts[i]);FileAttributes attr=File.GetAttributes(current);
   Need((attr&FileAttributes.ReparsePoint)==0&&((attr&FileAttributes.Directory)!=0)==(i<parts.Length-1));
  }
 }
 static void RolePath(string p,int role){
  PlainFile(p);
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
 static byte[] FileIdentity(SafeFileHandle handle){
  Need(handle!=null&&!handle.IsInvalid&&!handle.IsClosed);
  var tag=new byte[8];var id=new byte[24];
  Need(GetFileInformationByHandleEx(handle,FileAttributeTagInfo,tag,8)&&GetFileInformationByHandleEx(handle,FileIdInfo,id,24));
  Need((BitConverter.ToUInt32(tag,0)&(0x10U|0x400U))==0&&BitConverter.ToUInt32(tag,4)==0);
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
  PlainFile(path);
  Need(Final(held.SafeFileHandle)==final&&FileIdentity(held.SafeFileHandle).AsSpan().SequenceEqual(id)&&Eq(HashHeld(held,bytes),sha));
  using(var fresh=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
   Need(Final(fresh.SafeFileHandle)==final&&FileIdentity(fresh.SafeFileHandle).AsSpan().SequenceEqual(id)&&Eq(HashHeld(fresh,bytes),sha));
  }
  PlainFile(path);
 }
 static bool StockCatalogShape(string p,string systemRoot){
  // Path classification only, no opening catalog or claiming provider file identity.
  Need(systemRoot!=null&&systemRoot.Length>=4&&systemRoot.Length<=128&&systemRoot[1]==':'&&systemRoot[2]=='\\'&&Eq(Path.GetFullPath(systemRoot),systemRoot));
  const string suffix=@"\\System32\\CatRoot\\\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}\\[A-Za-z0-9._-]{1,128}\.cat\z";
  if(p==null||p.Length>240||!Regex.IsMatch(p,@"\A"+Regex.Escape(systemRoot)+suffix,RegexOptions.IgnoreCase))return false;
  try{Need(Eq(Path.GetFullPath(p),p));foreach(string c in p.Substring(3).Split('\\'))SafeComponent(c);return true;}
  catch(InvalidOperationException){return false;}
 }
 static Row One(IntPtr admin,FileStream held,string expected,int role,string systemRoot){
  Need(held!=null&&expected!=null&&Regex.IsMatch(expected,@"\A[a-f0-9]{64}\z"));
  string path=held.Name;RolePath(path,role);
  long bytes=held.Length;string final=Final(held.SafeFileHandle);byte[] id=FileIdentity(held.SafeFileHandle);
  Stable(held,path,final,id,bytes,expected);
  bool added=false;IntPtr catalog=IntPtr.Zero;Row result=null;
  try{
   held.SafeFileHandle.DangerousAddRef(ref added);Need(added);
   IntPtr file=held.SafeFileHandle.DangerousGetHandle();uint n=0;
   held.Position=0;
   Need(CryptCATAdminCalcHashFromFileHandle2(admin,file,ref n,null,0)&&n==32);
   byte[] hash=new byte[32];held.Position=0;
   Need(CryptCATAdminCalcHashFromFileHandle2(admin,file,ref n,hash,0)&&n==32);
   held.Position=0;
   bool raw=Eq(Convert.ToHexString(hash).ToLowerInvariant(),expected);
   if(!raw){result=new Row(role,"sip-not-raw",expected,false,false,false);}
   else{
    Marshal.SetLastPInvokeError(0);
    catalog=CryptCATAdminEnumCatalogFromHash(admin,hash,32,0,IntPtr.Zero);
    int error=Marshal.GetLastPInvokeError();
    if(catalog==IntPtr.Zero){result=new Row(role,error==0?"catalog-null-zero":error==1168?"catalog-null-notfound":"catalog-null-other",expected,true,false,false);}
    else{
     var info=new CatalogInfo{Size=524,Path=String.Empty};
     Need(CryptCATCatalogInfoFromContext(catalog,ref info,0)&&info.Size==524&&info.Path!=null&&info.Path.Length>0&&info.Path.Length<260);
     bool shape=StockCatalogShape(info.Path,systemRoot);
     result=new Row(role,shape?"catalog-first-stock-shape":"catalog-first-other-shape",expected,true,true,shape);
    }
   }
  }finally{
   try{if(catalog!=IntPtr.Zero)Need(CryptCATAdminReleaseCatalogContext(admin,catalog,0));}
   finally{if(added)held.SafeFileHandle.DangerousRelease();}
  }
  Stable(held,path,final,id,bytes,expected);Need(result!=null);return result;
 }
 public static Row[] ObserveDormant(FileStream[] held,string[] digests,string systemRoot){
  Need(HeaderCatalogLookupApproved&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&Marshal.SizeOf<CatalogInfo>()==524);
  Need(held!=null&&digests!=null&&held.Length==4&&digests.Length==4);
  var ids=new byte[4][];var finals=new string[4];
  for(int i=0;i<4;i++){
   Need(held[i]!=null);RolePath(held[i].Name,i);ids[i]=FileIdentity(held[i].SafeFileHandle);finals[i]=Final(held[i].SafeFileHandle);
   for(int j=0;j<i;j++)Need(!ReferenceEquals(held[i],held[j])&&!ids[i].AsSpan().SequenceEqual(ids[j])&&!String.Equals(finals[i],finals[j],StringComparison.OrdinalIgnoreCase));
  }
  IntPtr admin=IntPtr.Zero;
  try{
   Need(CryptCATAdminAcquireContext2(out admin,IntPtr.Zero,"SHA256",IntPtr.Zero,0)&&admin!=IntPtr.Zero);
   var rows=new Row[4];for(int i=0;i<4;i++)rows[i]=One(admin,held[i],digests[i],i,systemRoot);
   return rows;
  }finally{if(admin!=IntPtr.Zero)Need(CryptCATAdminReleaseContext(admin,0));}
 }
}
