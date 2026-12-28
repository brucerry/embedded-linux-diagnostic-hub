// Dormant standard-stock OS diagnostic only; four fixed first-catalog header observations.
// No explicit provider loading, catalog file open, verifier, store mutation, process or authority.
using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public static class HubMsvcHeaderCatalogLookup {
 static readonly bool HeaderCatalogLookupApproved=true;
 static readonly bool StockLookupDiagnosticApproved=true;
 static long Deadline;
 static string LastPhase="not-started";
 static void Live(){Need(Stopwatch.GetTimestamp()<Deadline);}
 const int FileAttributeTagInfo=9,FileIdInfo=18;
 const uint VolumeNameGuid=1;
 const long HeaderCap=4194304;
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out] byte[] value,uint bytes);
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder name,uint length,uint flags);
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetModuleHandleExW(uint flags,string name,out IntPtr module);
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",EntryPoint="GetModuleHandleExW",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetModuleFromAddress(uint flags,IntPtr address,out IntPtr module);
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 static extern uint GetModuleFileNameW(IntPtr module,StringBuilder name,uint size);
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool FreeLibrary(IntPtr module);
 [DefaultDllImportSearchPaths(DllImportSearchPath.System32)]
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Ansi)]
 static extern IntPtr GetProcAddress(IntPtr module,[MarshalAs(UnmanagedType.LPStr)]string name);
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct CatalogInfo {
  public uint Size;
  [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)]public string Path;
 }
 [UnmanagedFunctionPointer(CallingConvention.Winapi,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] delegate bool AcquireAdmin(out IntPtr admin,IntPtr subsystem,[MarshalAs(UnmanagedType.LPWStr)]string algorithm,IntPtr policy,uint flags);
 [UnmanagedFunctionPointer(CallingConvention.Winapi,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] delegate bool CalcHash(IntPtr admin,IntPtr file,ref uint bytes,[Out] byte[] hash,uint flags);
 [UnmanagedFunctionPointer(CallingConvention.Winapi,SetLastError=true)]
 delegate IntPtr EnumCat(IntPtr admin,[In] byte[] hash,uint bytes,uint flags,IntPtr previous);
 [UnmanagedFunctionPointer(CallingConvention.Winapi,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] delegate bool CatInfo(IntPtr catalog,ref CatalogInfo info,uint flags);
 [UnmanagedFunctionPointer(CallingConvention.Winapi,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] delegate bool ReleaseCat(IntPtr admin,IntPtr catalog,uint flags);
 [UnmanagedFunctionPointer(CallingConvention.Winapi,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] delegate bool ReleaseAdmin(IntPtr admin,uint flags);
 sealed class NativeApi {
  public AcquireAdmin Acquire;
  public CalcHash Calc;
  public EnumCat Enum;
  public ReleaseCat CatClose;
  public ReleaseAdmin AdminClose;
  public CatInfo Info;
 }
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
   while(read<bytes){Live();int n=f.Read(raw,0,(int)Math.Min(raw.Length,bytes-read));Need(n>0);h.TransformBlock(raw,0,n,null,0);read+=n;}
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
 static readonly string[] ExportNames={
  "CryptCATAdminAcquireContext2","CryptCATAdminCalcHashFromFileHandle2","CryptCATAdminEnumCatalogFromHash",
  "CryptCATAdminReleaseCatalogContext","CryptCATAdminReleaseContext","CryptCATCatalogInfoFromContext"
 };
 sealed class Sec {public uint Va,Vs,Raw,Rs,Flags;}
 static ushort U16(byte[] b,int p){Need(p>=0&&p<=b.Length-2);return (ushort)(b[p]|(b[p+1]<<8));}
 static uint U32(byte[] b,int p){Need(p>=0&&p<=b.Length-4);return (uint)b[p]|((uint)b[p+1]<<8)|((uint)b[p+2]<<16)|((uint)b[p+3]<<24);}
 static bool Over(ulong a,ulong n,ulong b,ulong m){return n>0&&m>0&&a<b+m&&b<a+n;}
 static int Map(Sec[] sections,uint image,uint rva,uint n,out Sec found,out uint available){
  Need(n>0&&rva<image&&(ulong)n<=image-(ulong)rva);found=null;available=0;int offset=0;
  foreach(var x in sections){
   if(rva<x.Va)continue;ulong delta=(ulong)rva-x.Va;
   if(delta>=x.Vs||delta>=x.Rs||n>x.Vs-delta||n>x.Rs-delta)continue;
   Need(found==null&&(ulong)x.Raw+delta<=Int32.MaxValue);found=x;
   available=(uint)Math.Min(x.Vs-delta,x.Rs-delta);offset=(int)((ulong)x.Raw+delta);
  }
  Need(found!=null);return offset;
 }
 static int M(Sec[] sections,uint image,uint rva,uint n){Sec x;uint span;return Map(sections,image,rva,n,out x,out span);}
 static string AsciiName(byte[] b,Sec[] sections,uint image,uint rva,uint er,ulong eend,out uint bytes){
  Need(rva>=er&&(ulong)rva<eend);Sec x;uint span;int off=Map(sections,image,rva,1,out x,out span);int cap=(int)Math.Min(Math.Min((ulong)span,eend-rva),129UL);
  Need(off>=0&&cap>0&&off<=b.Length-cap);int n=0;
  while(n<cap&&b[off+n]!=0){Need(b[off+n]>=33&&b[off+n]<=126);n++;}
  Need(n>0&&n<=128&&n<cap);bytes=(uint)(n+1);return Encoding.ASCII.GetString(b,off,n);
 }
 static uint[] DirectExports(byte[] b){
  Need(b!=null&&b.Length>=1024&&b.Length<=HeaderCap&&U16(b,0)==0x5a4d);
  uint pe=U32(b,60);Need(pe>=64&&pe<=(uint)b.Length-24&&pe<=Int32.MaxValue);int p=(int)pe;
  Need(U32(b,p)==0x4550&&U16(b,p+4)==0x8664);
  int cnt=U16(b,p+6),os=U16(b,p+20),opt=p+24;Need(cnt>=1&&cnt<=96&&os>=120&&opt<=b.Length-os&&U16(b,opt)==0x20b);
  uint image=U32(b,opt+56),headers=U32(b,opt+60),ndirs=U32(b,opt+108);
  int st=opt+os;Need(image>0&&headers>0&&headers<=b.Length&&ndirs>=1&&st<=b.Length-cnt*40&&(ulong)st+(ulong)cnt*40<=headers);
  var sections=new Sec[cnt];
  for(int i=0;i<cnt;i++){
   Live();int q=st+i*40;var x=new Sec{Vs=U32(b,q+8),Va=U32(b,q+12),Rs=U32(b,q+16),Raw=U32(b,q+20),Flags=U32(b,q+36)};
   ulong extent=Math.Max(x.Vs,x.Rs);Need(x.Va>=headers&&x.Vs>0&&extent>0&&x.Va<image&&extent<=image-(ulong)x.Va);
   Need(x.Rs==0||((ulong)x.Raw>=headers&&(ulong)x.Raw<=(ulong)b.Length&&x.Rs<=(ulong)b.Length-x.Raw));
   for(int j=0;j<i;j++){var y=sections[j];Need(!Over(x.Va,extent,y.Va,Math.Max(y.Vs,y.Rs))&&!Over(x.Raw,x.Rs,y.Raw,y.Rs));}
   sections[i]=x;
  }
  uint er=U32(b,opt+112),es=U32(b,opt+116);Need(er>0&&es>=40&&es<=1048576&&er<image&&es<=image-er);
  int eo=M(sections,image,er,es);Need(eo<=b.Length-(int)es&&U32(b,eo)==0);
  uint nf=U32(b,eo+20),nn=U32(b,eo+24),fr=U32(b,eo+28),nr=U32(b,eo+32),or=U32(b,eo+36);
  Need(nf>=6&&nf<=8192&&nn>=6&&nn<=8192&&nn<=nf);
  uint fn=nf*4,ns=nn*4,ons=nn*2;ulong eend=(ulong)er+es;
  Need(fr>=er&&(ulong)fr+fn<=eend&&nr>=er&&(ulong)nr+ns<=eend&&or>=er&&(ulong)or+ons<=eend);
  Need(!Over(fr,fn,er,40)&&!Over(nr,ns,er,40)&&!Over(or,ons,er,40)&&!Over(fr,fn,nr,ns)&&!Over(fr,fn,or,ons)&&!Over(nr,ns,or,ons));
  int fo=M(sections,image,fr,fn),no=M(sections,image,nr,ns),oo=M(sections,image,or,ons);
  var result=new uint[6];string last=null;var nameAt=new uint[(int)nn+1];var nameLen=new uint[(int)nn+1];
  uint dr=U32(b,eo+12),dl;string dll=AsciiName(b,sections,image,dr,er,eend,out dl);Need(String.Equals(dll,"wintrust.dll",StringComparison.OrdinalIgnoreCase));
  nameAt[(int)nn]=dr;nameLen[(int)nn]=dl;
  for(int i=0;i<(int)nn;i++){
   Live();uint ar=U32(b,no+4*i),al;string name=AsciiName(b,sections,image,ar,er,eend,out al);Need(last==null||StringComparer.Ordinal.Compare(last,name)<0);last=name;nameAt[i]=ar;nameLen[i]=al;
   ushort ordinal=U16(b,oo+2*i);Need(ordinal<nf);
   for(int j=0;j<ExportNames.Length;j++)if(Eq(name,ExportNames[j])){
    Need(result[j]==0);uint rva=U32(b,fo+4*ordinal);Need(rva>0&&(rva<er||(ulong)rva>=eend));
    Sec x;uint avail;Map(sections,image,rva,1,out x,out avail);Need((x.Flags&0x20000000U)!=0&&(x.Flags&0x80000000U)==0);
    result[j]=rva;
   }
  }
  Array.Sort(nameAt,nameLen);for(int i=0;i<nameAt.Length;i++){Live();uint ar=nameAt[i],al=nameLen[i];Need(!Over(ar,al,er,40)&&!Over(ar,al,fr,fn)&&!Over(ar,al,nr,ns)&&!Over(ar,al,or,ons)&&(i==0||(ulong)nameAt[i-1]+nameLen[i-1]<=ar));}
  for(int i=0;i<6;i++){Need(result[i]!=0);for(int j=0;j<i;j++)Need(result[i]!=result[j]);}
  return result;
 }
 static byte[] ReadProvider(FileStream f,long n,string sha){
  Need(n>0&&n<=HeaderCap&&f.Length==n);var b=new byte[(int)n];f.Position=0;int at=0;
  while(at<b.Length){Live();int k=f.Read(b,at,Math.Min(65536,b.Length-at));Need(k>0);at+=k;}
  Need(f.ReadByte()==-1&&f.Length==n&&Eq(Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant(),sha));f.Position=0;return b;
 }
 sealed class ModuleRef {
  public IntPtr H;public bool Attempted,Owned;
  public void FromName(string path){
   Need(!Attempted&&!Owned&&H==IntPtr.Zero);Attempted=true;IntPtr h;
   bool ok=GetModuleHandleExW(0,path,out h);H=h;
   if(!ok&&h==IntPtr.Zero){Attempted=false;throw new InvalidOperationException("module absent");}
   Need(ok&&h!=IntPtr.Zero);Owned=true;
  }
  public void FromAddress(IntPtr ptr){
   Need(!Attempted&&!Owned&&H==IntPtr.Zero&&ptr!=IntPtr.Zero);Attempted=true;IntPtr h;
   bool ok=GetModuleFromAddress(4,ptr,out h);H=h;
   if(!ok&&h==IntPtr.Zero){Attempted=false;throw new InvalidOperationException("module address absent");}
   Need(ok&&h!=IntPtr.Zero);Owned=true;
  }
  public void Close(){
   if(!Owned){Need(!Attempted&&H==IntPtr.Zero);return;}
   Need(Attempted&&H!=IntPtr.Zero&&FreeLibrary(H));H=IntPtr.Zero;Owned=false;Attempted=false;
  }
 }
 static string ModulePath(ModuleRef m){
  Need(m.Owned&&m.H!=IntPtr.Zero);var b=new StringBuilder(512);uint n=GetModuleFileNameW(m.H,b,(uint)b.Capacity);
  Need(n>0&&n<b.Capacity&&b.Length==(int)n);return b.ToString();
 }
 static void RecheckModule(ModuleRef m,FileStream f,string expected,string systemRoot,string leaf){
  string p=Path.Combine(systemRoot,"System32",leaf);Need(Eq(f.Name,p));
  string observed=ModulePath(m);Need(String.Equals(observed,p,StringComparison.OrdinalIgnoreCase)&&Eq(Path.GetFullPath(observed),observed));
  PlainFile(observed);string final=Final(f.SafeFileHandle);byte[] id=FileIdentity(f.SafeFileHandle);long n=f.Length;
  Stable(f,p,final,id,n,expected);
  using(var actual=new FileStream(observed,FileMode.Open,FileAccess.Read,FileShare.Read)){
   Need(Final(actual.SafeFileHandle)==final&&FileIdentity(actual.SafeFileHandle).AsSpan().SequenceEqual(id)&&Eq(HashHeld(actual,n),expected));
  }
  PlainFile(observed);
 }
 static void BindModule(ModuleRef m,FileStream f,string expected,string systemRoot,string leaf){
  string p=Path.Combine(systemRoot,"System32",leaf);Need(Eq(f.Name,p));PlainFile(p);m.FromName(p);
  RecheckModule(m,f,expected,systemRoot,leaf);
 }
 static IntPtr FixedExport(ModuleRef m,uint rva,string name){
  Live();Need(m.Owned&&m.H.ToInt64()>0&&m.H.ToInt64()<=Int64.MaxValue-rva);
  IntPtr p=GetProcAddress(m.H,name);Need(p!=IntPtr.Zero&&p.ToInt64()==m.H.ToInt64()+rva);
  var r=new ModuleRef();try{r.FromAddress(p);Need(r.H==m.H);return p;}finally{r.Close();}
 }
 static NativeApi BindApi(ModuleRef w,uint[] rva){
  Need(rva!=null&&rva.Length==6);
  var p=new IntPtr[6];for(int i=0;i<6;i++)p[i]=FixedExport(w,rva[i],ExportNames[i]);
  return new NativeApi{
   Acquire=Marshal.GetDelegateForFunctionPointer<AcquireAdmin>(p[0]),
   Calc=Marshal.GetDelegateForFunctionPointer<CalcHash>(p[1]),
   Enum=Marshal.GetDelegateForFunctionPointer<EnumCat>(p[2]),
   CatClose=Marshal.GetDelegateForFunctionPointer<ReleaseCat>(p[3]),
   AdminClose=Marshal.GetDelegateForFunctionPointer<ReleaseAdmin>(p[4]),
   Info=Marshal.GetDelegateForFunctionPointer<CatInfo>(p[5])
  };
 }
 static Row One(NativeApi api,IntPtr admin,FileStream held,string expected,int role,string systemRoot){
  Live();
  Need(held!=null&&expected!=null&&Regex.IsMatch(expected,@"\A[a-f0-9]{64}\z"));
  string path=held.Name;RolePath(path,role);
  long bytes=held.Length;string final=Final(held.SafeFileHandle);byte[] id=FileIdentity(held.SafeFileHandle);
  Stable(held,path,final,id,bytes,expected);
  bool added=false;IntPtr catalog=IntPtr.Zero;Row result=null;
  try{
   held.SafeFileHandle.DangerousAddRef(ref added);Need(added);
   IntPtr file=held.SafeFileHandle.DangerousGetHandle();uint n=0;
   held.Position=0;Live();
   Need(api.Calc(admin,file,ref n,null,0)&&n==32);Live();
   byte[] hash=new byte[32];held.Position=0;Live();
   Need(api.Calc(admin,file,ref n,hash,0)&&n==32);Live();
   held.Position=0;
   bool raw=Eq(Convert.ToHexString(hash).ToLowerInvariant(),expected);
   if(!raw){result=new Row(role,"sip-not-raw",expected,false,false,false);}
   else{
    Live();Marshal.SetLastPInvokeError(0);
    catalog=api.Enum(admin,hash,32,0,IntPtr.Zero);
    int error=Marshal.GetLastPInvokeError();Live();
    if(catalog==IntPtr.Zero){result=new Row(role,error==0?"catalog-null-zero":error==1168?"catalog-null-notfound":"catalog-null-other",expected,true,false,false);}
    else{
     var info=new CatalogInfo{Size=524,Path=String.Empty};
     Live();Need(api.Info(catalog,ref info,0)&&info.Size==524&&info.Path!=null&&info.Path.Length>0&&info.Path.Length<260);
     Live();bool shape=StockCatalogShape(info.Path,systemRoot);
     result=new Row(role,shape?"catalog-first-stock-shape":"catalog-first-other-shape",expected,true,true,shape);
    }
   }
  }finally{
   try{if(catalog!=IntPtr.Zero)Need(api.CatClose(admin,catalog,0));}
   finally{if(added)held.SafeFileHandle.DangerousRelease();}
  }
  Stable(held,path,final,id,bytes,expected);Need(result!=null);return result;
 }
 static void W16(byte[] b,int p,ushort v){b[p]=(byte)v;b[p+1]=(byte)(v>>8);}
 static void W32(byte[] b,int p,uint v){for(int i=0;i<4;i++)b[p+i]=(byte)(v>>(i*8));}
 static int WriteName(byte[] b,int p,string s){byte[] x=Encoding.ASCII.GetBytes(s);Need(p>=0&&x.Length<b.Length-p);Array.Copy(x,0,b,p,x.Length);b[p+x.Length]=0;return p+x.Length+1;}
 static byte[] SyntheticExports(){
  byte[] b=new byte[2048];W16(b,0,0x5a4d);W32(b,60,128);int p=128,opt=p+24,st=opt+240;
  W32(b,p,0x4550);W16(b,p+4,0x8664);W16(b,p+6,2);W16(b,p+20,240);W16(b,opt,0x20b);
  W32(b,opt+56,0x3000);W32(b,opt+60,0x200);W32(b,opt+108,16);W32(b,opt+112,0x2000);W32(b,opt+116,0x400);
  W32(b,st+8,0x200);W32(b,st+12,0x1000);W32(b,st+16,0x200);W32(b,st+20,0x200);W32(b,st+36,0x60000020);
  st+=40;W32(b,st+8,0x400);W32(b,st+12,0x2000);W32(b,st+16,0x400);W32(b,st+20,0x400);W32(b,st+36,0x40000040);
  int e=0x400;W32(b,e+12,0x2070);W32(b,e+16,1);W32(b,e+20,6);W32(b,e+24,6);W32(b,e+28,0x2030);W32(b,e+32,0x2048);W32(b,e+36,0x2060);
  WriteName(b,0x470,"wintrust.dll");int n=0x480;
  for(int i=0;i<6;i++){W32(b,0x430+4*i,(uint)(0x1000+16*i));W32(b,0x448+4*i,(uint)(0x2000+n-0x400));W16(b,0x460+2*i,(ushort)i);n=WriteName(b,n,ExportNames[i]);}
  return b;
 }
 static void RefuseExports(byte[] b){try{DirectExports(b);}catch(InvalidOperationException){return;}throw new InvalidOperationException("export negative accepted");}
 static void PureExportControls(){
  var b=SyntheticExports();uint[] r=DirectExports(b);Need(r.Length==6);for(int i=0;i<6;i++)Need(r[i]==0x1000+16*i);
  var x=(byte[])b.Clone();W32(x,0x430,0x2080);RefuseExports(x);
  x=(byte[])b.Clone();W32(x,128+24+240+40+12,0x1000);RefuseExports(x);
  x=(byte[])b.Clone();W32(x,0x448+4,U32(x,0x448));RefuseExports(x);
  x=(byte[])b.Clone();W16(x,0x460,6);RefuseExports(x);
  x=(byte[])b.Clone();W32(x,128+24+240+36,0xE0000020);RefuseExports(x);
  x=new byte[1024];Array.Copy(b,x,1024);RefuseExports(x);
  x=(byte[])b.Clone();x[0x480]=(byte)'Z';RefuseExports(x);
 }
 public static Row[] ObserveDormant(FileStream[] held,string[] digests,FileStream[] nativeHeld,string[] nativeDigests,string systemRoot){
  Need(HeaderCatalogLookupApproved&&StockLookupDiagnosticApproved&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&BitConverter.IsLittleEndian&&Marshal.SizeOf<CatalogInfo>()==524);
  LastPhase="controls";Deadline=checked(Stopwatch.GetTimestamp()+90L*Stopwatch.Frequency);PureExportControls();
  Need(held!=null&&digests!=null&&held.Length==4&&digests.Length==4&&nativeHeld!=null&&nativeDigests!=null&&nativeHeld.Length==2&&nativeDigests.Length==2);
  Need(systemRoot!=null&&Eq(Path.GetFullPath(systemRoot),systemRoot)&&systemRoot.Length<=128);
  LastPhase="held-identity";var ids=new byte[6][];var finals=new string[6];var all=new FileStream[6];var hashes=new string[6];var sizes=new long[6];
  for(int i=0;i<6;i++){
   Live();FileStream f=i<4?held[i]:nativeHeld[i-4];string sha=i<4?digests[i]:nativeDigests[i-4];
   Need(f!=null&&sha!=null&&Regex.IsMatch(sha,@"\A[0-9a-f]{64}\z"));if(i<4)RolePath(f.Name,i);
   else Need(Eq(f.Name,Path.Combine(systemRoot,"System32",i==4?"kernel32.dll":"wintrust.dll")));
   all[i]=f;hashes[i]=sha;sizes[i]=f.Length;ids[i]=FileIdentity(f.SafeFileHandle);finals[i]=Final(f.SafeFileHandle);
   Stable(f,f.Name,finals[i],ids[i],sizes[i],sha);
   for(int j=0;j<i;j++)Need(!ReferenceEquals(all[i],all[j])&&!ids[i].AsSpan().SequenceEqual(ids[j])&&!String.Equals(finals[i],finals[j],StringComparison.OrdinalIgnoreCase));
  }
  var k=new ModuleRef();var w=new ModuleRef();
  try{
   LastPhase="preloaded-kernel32";BindModule(k,nativeHeld[0],nativeDigests[0],systemRoot,"kernel32.dll");
   LastPhase="preloaded-wintrust";BindModule(w,nativeHeld[1],nativeDigests[1],systemRoot,"wintrust.dll");
   Need(k.H!=w.H);
   LastPhase="named-direct-exports";uint[] rva=DirectExports(ReadProvider(nativeHeld[1],sizes[5],nativeDigests[1]));
   LastPhase="direct-export-binding";NativeApi api=BindApi(w,rva);Live();
   IntPtr admin=IntPtr.Zero;bool adminOwned=false;Row[] rows=null;
   try{
    LastPhase="catalog-admin";bool ok=api.Acquire(out admin,IntPtr.Zero,"SHA256",IntPtr.Zero,0);
    if(ok&&admin!=IntPtr.Zero)adminOwned=true;
    Need(adminOwned);Live();rows=new Row[4];
    for(int i=0;i<4;i++){Live();LastPhase="catalog-role-"+i;rows[i]=One(api,admin,held[i],digests[i],i,systemRoot);}
    LastPhase="catalog-admin-retirement";
   }finally{if(adminOwned){Need(api.AdminClose(admin,0));admin=IntPtr.Zero;adminOwned=false;}else Need(admin==IntPtr.Zero);}
   LastPhase="post-custody";for(int i=0;i<6;i++){Live();Stable(all[i],all[i].Name,finals[i],ids[i],sizes[i],hashes[i]);}
   RecheckModule(k,nativeHeld[0],nativeDigests[0],systemRoot,"kernel32.dll");
   RecheckModule(w,nativeHeld[1],nativeDigests[1],systemRoot,"wintrust.dll");
   Need(rows!=null&&rows.Length==4);LastPhase="module-retirement";return rows;
  }finally{try{w.Close();}finally{k.Close();}}
 }
}
