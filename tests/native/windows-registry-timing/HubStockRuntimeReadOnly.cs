// Dormant fixed console entrypoint: bounded read-only module/path observation plus one private receipt.
// No process creation, registry, product, dynamic loader, shell, network or arbitrary command.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Loader;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

internal static class HubStockRuntimeReadOnly {
 static readonly bool ReadOnlyRuntimeObservationApproved=false;
 const uint RA=0x80,SR=1,OPEN=3,REPARSE=0x00200000,BACKUP=0x02000000,VOLUME_GUID=1,DIR=0x10,RP=0x400;
 const int ModuleCap=512;
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool K32EnumProcessModulesEx(IntPtr process,[Out] IntPtr[] modules,uint bytes,out uint needed,uint filter);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetModuleFileNameW(IntPtr module,StringBuilder name,uint chars);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetSystemWindowsDirectoryW(StringBuilder name,uint chars);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFileW(string p,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder p,uint cap,uint flags);
 [DllImport("kernel32.dll",ExactSpelling=true,CharSet=CharSet.Unicode,SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetVolumeNameForVolumeMountPointW(string p,StringBuilder volume,uint cap);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int kind,[Out]byte[] info,uint size);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Legacy info);
 [StructLayout(LayoutKind.Sequential)]
 struct Legacy {public uint Attributes;public System.Runtime.InteropServices.ComTypes.FILETIME Create,Access,Write;public uint Volume,SizeHigh,SizeLow,Links,IdHigh,IdLow;}
 static void Need(bool b){if(!b)throw new InvalidOperationException("Runtime read-only observation refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Local(string p){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p)&&!p.EndsWith("\\"));
  foreach(string c in p.Substring(3).Split('\\')){
   Need(c.Length>0&&c!="."&&c!=".."&&!c.StartsWith(" ")&&!c.EndsWith(" ")&&!c.EndsWith("."));
   foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
   Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
  }return p;
 }
 static string GuidFor(string path){
  var b=new StringBuilder(128);Need(GetVolumeNameForVolumeMountPointW(Path.GetPathRoot(Local(path)),b,(uint)b.Capacity));string g=b.ToString();
  Need(g.Length==49&&g.StartsWith(@"\\?\Volume{",StringComparison.OrdinalIgnoreCase)&&g.EndsWith("}\\"));Guid x;Need(Guid.TryParseExact(g.Substring(11,36),"D",out x));return g;
 }
 static string Final(SafeFileHandle h,string guid){
  var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,VOLUME_GUID);Need(n>0&&n<b.Capacity);
  string p=b.ToString();Need(p.Length>=guid.Length&&Fold(p.Substring(0,guid.Length),guid));return guid+p.Substring(guid.Length);
 }
 static byte[] Identity(SafeFileHandle h,bool directory){
  var tags=new byte[8];var id=new byte[24];Legacy l=default;
  Need(h!=null&&!h.IsInvalid&&!h.IsClosed&&GetFileInformationByHandleEx(h,9,tags,8)&&GetFileInformationByHandleEx(h,18,id,24)&&GetFileInformationByHandle(h,out l));
  uint t=BitConverter.ToUInt32(tags,0);ulong ino=((ulong)l.IdHigh<<32)|l.IdLow;
  Need((t&RP)==0&&(l.Attributes&RP)==0&&((t&DIR)!=0)==directory&&((l.Attributes&DIR)!=0)==directory&&ino>0&&BitConverter.ToUInt32(id,0)==l.Volume&&BitConverter.ToUInt64(id,8)==ino&&BitConverter.ToUInt64(id,16)==0);
  if(!directory)Need(l.Links==1);return id;
 }
 static void SameNamed(string expected,string actual,bool directory){
  Local(expected);Local(actual);Need(Fold(expected,actual));string guid=GuidFor(expected);Need(Fold(guid,GuidFor(actual)));
  string final=guid+expected.Substring(3);uint flags=REPARSE|(directory?BACKUP:0);
  using(var a=CreateFileW(expected,RA,SR,IntPtr.Zero,OPEN,flags,IntPtr.Zero))
  using(var b=CreateFileW(actual,RA,SR,IntPtr.Zero,OPEN,flags,IntPtr.Zero)){
   byte[] id=Identity(a,directory);Need(id.AsSpan().SequenceEqual(Identity(b,directory))&&Eq(Final(a,guid),final)&&Eq(Final(b,guid),final));
   Need(id.AsSpan().SequenceEqual(Identity(a,directory))&&id.AsSpan().SequenceEqual(Identity(b,directory))&&Eq(Final(a,guid),final)&&Eq(Final(b,guid),final)&&Fold(GuidFor(expected),guid)&&Fold(GuidFor(actual),guid));
  }
 }
 sealed class FileRow {internal readonly string Relative,Full;internal readonly long Bytes;internal FileRow(string r,string f,long n){Relative=r;Full=f;Bytes=n;}}
 sealed class Roster {
  internal readonly string Root,Framework,Sha;
  internal readonly FileRow[] Files;
  readonly Dictionary<string,int> byName=new Dictionary<string,int>(StringComparer.OrdinalIgnoreCase);
  internal Roster(string runtimeRoot){
   Root=Local(runtimeRoot);Need(Root.EndsWith(@"\runtime",StringComparison.Ordinal));Framework=Root+@"\shared\Microsoft.NETCore.App\10.0.16";
   var rows=new List<FileRow>();var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
   AddFixedDir(Root,"",new[]{"host","shared"},new[]{"dotnet.exe","LICENSE.txt","ThirdPartyNotices.txt"},rows,seen);
   AddFixedDir(Root+@"\host",@"host\",new[]{"fxr"},Array.Empty<string>(),rows,seen);
   AddFixedDir(Root+@"\host\fxr",@"host\fxr\",new[]{"10.0.16"},Array.Empty<string>(),rows,seen);
   AddFixedDir(Root+@"\host\fxr\10.0.16",@"host\fxr\10.0.16\",Array.Empty<string>(),new[]{"hostfxr.dll"},rows,seen);
   AddFixedDir(Root+@"\shared",@"shared\",new[]{"Microsoft.NETCore.App"},Array.Empty<string>(),rows,seen);
   AddFixedDir(Root+@"\shared\Microsoft.NETCore.App",@"shared\Microsoft.NETCore.App\",new[]{"10.0.16"},Array.Empty<string>(),rows,seen);
   CheckDir(Framework);foreach(string p in Directory.EnumerateFileSystemEntries(Framework)){
    string leaf=Path.GetFileName(p);Need(Eq(p,Framework+"\\"+leaf)&&(leaf==".version"||Regex.IsMatch(leaf,@"\A[A-Za-z0-9._-]{1,170}\.(dll|exe|json|txt|xml)\z")));
    Add(rows,seen,@"shared\Microsoft.NETCore.App\10.0.16\"+leaf,p);
   }
   Need(rows.Count>=188&&rows.Count<=512);rows.Sort((a,b)=>StringComparer.Ordinal.Compare(a.Relative,b.Relative));Files=rows.ToArray();
   var sb=new StringBuilder("HUB-DOTNET-RUNTIME-ROLE-ROSTER-V1\0");
   for(int i=0;i<Files.Length;i++){var r=Files[i];byName.Add(r.Full,i);sb.Append(r.Relative).Append('\0').Append(r.Bytes.ToString(CultureInfo.InvariantCulture)).Append('\0');}
   Sha=Convert.ToHexString(SHA256.HashData(Encoding.ASCII.GetBytes(sb.ToString()))).ToLowerInvariant();
  }
  static void CheckDir(string p){Local(p);var a=File.GetAttributes(p);Need((a&FileAttributes.Directory)!=0&&(a&FileAttributes.ReparsePoint)==0);}
  static void Add(List<FileRow> rows,HashSet<string> seen,string rel,string full){
   Local(full);var attrs=File.GetAttributes(full);Need((attrs&(FileAttributes.Directory|FileAttributes.ReparsePoint))==0&&rows.Count<512&&seen.Add(rel));
   long n=new FileInfo(full).Length;Need(n>0&&n<=67108864);rows.Add(new FileRow(@"runtime\"+rel,full,n));
  }
  static void AddFixedDir(string dir,string prefix,string[] subdirs,string[] files,List<FileRow> rows,HashSet<string> seen){
   CheckDir(dir);var expected=new HashSet<string>(StringComparer.Ordinal);foreach(string n in subdirs)Need(expected.Add(n));foreach(string n in files)Need(expected.Add(n));
   foreach(string p in Directory.EnumerateFileSystemEntries(dir)){
    string leaf=Path.GetFileName(p);Need(Eq(p,dir+"\\"+leaf)&&expected.Remove(leaf));
    if(Array.IndexOf(subdirs,leaf)>=0)CheckDir(p);else {Need(Array.IndexOf(files,leaf)>=0);Add(rows,seen,prefix+leaf,p);}
   }Need(expected.Count==0);
  }
  internal int Find(string path){
   Local(path);int i;Need(byName.TryGetValue(path,out i));SameNamed(Files[i].Full,path,false);return i;
  }
  internal bool Contains(string path){return byName.ContainsKey(path);}
 }
 sealed class Snapshot {
  internal readonly IntPtr[] NativeHandles;
  internal readonly int[] Native,Managed;
  internal readonly Assembly[] ManagedAssemblies;
  internal readonly string[] SystemPaths;
  internal readonly Dictionary<IntPtr,string> NativeMap;
  internal readonly Dictionary<Assembly,int> ManagedMap;
  internal readonly int SpecialMask;
  internal Snapshot(IntPtr[] h,int[] n,int[] m,Assembly[] a,string[] os,Dictionary<IntPtr,string> nativeMap,Dictionary<Assembly,int> managedMap,int mask){NativeHandles=h;Native=n;Managed=m;ManagedAssemblies=a;SystemPaths=os;NativeMap=nativeMap;ManagedMap=managedMap;SpecialMask=mask;}
 }
 static int[] Sorted(HashSet<int> s){var r=new int[s.Count];s.CopyTo(r);Array.Sort(r);return r;}
 static bool SameAssemblies(Assembly[] a,Assembly[] b){
  if(a.Length!=b.Length)return false;foreach(Assembly x in a){bool found=false;foreach(Assembly y in b)if(ReferenceEquals(x,y)){Need(!found);found=true;}if(!found)return false;}return true;
 }
 static int UniqueAssembly(List<Assembly> list,Assembly a){foreach(Assembly x in list)Need(!ReferenceEquals(x,a));Need(list.Count<ModuleCap-1);list.Add(a);return list.Count;}
 static Snapshot Observe(Roster roster,string ownEntry,string windows,Assembly entry){
  var native=new HashSet<int>();var managed=new HashSet<int>();var os=new HashSet<string>(StringComparer.Ordinal);int mask=0,entryCount=0;
  var nativeMap=new Dictionary<IntPtr,string>();var managedMap=new Dictionary<Assembly,int>(ReferenceEqualityComparer.Instance);
  var handles=new IntPtr[ModuleCap];uint bytes;IntPtr current=GetCurrentProcess();Need(current!=IntPtr.Zero&&IntPtr.Size==8);
  Need(K32EnumProcessModulesEx(current,handles,(uint)(handles.Length*8),out bytes,3)&&bytes>0&&bytes<(uint)(handles.Length*8)&&bytes%8==0);
  Array.Resize(ref handles,(int)(bytes/8));var unique=new HashSet<IntPtr>();
  foreach(IntPtr h in handles){
   Need(h!=IntPtr.Zero&&unique.Add(h));var name=new StringBuilder(512);uint n=GetModuleFileNameW(h,name,(uint)name.Capacity);Need(n>0&&n<name.Capacity&&name.Length==n);string path=Local(name.ToString());
   if(roster.Contains(path)){
    int i=roster.Find(path);Need(native.Add(i)&&native.Count<=16);nativeMap.Add(h,"r"+i.ToString(CultureInfo.InvariantCulture));
    switch(roster.Files[i].Relative){
     case @"runtime\dotnet.exe":mask|=1;break;
     case @"runtime\host\fxr\10.0.16\hostfxr.dll":mask|=2;break;
     case @"runtime\shared\Microsoft.NETCore.App\10.0.16\coreclr.dll":mask|=4;break;
     case @"runtime\shared\Microsoft.NETCore.App\10.0.16\hostpolicy.dll":mask|=8;break;
     case @"runtime\shared\Microsoft.NETCore.App\10.0.16\clrjit.dll":mask|=16;break;
    }
   }else{
    // Explicit nonqualifying OS boundary; no file access, signer assumption or raw path output.
    Need(path.StartsWith(windows+"\\",StringComparison.OrdinalIgnoreCase)&&os.Add(path)&&os.Count<ModuleCap);nativeMap.Add(h,"o"+path);
   }
  }
  Need((mask&21)==21&&os.Count>0);
  int alcCount=0;foreach(AssemblyLoadContext alc in AssemblyLoadContext.All){Need(++alcCount==1&&ReferenceEquals(alc,AssemblyLoadContext.Default));}Need(alcCount==1);
  var list=new List<Assembly>();foreach(Assembly a in AssemblyLoadContext.Default.Assemblies)UniqueAssembly(list,a);
  Assembly[] domain=AppDomain.CurrentDomain.GetAssemblies();Need(domain.Length<ModuleCap&&SameAssemblies(list.ToArray(),domain));
  foreach(Assembly a in list){
   Need(!a.IsDynamic&&ReferenceEquals(AssemblyLoadContext.GetLoadContext(a),AssemblyLoadContext.Default)&&!String.IsNullOrEmpty(a.Location));
   string path=Local(a.Location);string simple=a.GetName().Name;
   if(ReferenceEquals(a,entry)){Need(Eq(simple,"HubStockRuntimeReadOnly"));SameNamed(ownEntry,path,false);entryCount++;managedMap.Add(a,-1);}
   else {Need(!String.IsNullOrEmpty(simple)&&path.StartsWith(roster.Framework+"\\",StringComparison.OrdinalIgnoreCase));int i=roster.Find(path);Need(Eq(Path.GetFileNameWithoutExtension(roster.Files[i].Full),simple)&&managed.Add(i)&&managed.Count<=172);managedMap.Add(a,i);}
  }
  Need(entryCount==1&&managed.Count>0&&nativeMap.Count==handles.Length&&managedMap.Count==list.Count&&native.Count+os.Count==handles.Length&&handles.Length<ModuleCap);foreach(int i in managed)Need(!native.Contains(i));
  Array.Sort(handles,(a,b)=>a.ToInt64().CompareTo(b.ToInt64()));string[] system=new string[os.Count];os.CopyTo(system);Array.Sort(system,StringComparer.Ordinal);
  return new Snapshot(handles,Sorted(native),Sorted(managed),list.ToArray(),system,nativeMap,managedMap,mask);
 }
 static bool Equal(Snapshot a,Snapshot b){
  if(!(a.NativeHandles.AsSpan().SequenceEqual(b.NativeHandles)&&a.Native.AsSpan().SequenceEqual(b.Native)&&a.Managed.AsSpan().SequenceEqual(b.Managed)&&
   a.SystemPaths.AsSpan().SequenceEqual(b.SystemPaths)&&a.SpecialMask==b.SpecialMask&&SameAssemblies(a.ManagedAssemblies,b.ManagedAssemblies)&&
   a.NativeMap.Count==b.NativeMap.Count&&a.ManagedMap.Count==b.ManagedMap.Count))return false;
  foreach(var row in a.NativeMap){string role;if(!b.NativeMap.TryGetValue(row.Key,out role)||!Eq(role,row.Value))return false;}
  foreach(var row in a.ManagedMap){int role;if(!b.ManagedMap.TryGetValue(row.Key,out role)||role!=row.Value)return false;}
  return true;
 }
 static string SystemRoot(){
  var b=new StringBuilder(512);uint n=GetSystemWindowsDirectoryW(b,(uint)b.Capacity);Need(n>0&&n<b.Capacity&&b.Length==n);return Local(b.ToString());
 }
 static void EnvironmentCheck(string root,string windows){
  Need(Eq(Environment.GetEnvironmentVariable("SystemRoot"),windows)&&Eq(Environment.GetEnvironmentVariable("WINDIR"),windows)&&Eq(Environment.GetEnvironmentVariable("TEMP"),root+@"\scratch")&&Eq(Environment.GetEnvironmentVariable("TMP"),root+@"\scratch")&&Eq(Environment.GetEnvironmentVariable("DOTNET_EnableDiagnostics"),"0"));
  foreach(string k in new[]{"DOTNET_STARTUP_HOOKS","DOTNET_ADDITIONAL_DEPS","DOTNET_SHARED_STORE","CORECLR_ENABLE_PROFILING","CORECLR_PROFILER","CORECLR_PROFILER_PATH","PATH"})Need(Environment.GetEnvironmentVariable(k)==null);
 }
 // No process/handle ownership transfer: all HMODULE values are observed, never closed.
 internal static int Main(string[] args){
  try{
   Need(ReadOnlyRuntimeObservationApproved&&args!=null&&args.Length==2&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&IntPtr.Size==8&&Eq(Environment.Version.ToString(),"10.0.16"));
   string root=Local(args[0]),nonce=args[1];Need(Regex.IsMatch(root,@"\\HubStockDotnetRuntimeLaunch-[1-9][0-9]*-1\z")&&nonce!=null&&Regex.IsMatch(nonce,@"\A[a-f0-9]{64}\z"));
   string windows=SystemRoot();EnvironmentCheck(root,windows);
   string muxer=Local(Environment.ProcessPath);string runtimeRoot=Local(Path.GetDirectoryName(muxer));Need(runtimeRoot.EndsWith(@"\runtime",StringComparison.Ordinal));SameNamed(runtimeRoot+@"\dotnet.exe",muxer,false);
   var roster=new Roster(runtimeRoot);string framework=RuntimeEnvironment.GetRuntimeDirectory();Need(framework.EndsWith("\\"));SameNamed(roster.Framework,framework.Substring(0,framework.Length-1),true);
   Assembly entry=Assembly.GetEntryAssembly();Need(entry!=null&&ReferenceEquals(entry,typeof(HubStockRuntimeReadOnly).Assembly));string ownEntry=root+@"\HubStockRuntimeReadOnly.dll";SameNamed(ownEntry,entry.Location,false);
   // Warm pure codec dependencies before snapshots; no output from controls.
   HubDotnetRuntimeObservationReceipt.PureControls();
   Snapshot a=Observe(roster,ownEntry,windows,entry);
   var row=new HubDotnetRuntimeObservationReceipt.Row(nonce,roster.Files.Length,roster.Sha,a.Native,a.Managed,a.SpecialMask,a.SystemPaths.Length);
   byte[] raw=HubDotnetRuntimeObservationReceipt.Encode(row);HubDotnetRuntimeObservationReceipt.Parse(raw,nonce,roster.Files.Length,roster.Sha);
   Snapshot b=Observe(roster,ownEntry,windows,entry);Need(Equal(a,b));
   var secondRoster=new Roster(runtimeRoot);Need(secondRoster.Files.Length==roster.Files.Length&&Eq(secondRoster.Sha,roster.Sha));
   // One private create-new receipt only; parent holds exact directory and validates ACL/nonce after natural retirement.
   string leaf=root+@"\observation.receipt";
   using(var f=new FileStream(leaf,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(raw,0,raw.Length);f.Flush(true);Need(f.Length==raw.Length);}
   return 0; // completed read-only observation remains explicitly nonqualifying for OS boundary / stock.
  }catch{return 1;}
 }
}
