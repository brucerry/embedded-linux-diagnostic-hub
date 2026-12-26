// Dormant narrow named System32 ntdll.dll observation, no NtCreateFile invocation/delegate.
// Cache-only selected file-signature observation and one nonforwarded named export address correspondence only.
using System;
using System.Collections.Generic;
using System.Formats.Asn1;
using System.IO;
using System.Reflection.PortableExecutable;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class HubNtdllNamedStockObservation {
 static readonly bool NtdllNamedObservationApproved=true;
 const int EntryWindowBytes=32;
 const string ObservedNamedSHA="f47edd6fd2263b2d0336b4e0d37e4ff28c1186e4345befbb5dda2998884858cf";
 const int ObservedNamedBytes=2541760;
 const int FileAttributeTagInfo=9,FileIdInfo=18;
 const uint VolumeNameGuid=1,ReadAttributes=0x80,ShareRead=1,OpenExisting=3,BackupSemantics=0x02000000,OpenReparsePoint=0x00200000,ReadGeneric=0x80000000;
 const long ImageCap=67108864;
 const int DirectoryCap=16;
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
 [DllImport("kernel32.dll",ExactSpelling=true)] static extern IntPtr GetCurrentProcess();
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetModuleHandleExW(uint flags,string name,out IntPtr module);
 [DllImport("kernel32.dll",EntryPoint="GetModuleHandleExW",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetModuleHandleExAddress(uint flags,IntPtr address,out IntPtr module);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr module,[MarshalAs(UnmanagedType.LPStr)]string name);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)] static extern uint GetModuleFileNameW(IntPtr module,StringBuilder path,uint cap);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true,CharSet=CharSet.Unicode)] static extern uint K32GetMappedFileNameW(IntPtr process,IntPtr address,StringBuilder path,uint cap);
 [StructLayout(LayoutKind.Sequential)] struct ModuleInfo {public IntPtr Base;public uint Size;public IntPtr Entry;}
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool K32GetModuleInformation(IntPtr process,IntPtr module,out ModuleInfo info,uint bytes);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool FreeLibrary(IntPtr module);
 const string RootPin="847df6a78497943f27fc72eb93f9a637320a02b561d0a91b09e87a7807ed7c61",IssuerPin="3dadfaf812dd1bbaef45834ccbd188f3cd97139e2ed1aca69c2dd63082142f8f";
 const string WindowsIssuerPin="fe229efc927f6d77b738896752a21803a59736baa17bf5be9a50c72e219cbcd2",WindowsRootPin="df545bf919a2439c36983b54cdfc903dfa4f37d3996d8d84b4c31eec6f3c163e";
 static readonly Guid Action=new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
 const uint UiNone=2,RevokeWholeChain=1,ChoiceFile=1,StateVerify=1,StateClose=2;
 const uint ChainExcludeRoot=0x80,CacheOnlyUrlRetrieval=0x1000,DisableMD2MD4=0x2000;
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct FileInfoNative {public uint Size;[MarshalAs(UnmanagedType.LPWStr)]public string Path;public IntPtr File,KnownSubject;}
 [StructLayout(LayoutKind.Sequential)]
 struct TrustData {
  public uint Size;public IntPtr PolicyCallback,SipData;public uint UiChoice,Revocation,UnionChoice;
  public IntPtr FileInfo;public uint StateAction;public IntPtr StateData,UrlReference;
  public uint ProviderFlags,UiContext;public IntPtr SignatureSettings;
 }
 [StructLayout(LayoutKind.Sequential)]
 struct CertContext {public uint Encoding;public IntPtr Encoded;public uint EncodedBytes;public IntPtr CertInfo,Store;}
 [DllImport("wintrust.dll",ExactSpelling=true)] static extern int WinVerifyTrust(IntPtr window,ref Guid action,ref TrustData data);
 [DllImport("wintrust.dll",ExactSpelling=true)] static extern IntPtr WTHelperProvDataFromStateData(IntPtr state);
 [DllImport("wintrust.dll",ExactSpelling=true)] static extern IntPtr WTHelperGetProvSignerFromChain(IntPtr provider,uint signer,[MarshalAs(UnmanagedType.Bool)]bool counterSigner,uint counterIndex);
 [DllImport("wintrust.dll",ExactSpelling=true)] static extern IntPtr WTHelperGetProvCertFromChain(IntPtr signer,uint cert);
 public sealed class Observation {
  public readonly string Category,SignerSHA256,PublisherFacts;
  public readonly bool SelectedSignatureWindowsTrusted,MicrosoftPublisher,IndependentSignerPin,RuntimeQualified;
  internal Observation(string cat,string sha,bool trusted,bool ms,string facts=""){Category=cat;SignerSHA256=sha;SelectedSignatureWindowsTrusted=trusted;MicrosoftPublisher=ms;IndependentSignerPin=false;RuntimeQualified=false;PublisherFacts=facts;}
 }
 sealed class DirPin {
  internal readonly string Path,Final,Volume;
  internal readonly byte[] Identity;
  internal readonly SafeFileHandle Handle;
  internal DirPin(string path,string final,string volume,byte[] id,SafeFileHandle handle){Path=path;Final=final;Volume=volume;Identity=id;Handle=handle;}
 }
 sealed class Owner {
  internal readonly Dictionary<string,DirPin> Pins=new Dictionary<string,DirPin>(StringComparer.OrdinalIgnoreCase);
  internal readonly List<SafeFileHandle> Aux=new List<SafeFileHandle>();
  internal readonly List<FileStream> Fresh=new List<FileStream>();
  internal SafeFileHandle Handle;
  internal FileStream Stream;
  internal IntPtr Module,AddressModule,Export,SignatureBuffer;
  internal bool ModuleOwned,AddressOwned,SignatureAdded,SignatureInitialized,VerifyReturned,CloseAttempted,SignatureClosed,Parked;
  internal TrustData SignatureData;
 }
 static Owner retained;
 static int attempted;
 public static string EntryPhase {get;private set;}="prior-custody";
 public static bool Parked {get{return retained!=null&&retained.Parked;}}
 static Owner Current(){Need(retained!=null&&!retained.Parked);return retained;}
 public sealed class Row {
  public readonly string NamedSHA256,SignatureCategory,SignerSHA256,PublisherFacts;
  public readonly long Bytes;
  public readonly string EntryConfigFacts;
  public readonly bool EntryWindow32ExactTwice;
  public readonly bool Amd64Native,EmbeddedCertificate,NamedPhysicalEquivalent,ModulePathCorrespondence,ExportAddressCorrespondence,SelectedSignatureWindowsTrusted,CatalogProved,LoadedBytesProved,RoleAdmitted;
  internal Row(string sha,long bytes,bool embedded,Observation sig,string configFacts){
   EntryWindow32ExactTwice=true;EntryConfigFacts=configFacts;
   NamedSHA256=sha;Bytes=bytes;Amd64Native=true;EmbeddedCertificate=embedded;NamedPhysicalEquivalent=true;ModulePathCorrespondence=true;ExportAddressCorrespondence=true;
   SignatureCategory=sig.Category;SignerSHA256=sig.SignerSHA256;PublisherFacts=sig.PublisherFacts;SelectedSignatureWindowsTrusted=sig.SelectedSignatureWindowsTrusted;
   CatalogProved=false;LoadedBytesProved=false;RoleAdmitted=false;
  }
 }
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Named ntdll observation refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static string Hex(byte[] bytes){return Convert.ToHexString(bytes).ToLowerInvariant();}
 static bool Valid(IntPtr p){return p!=IntPtr.Zero&&p!=new IntPtr(-1);}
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
  Need(f!=null&&f.CanRead&&f.CanSeek&&!f.CanWrite&&f.Length==bytes&&bytes>0&&bytes<=ImageCap);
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
  Owner o=Current();Need(o.Fresh.Count==0);
  var fresh=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);o.Fresh.Add(fresh);
  Need(Final(fresh.SafeFileHandle)==final&&Identity(fresh.SafeFileHandle,false).AsSpan().SequenceEqual(id)&&Eq(HashHeld(fresh,bytes),sha));
  SafeFileHandle reopen=fresh.SafeFileHandle;fresh.Dispose();Need(reopen.IsClosed);Need(o.Fresh.Remove(fresh));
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
  Owner o=Current();Need(o.Aux.Count<DirectoryCap+2);
  var h=CreateFileW(path,ReadAttributes,ShareRead,IntPtr.Zero,OpenExisting,BackupSemantics|OpenReparsePoint,IntPtr.Zero);
  if(h!=null)o.Aux.Add(h); // Provisional ownership before checking validity; never close after contradictory acquisition.
  Need(h!=null&&!h.IsInvalid&&!h.IsClosed);return h;
 }
 static void CloseAux(SafeFileHandle h){
  Owner o=Current();Need(h!=null&&o.Aux.Contains(h)&&!h.IsClosed&&!h.IsInvalid);
  h.Dispose();Need(h.IsClosed);Need(o.Aux.Remove(h));
 }
 static void SameFresh(SafeFileHandle held,string path,string final,string volume,byte[] id,bool directory){
  Need(Fold(Volume(RootOf(path)),volume)&&Eq(Final(held),final)&&Identity(held,directory).AsSpan().SequenceEqual(id)&&FinalMatches(final,path,volume));
  var named=OpenAttributes(path);Need(Eq(Final(named),final)&&Identity(named,directory).AsSpan().SequenceEqual(id));CloseAux(named);
  // Canonical volume-GUID reopen is a second independently opened physical name; never only a case comparison.
  var canonical=OpenAttributes(final);Need(Eq(Final(canonical),final)&&Identity(canonical,directory).AsSpan().SequenceEqual(id));CloseAux(canonical);
  Need(Fold(Volume(RootOf(path)),volume)&&Eq(Final(held),final)&&Identity(held,directory).AsSpan().SequenceEqual(id));
 }
 static void HoldDir(string path,Dictionary<string,DirPin> pins){
  if(pins.TryGetValue(path,out DirPin existing)){Need(Eq(existing.Path,path));return;}
  Need(pins.Count<DirectoryCap);
  string root=RootOf(path);
  if(!Eq(path,root))PlainNamed(path,true);
  // The root pin is opened directly through its independently resolved canonical volume GUID path.
  string volume=Volume(root);SafeFileHandle h=OpenAttributes(Eq(path,root)?volume:path);
  string final=Final(h);byte[] id=Identity(h,true);Need(FinalMatches(final,path,volume));
  var p=new DirPin(path,final,volume,id,h);
  SameFresh(h,path,final,volume,id,true);
  pins.Add(path,p);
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
 static string Status(int code){
  uint u=unchecked((uint)code);
  switch(u){
   case 0x800B0100:return "unsigned";
   case 0x80092013:case 0x80092012:case 0x800B010E:return "revocation-unverified";
   case 0x800B0109:return "root-untrusted";
   case 0x80096010:return "digest-invalid";
   default:return "other-refused";
  }
 }
 // Exact .NET publisher CN accepted only for these two observed official-archive leaf hashes and exact corroborated CA chain.
 static bool Publisher(X509Certificate2 cert,out string facts){
  Need(cert.RawData.Length>0&&cert.RawData.Length<=65536);
  var reader=new AsnReader(cert.SubjectName.RawData,AsnEncodingRules.DER);
  var seq=reader.ReadSequence();Need(!reader.HasData);
  int cn=0,org=0,attrs=0,cnMs=0,cnWin=0,cnDotnet=0,cnDAC=0,orgMs=0;
  while(seq.HasData){var set=seq.ReadSetOf();while(set.HasData){
   Need(++attrs<=32);var a=set.ReadSequence();string oid=a.ReadObjectIdentifier();
   if(oid=="2.5.4.3"||oid=="2.5.4.10"){
    Asn1Tag tag=a.PeekTag();Need(tag.TagClass==TagClass.Universal&&!tag.IsConstructed&&
     (tag.TagValue==(int)UniversalTagNumber.UTF8String||tag.TagValue==(int)UniversalTagNumber.PrintableString||tag.TagValue==(int)UniversalTagNumber.BMPString));
    string text=a.ReadCharacterString((UniversalTagNumber)tag.TagValue);Need(text.Length<=128);
    if(oid=="2.5.4.3"){cn++;if(Eq(text,"Microsoft Corporation"))cnMs++;if(Eq(text,"Microsoft Windows"))cnWin++;if(Eq(text,".NET"))cnDotnet++;if(Eq(text,".NET DAC"))cnDAC++;}
    else{org++;if(Eq(text,"Microsoft Corporation"))orgMs++;}
   }else a.ReadEncodedValue();
   Need(!a.HasData);
  }}
  bool codeSigning=false,windowsComponent=false;int ekuCount=0;
  foreach(X509Extension ext in cert.Extensions){
   if(ext.Oid!=null&&ext.Oid.Value=="2.5.29.37"){
    Need(++ekuCount==1);var eku=new X509EnhancedKeyUsageExtension(ext,ext.Critical);
    foreach(Oid oid in eku.EnhancedKeyUsages){if(oid.Value=="1.3.6.1.5.5.7.3.3")codeSigning=true;if(oid.Value=="1.3.6.1.4.1.311.10.3.6")windowsComponent=true;}
   }
  }
  var culture=System.Globalization.CultureInfo.InvariantCulture;
  facts="cn"+cn.ToString(culture)+"-cm"+cnMs.ToString(culture)+"-cw"+cnWin.ToString(culture)+"-nd"+cnDotnet.ToString(culture)+"-org"+org.ToString(culture)+"-om"+orgMs.ToString(culture)+"-eku"+ekuCount.ToString(culture)+"-cs"+(codeSigning?"1":"0")+"-wc"+(windowsComponent?"1":"0");
  bool cnExact=cnMs==1||cnWin==1;
  return cn==1&&cnExact&&org==1&&orgMs==1&&ekuCount==1&&codeSigning;
 }
 static void CAName(X500DistinguishedName name,string expected){
  var r=new AsnReader(name.RawData,AsnEncodingRules.DER);var seq=r.ReadSequence();Need(!r.HasData);
  int cn=0,org=0,n=0;
  while(seq.HasData){var set=seq.ReadSetOf();while(set.HasData){
   Need(++n<=32);var x=set.ReadSequence();string oid=x.ReadObjectIdentifier();
   if(oid=="2.5.4.3"||oid=="2.5.4.10"){
    var tag=x.PeekTag();Need(tag.TagClass==TagClass.Universal&&!tag.IsConstructed&&(tag.TagValue==12||tag.TagValue==19||tag.TagValue==30));
    string v=x.ReadCharacterString((UniversalTagNumber)tag.TagValue);Need(v.Length>0&&v.Length<=128);
    if(oid=="2.5.4.3"){Need(++cn==1&&v==expected);}else{Need(++org==1&&v=="Microsoft Corporation");}
   }else x.ReadEncodedValue();
   Need(!x.HasData);
  }}
  Need(cn==1&&org==1);
 }
 static byte[] CertRaw(IntPtr certProvider){
  Need(certProvider!=IntPtr.Zero&&Marshal.ReadInt32(certProvider)>=16);
  IntPtr pCert=Marshal.ReadIntPtr(certProvider,8);Need(pCert!=IntPtr.Zero);
  var context=Marshal.PtrToStructure<CertContext>(pCert);
  Need((context.Encoding&1)!=0&&context.Encoded!=IntPtr.Zero&&context.EncodedBytes>0&&context.EncodedBytes<=65536);
  var raw=new byte[(int)context.EncodedBytes];Marshal.Copy(context.Encoded,raw,0,raw.Length);return raw;
 }
 static Observation Signer(IntPtr state){
  IntPtr data=WTHelperProvDataFromStateData(state);Need(data!=IntPtr.Zero);
  IntPtr signer=WTHelperGetProvSignerFromChain(data,0,false,0);Need(signer!=IntPtr.Zero);
  if(WTHelperGetProvSignerFromChain(data,1,false,0)!=IntPtr.Zero)return new Observation("selected-signer-ambiguous","",true,false);
  byte[] raw=CertRaw(WTHelperGetProvCertFromChain(signer,0));
  using(var cert=X509CertificateLoader.LoadCertificate(raw)){
   Need(cert.RawData.AsSpan().SequenceEqual(raw));string sha=Hex(SHA256.HashData(raw));
   string facts;bool publisher=Publisher(cert,out facts);
   string issuer=new string('0',64),terminal=sha;int count=1;
   bool terminalSelfIssued=cert.SubjectName.RawData.AsSpan().SequenceEqual(cert.IssuerName.RawData),adjacent=true;byte[] prevIssuer=cert.IssuerName.RawData;
   for(uint n=1;n<8;n++){
    IntPtr cp=WTHelperGetProvCertFromChain(signer,n);if(cp==IntPtr.Zero)break;
    byte[] next=CertRaw(cp);terminal=Hex(SHA256.HashData(next));if(n==1)issuer=terminal;
    using(var c=X509CertificateLoader.LoadCertificate(next)){
     Need(c.RawData.AsSpan().SequenceEqual(next));adjacent=adjacent&&prevIssuer.AsSpan().SequenceEqual(c.SubjectName.RawData);prevIssuer=c.IssuerName.RawData;
     terminalSelfIssued=c.SubjectName.RawData.AsSpan().SequenceEqual(prevIssuer);
     if(n==1&&Eq(terminal,IssuerPin)){CAName(c.SubjectName,"Microsoft Code Signing PCA 2024");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2011");}
     if(n==2&&Eq(terminal,RootPin)){CAName(c.SubjectName,"Microsoft Root Certificate Authority 2011");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2011");}
     if(n==1&&Eq(terminal,WindowsIssuerPin)){CAName(c.SubjectName,"Microsoft Windows Code Signing PCA 2024");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2010");}
     if(n==2&&Eq(terminal,WindowsRootPin)){CAName(c.SubjectName,"Microsoft Root Certificate Authority 2010");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2010");}
    }count++;
   }
   Need(WTHelperGetProvCertFromChain(signer,8)==IntPtr.Zero);
   bool chainPin=count==3&&terminalSelfIssued&&adjacent&&((Eq(issuer,IssuerPin)&&Eq(terminal,RootPin))||(Eq(issuer,WindowsIssuerPin)&&Eq(terminal,WindowsRootPin)));
   facts+="-n"+count.ToString(System.Globalization.CultureInfo.InvariantCulture)+"-self"+(terminalSelfIssued?"1":"0")+"-chain"+(chainPin?"1":"0")+"-leaf"+sha+"-issuer"+issuer+"-term"+terminal;
   // Deliberately no signer admission: even an observed exact Microsoft CN/O/codeSigning EKU and corroborated CA must be role-pinned later.
   return new Observation(publisher&&chainPin?"microsoft-chain-observed":"other-publisher-or-chain",sha,true,publisher&&chainPin,facts);
  }
 }
 static Observation ObserveSignature(string namedPath,SafeFileHandle held,string fileDigest){
  Owner o=Current();
  Need(NtdllNamedObservationApproved&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&
   Marshal.SizeOf<FileInfoNative>()==32&&Marshal.SizeOf<TrustData>()==88&&Marshal.SizeOf<CertContext>()==40);
  PlainNamed(namedPath,false);Need(fileDigest!=null&&Regex.IsMatch(fileDigest,@"\A[a-f0-9]{64}\z")&&held!=null&&!held.IsInvalid&&!held.IsClosed&&ReferenceEquals(held,o.Handle)&&o.SignatureBuffer==IntPtr.Zero&&!o.SignatureAdded&&!o.VerifyReturned&&!o.CloseAttempted);
  var action=Action;Observation result=null;bool parseFailed=false;
  held.DangerousAddRef(ref o.SignatureAdded);Need(o.SignatureAdded);
  var file=new FileInfoNative{Size=32,Path=namedPath,File=held.DangerousGetHandle(),KnownSubject=IntPtr.Zero};
  o.SignatureBuffer=Marshal.AllocHGlobal(32);Need(o.SignatureBuffer!=IntPtr.Zero);
  Marshal.StructureToPtr(file,o.SignatureBuffer,false);o.SignatureInitialized=true;
  o.SignatureData=new TrustData{Size=88,UiChoice=UiNone,Revocation=RevokeWholeChain,UnionChoice=ChoiceFile,FileInfo=o.SignatureBuffer,StateAction=StateVerify,
   ProviderFlags=ChainExcludeRoot|CacheOnlyUrlRetrieval|DisableMD2MD4};
  int status=WinVerifyTrust(new IntPtr(-1),ref action,ref o.SignatureData);o.VerifyReturned=true;
  try{
   if(status==0){Need(o.SignatureData.StateData!=IntPtr.Zero);result=Signer(o.SignatureData.StateData);}
   else result=new Observation(Status(status),"",false,false);
  }catch{parseFailed=true;}
  // Docs require one CLOSE for each known VERIFY return, even nonzero/null state.
  // If VERIFY threw or CLOSE itself fails/throws, no retry, forced CLOSE, buffer free, handle release or module release.
  Need(o.VerifyReturned&&!o.CloseAttempted);o.CloseAttempted=true;o.SignatureData.StateAction=StateClose;
  Need(WinVerifyTrust(new IntPtr(-1),ref action,ref o.SignatureData)==0);o.SignatureClosed=true;
  Need(!parseFailed&&result!=null&&o.SignatureInitialized);
  Marshal.DestroyStructure<FileInfoNative>(o.SignatureBuffer);o.SignatureInitialized=false;
  Marshal.FreeHGlobal(o.SignatureBuffer);o.SignatureBuffer=IntPtr.Zero;
  held.DangerousRelease();o.SignatureAdded=false;
  return result;
 }
 static byte[] ReadImage(FileStream f,long size){
  Need(f!=null&&f.CanRead&&f.CanSeek&&!f.CanWrite&&size>0&&size<=ImageCap&&f.Length==size);f.Position=0;
  var raw=new byte[(int)size];int at=0;
  while(at<raw.Length){int n=f.Read(raw,at,Math.Min(65536,raw.Length-at));Need(n>0);at+=n;}
  Need(f.ReadByte()==-1&&f.Length==size);f.Position=0;return raw;
 }
 static void ValidateSections(PEHeaders h,int rawLength){
  Need(h.PEHeader!=null&&h.SectionHeaders.Length>0&&h.SectionHeaders.Length<=128&&h.PEHeader.SizeOfHeaders>0&&h.PEHeader.SizeOfHeaders<=rawLength&&h.PEHeader.SizeOfHeaders<=h.PEHeader.SizeOfImage);
  for(int i=0;i<h.SectionHeaders.Length;i++){
   var a=h.SectionHeaders[i];Need(a.VirtualAddress>=h.PEHeader.SizeOfHeaders&&a.VirtualSize>0&&a.SizeOfRawData>=0&&a.PointerToRawData>=0&&
    (long)a.VirtualAddress+Math.Max(a.VirtualSize,a.SizeOfRawData)<=h.PEHeader.SizeOfImage&&(long)a.PointerToRawData+a.SizeOfRawData<=rawLength);
   if(a.SizeOfRawData>0)Need(a.PointerToRawData>=h.PEHeader.SizeOfHeaders);
   for(int j=0;j<i;j++){
    var b=h.SectionHeaders[j];
    Need(!((long)a.VirtualAddress<(long)b.VirtualAddress+Math.Max(b.VirtualSize,b.SizeOfRawData)&&(long)a.VirtualAddress+Math.Max(a.VirtualSize,a.SizeOfRawData)>b.VirtualAddress));
    if(a.SizeOfRawData>0&&b.SizeOfRawData>0)Need(!((long)a.PointerToRawData<(long)b.PointerToRawData+b.SizeOfRawData&&(long)a.PointerToRawData+a.SizeOfRawData>b.PointerToRawData));
   }
  }
 }
 static int Map(PEHeaders headers,uint rva,int size,bool code,int rawLength,out int available){
  Need(size>0&&rva>0&&headers.PEHeader!=null&&headers.SectionHeaders.Length>0&&headers.SectionHeaders.Length<=128);
  long begin=rva,end=begin+size;Need(end>begin&&end<=headers.PEHeader.SizeOfImage);
  int found=0,result=-1,selected=-1,index=0;available=0;
  foreach(var section in headers.SectionHeaders){
   Need(section.VirtualAddress>=headers.PEHeader.SizeOfHeaders&&section.VirtualSize>0&&section.SizeOfRawData>=0&&section.PointerToRawData>=0&&
     (long)section.VirtualAddress+Math.Max(section.VirtualSize,section.SizeOfRawData)<=headers.PEHeader.SizeOfImage&&(long)section.PointerToRawData+section.SizeOfRawData<=rawLength);
   long va=section.VirtualAddress,ve=va+Math.Max(section.VirtualSize,section.SizeOfRawData);
   if(begin<ve&&end>va){
    // Reject any alternate partial intersection, not merely another whole-cover mapping.
    Need(++found==1&&begin>=va&&end<=ve);
    long delta=begin-va,left=Math.Min(section.VirtualSize,section.SizeOfRawData)-delta,offset=(long)section.PointerToRawData+delta;
    Need(left>=size&&offset>=0&&offset<=rawLength-size);
    if(code)Need((((uint)section.SectionCharacteristics)&0x20000020U)==0x20000020U);
    result=(int)offset;available=(int)Math.Min(left,rawLength-offset);selected=index;
   }index++;
  }
  Need(found==1&&result>=0&&available>=size&&selected>=0);
  index=0;
  foreach(var section in headers.SectionHeaders){
   if(index!=selected&&section.SizeOfRawData>0){
    long start=section.PointerToRawData,finish=start+section.SizeOfRawData;
    Need(!((long)result<finish&&(long)result+size>start));
   }index++;
  }
  return result;
 }
 static uint U32(byte[] b,int at){Need(at>=0&&at<=b.Length-4);return BitConverter.ToUInt32(b,at);}
 static ushort U16(byte[] b,int at){Need(at>=0&&at<=b.Length-2);return BitConverter.ToUInt16(b,at);}
 static string ExportName(byte[] b,PEHeaders h,uint rva,out int at,out int size){
  int avail;at=Map(h,rva,1,false,b.Length,out avail);int count=0,cap=Math.Min(512,avail);
  while(count<cap&&b[at+count]!=0){Need(b[at+count]>=33&&b[at+count]<=126);count++;}
  Need(count>0&&count<cap&&b[at+count]==0);int checkedAvailable;Need(Map(h,rva,count+1,false,b.Length,out checkedAvailable)==at);
  size=count+1;return Encoding.ASCII.GetString(b,at,count);
 }
 static void ExportInterval(List<int[]> fixedRanges,int start,int size,int first,int limit){
  Need(start>=first&&size>0&&(long)start+size<=limit);
  foreach(var p in fixedRanges)Need(!((long)start<p[1]&&(long)start+size>p[0]));
  fixedRanges.Add(new[]{start,checked(start+size)});
 }
 static void ExportStringInterval(List<int[]> fixedRanges,List<int[]> strings,int start,int size,int first,int limit){
  Need(start>=first&&size>0&&(long)start+size<=limit&&strings.Count<16385);
  foreach(var p in fixedRanges)Need(!((long)start<p[1]&&(long)start+size>p[0]));
  strings.Add(new[]{start,checked(start+size)});
 }
 static uint ExportRva(byte[] b,out int imageSize,out bool embedded){
  Need(BitConverter.IsLittleEndian&&b.Length>0&&b.Length<=ImageCap);
  using(var m=new MemoryStream(b,false))using(var pe=new PEReader(m,PEStreamOptions.LeaveOpen)){
   var h=pe.PEHeaders;Need(h!=null&&!h.IsCoffOnly&&h.PEHeader!=null&&h.CoffHeader.Machine==Machine.Amd64&&h.CorHeader==null&&!pe.HasMetadata&&h.PEHeader.Magic==PEMagic.PE32Plus);
   Need(h.PEHeader.NumberOfRvaAndSizes==16&&h.CoffHeader.SizeOfOptionalHeader==112+8*h.PEHeader.NumberOfRvaAndSizes&&h.PEHeader.CorHeaderTableDirectory.RelativeVirtualAddress==0&&h.PEHeader.CorHeaderTableDirectory.Size==0);
   imageSize=h.PEHeader.SizeOfImage;Need(imageSize>0&&imageSize<=ImageCap);ValidateSections(h,b.Length);
   var cert=h.PEHeader.CertificateTableDirectory;embedded=cert.Size>0;
   if(embedded)Need(cert.RelativeVirtualAddress>0&&cert.RelativeVirtualAddress<=b.Length-cert.Size&&(cert.RelativeVirtualAddress%8)==0);
   else Need(cert.Size==0&&cert.RelativeVirtualAddress==0);
   var exp=h.PEHeader.ExportTableDirectory;
   Need(exp.RelativeVirtualAddress>0&&exp.Size>=40&&(long)exp.RelativeVirtualAddress+exp.Size<=imageSize);
   int unused;int e=Map(h,(uint)exp.RelativeVirtualAddress,exp.Size,false,b.Length,out unused),limit=checked(e+exp.Size);
   uint functions=U32(b,e+20),names=U32(b,e+24);
   Need(functions>0&&functions<=16384&&names>0&&names<=functions&&names<=16384);
   int ft=Map(h,U32(b,e+28),checked((int)functions*4),false,b.Length,out unused);
   int nt=Map(h,U32(b,e+32),checked((int)names*4),false,b.Length,out unused);
   int ot=Map(h,U32(b,e+36),checked((int)names*2),false,b.Length,out unused);
   var fixedRanges=new List<int[]>();ExportInterval(fixedRanges,e,40,e,limit);ExportInterval(fixedRanges,ft,checked((int)functions*4),e,limit);ExportInterval(fixedRanges,nt,checked((int)names*4),e,limit);ExportInterval(fixedRanges,ot,checked((int)names*2),e,limit);
   var strings=new List<int[]>();int stringAt,stringSize;
   string dll=ExportName(b,h,U32(b,e+12),out stringAt,out stringSize);Need(Fold(dll,"ntdll.dll"));
   ExportStringInterval(fixedRanges,strings,stringAt,stringSize,e,limit);
   uint selected=0;int found=0;
   for(int i=0;i<(int)names;i++){
    string n=ExportName(b,h,U32(b,nt+i*4),out stringAt,out stringSize);ushort ord=U16(b,ot+i*2);Need(ord<functions);
    ExportStringInterval(fixedRanges,strings,stringAt,stringSize,e,limit);
    if(Eq(n,"NtCreateFile")){Need(++found==1);selected=U32(b,ft+ord*4);}
   }
   strings.Sort((x,y)=>x[0].CompareTo(y[0]));for(int i=1;i<strings.Count;i++)Need(strings[i-1][1]<=strings[i][0]);
   Need(found==1&&selected>0&&selected<imageSize&&!(selected>=exp.RelativeVirtualAddress&&(long)selected<(long)exp.RelativeVirtualAddress+exp.Size));
   Map(h,selected,1,true,b.Length,out unused);return selected;
  }
 }
 // Exact x64 MEMORY_BASIC_INFORMATION native layout from pinned Microsoft winnt.h; checked before first query.
 [StructLayout(LayoutKind.Explicit,Size=48)] struct EntryMbi {
  [FieldOffset(0)] public IntPtr BaseAddress;
  [FieldOffset(8)] public IntPtr AllocationBase;
  [FieldOffset(16)] public uint AllocationProtect;
  [FieldOffset(20)] public ushort PartitionId;
  [FieldOffset(24)] public UIntPtr RegionSize;
  [FieldOffset(32)] public uint State;
  [FieldOffset(36)] public uint Protect;
  [FieldOffset(40)] public uint Type;
 }
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 static extern UIntPtr VirtualQuery(IntPtr address,out EntryMbi info,UIntPtr size);
 [DllImport("kernel32.dll",ExactSpelling=true,SetLastError=true)]
 [return:MarshalAs(UnmanagedType.Bool)] static extern bool ReadProcessMemory(IntPtr process,IntPtr address,[Out] byte[] bytes,UIntPtr size,out UIntPtr read);
 static bool Overlap(long a,long n,long b,long m){return a<b+m&&a+n>b;}
 static uint RawDirectoryOffset(byte[] raw,int index){
  Need(index>=0&&index<16);
  uint pe=U32(raw,60);Need(pe>=64&&pe<=(uint)(raw.Length-264)&&U32(raw,(int)pe)==0x4550);
  int optional=checked((int)pe+24);Need(U16(raw,optional)==0x20b&&U16(raw,(int)pe+20)==240&&U32(raw,optional+108)==16);
  return (uint)(optional+112+index*8);
 }
 static void StrictDirectory(byte[] raw,PEHeaders h,int index,out uint rva,out uint size){
  int at=(int)RawDirectoryOffset(raw,index);rva=U32(raw,at);size=U32(raw,at+4);
  Need((rva==0)==(size==0));
  if(size>0){long limit=index==4?raw.Length:h.PEHeader.SizeOfImage;Need((long)rva+size<=limit);}
 }
 static bool ReadOnlyData(PEHeaders h,uint rva,int size){
  foreach(var sec in h.SectionHeaders){
   if(rva>=sec.VirtualAddress&&(long)rva+size<=(long)sec.VirtualAddress+Math.Min(sec.VirtualSize,sec.SizeOfRawData))
    return ((uint)sec.SectionCharacteristics&0xe0000000U)==0x40000000U;
  }
  return false;
 }
 static void StrictEntryRelocations(byte[] raw,PEHeaders h,uint selected){
  uint rva,size;StrictDirectory(raw,h,5,out rva,out size);
  if(size==0)return;
  Need(size<=4194304&&ReadOnlyData(h,rva,(int)size));int avail;int at=Map(h,rva,(int)size,false,raw.Length,out avail),end=checked(at+(int)size);
  uint expRva,expSize;StrictDirectory(raw,h,0,out expRva,out expSize);Need(!Overlap(rva,size,expRva,expSize));
  int blocks=0,entries=0;long lastPage=-1,lastEnd=-1;
  while(at<end){
   Need(++blocks<=1024&&at<=end-8&&(at%4)==0);
   uint page=U32(raw,at),block=U32(raw,at+4);
   Need(page%4096==0&&page>lastPage&&page<h.PEHeader.SizeOfImage&&block>=8&&block%4==0&&block<=(uint)(end-at));lastPage=page;
   int stop=checked(at+(int)block);at+=8;
   while(at<stop){
    Need(++entries<=524288);ushort entry=U16(raw,at);at+=2;int type=entry>>12;if(type==0)continue;
    Need(type==10);long target=(long)page+(entry&0xfff);Need(target>0&&target+8<=h.PEHeader.SizeOfImage&&target>=lastEnd);
    Map(h,(uint)target,8,false,raw.Length,out avail);Need(!Overlap(target,8,selected,EntryWindowBytes));lastEnd=target+8;
   }
   Need(at==stop);
  }
  Need(at==end&&blocks>0);
 }
 static string ConfigEntryFacts(byte[] raw,PEHeaders h){
  uint rva,size;StrictDirectory(raw,h,10,out rva,out size);
  if(size==0)return "config-absent";
  Need(size>=4&&size<=65536);int avail;int at=Map(h,rva,(int)size,false,raw.Length,out avail);uint form=U32(raw,at);Need(form>=4&&form<=size);
  // Exact published IMAGE_LOAD_CONFIG_DIRECTORY64 known prefix. Unknown/truncated versions are observations, never absence or admission.
  if(form<244||form>328)return "config-fields-unknown";
  bool dynamic=U32(raw,at+192)!=0||U32(raw,at+196)!=0||U32(raw,at+224)!=0||U16(raw,at+228)!=0;
  bool hot=U32(raw,at+240)!=0;
  return "config-dynamic-"+(dynamic?"nonzero":"zero")+"-hotpatch-"+(hot?"nonzero":"zero");
 }
 static int ExactEntryRaw(byte[] raw,uint rva,out string facts){
  using(var m=new MemoryStream(raw,false))using(var pe=new PEReader(m,PEStreamOptions.LeaveOpen)){
   var h=pe.PEHeaders;ValidateSections(h,raw.Length);
   int avail;int at=Map(h,rva,EntryWindowBytes,true,raw.Length,out avail);int found=0;
   foreach(var sec in h.SectionHeaders){
    if(rva>=sec.VirtualAddress&&(long)rva+EntryWindowBytes<=(long)sec.VirtualAddress+Math.Min(sec.VirtualSize,sec.SizeOfRawData)){
     Need(++found==1&&((uint)sec.SectionCharacteristics&0xe0000020U)==0x60000020U);
    }
   }
   Need(found==1);
   for(int i=0;i<16;i++){uint d,n;StrictDirectory(raw,h,i,out d,out n);if(n>0)Need(!Overlap(i==4?at:rva,EntryWindowBytes,d,n));}
   EntryPhase="entry-reloc";StrictEntryRelocations(raw,h,rva);EntryPhase="entry-config";facts=ConfigEntryFacts(raw,h);return at;
  }
 }
 static bool EntryRegion(IntPtr module,IntPtr address,out EntryMbi row){
  Need(Marshal.SizeOf<EntryMbi>()==48&&Marshal.OffsetOf<EntryMbi>("PartitionId").ToInt32()==20&&Marshal.OffsetOf<EntryMbi>("RegionSize").ToInt32()==24&&Marshal.OffsetOf<EntryMbi>("Type").ToInt32()==40);
  var count=VirtualQuery(address,out row,new UIntPtr(48));
  ulong baseAt=unchecked((ulong)row.BaseAddress.ToInt64()),entry=unchecked((ulong)address.ToInt64()),length=row.RegionSize.ToUInt64();
  return count.ToUInt64()==48&&row.AllocationBase==module&&row.State==0x1000&&row.Type==0x1000000&&row.Protect==0x20&&length>=EntryWindowBytes&&entry>=baseAt&&entry-baseAt<=length-EntryWindowBytes&&baseAt<=ulong.MaxValue-length&&entry<=ulong.MaxValue-EntryWindowBytes;
 }
 static bool SameRegion(EntryMbi a,EntryMbi b){
  return a.BaseAddress==b.BaseAddress&&a.AllocationBase==b.AllocationBase&&a.AllocationProtect==b.AllocationProtect&&a.PartitionId==b.PartitionId&&a.RegionSize==b.RegionSize&&a.State==b.State&&a.Protect==b.Protect&&a.Type==b.Type;
 }
 static void ExactEntryRead(Owner o,byte[] raw,int at){
  EntryPhase="entry-page-before";EntryMbi before,after;Need(EntryRegion(o.Module,o.Export,out before));
  var observed=new byte[EntryWindowBytes];UIntPtr read;
  EntryPhase="entry-read";bool ok=ReadProcessMemory(GetCurrentProcess(),o.Export,observed,new UIntPtr((uint)EntryWindowBytes),out read);
  Need(ok&&read.ToUInt64()==EntryWindowBytes);
  EntryPhase="entry-page-after";Need(EntryRegion(o.Module,o.Export,out after)&&SameRegion(before,after));
  EntryPhase="entry-bytes";Need(observed.AsSpan().SequenceEqual(raw.AsSpan(at,EntryWindowBytes)));EntryPhase="prior-custody";
  // Only the exact byte result is used; no bytes or address leave the owner.
 }
 static string ModuleName(IntPtr h,bool mapped){
  Need(Valid(h));var b=new StringBuilder(1024);
  uint n=mapped?K32GetMappedFileNameW(GetCurrentProcess(),h,b,(uint)b.Capacity):GetModuleFileNameW(h,b,(uint)b.Capacity);
  Need(n>0&&n<b.Capacity&&b.Length==(int)n);return b.ToString();
 }
 static string NtFileName(SafeFileHandle h){
  var b=new StringBuilder(1024);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,2);
  Need(n>0&&n<b.Capacity&&b.Length==(int)n);
  string p=b.ToString();Need(Regex.IsMatch(p,@"\A\\Device\\HarddiskVolume[1-9][0-9]{0,8}\\Windows\\System32\\ntdll\.dll\z",RegexOptions.IgnoreCase));return p;
 }
 static void ModuleCheck(IntPtr module,IntPtr addressModule,IntPtr address,FileStream f,string dos,string final,string volume,byte[] id,string nt,uint rva,int imageSize){
  Need(Valid(module)&&module==addressModule&&Valid(address));
  string loaded=ModuleName(module,false);PlainNamed(loaded,false);Need(Fold(loaded,dos));
  SameFresh(f.SafeFileHandle,loaded,final,volume,id,false);
  Need(Marshal.SizeOf<ModuleInfo>()==24);
  ModuleInfo info;bool obtained=K32GetModuleInformation(GetCurrentProcess(),module,out info,24);
  Need(obtained&&info.Base==module&&info.Size==(uint)imageSize);
  ulong start=unchecked((ulong)module.ToInt64()),at=unchecked((ulong)address.ToInt64());
  Need(at>=start&&at-start==rva&&at-start<info.Size&&GetProcAddress(module,"NtCreateFile")==address);
  Need(Fold(ModuleName(module,true),nt)&&Fold(ModuleName(address,true),nt)&&Fold(NtFileName(f.SafeFileHandle),nt));
 }
 public static Row ObserveDormant(){
  Need(NtdllNamedObservationApproved&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64);
  Need(Interlocked.Exchange(ref attempted,1)==0&&retained==null);
  var o=new Owner();retained=o; // GC-rooted before any provisional native/file/module acquisition.
  try{
   string windows=FixedWindowsDir(false),system=FixedWindowsDir(true);
   Need(Regex.IsMatch(windows,@"\A[A-Z]:\\Windows\z",RegexOptions.IgnoreCase)&&Fold(system,Path.Combine(windows,"System32")));
   string path=Path.Combine(system,"ntdll.dll");PlainNamed(path,false);
   HoldAncestors(windows,o.Pins);HoldAncestors(system,o.Pins);
   o.Handle=CreateFileW(path,ReadGeneric,ShareRead,IntPtr.Zero,OpenExisting,OpenReparsePoint,IntPtr.Zero);
   Need(o.Handle!=null&&!o.Handle.IsInvalid&&!o.Handle.IsClosed);
   o.Stream=new FileStream(o.Handle,FileAccess.Read);
   byte[] id=Identity(o.Handle,false);string final=Final(o.Handle),volume=Volume(RootOf(path)),nt=NtFileName(o.Handle);
   Need(FinalMatches(final,path,volume));SameFresh(o.Handle,path,final,volume,id,false);
   EntryPhase="exact-named-pin";long bytes=o.Stream.Length;Need(bytes==ObservedNamedBytes);byte[] raw=ReadImage(o.Stream,bytes);string sha=Hex(SHA256.HashData(raw));Need(Eq(sha,ObservedNamedSHA));EntryPhase="prior-custody";
   Stable(o.Stream,path,final,id,bytes,sha);
   int imageSize;bool embedded;uint rva=ExportRva(raw,out imageSize,out embedded);
   EntryPhase="entry-raw";string configFacts;int entryAt=ExactEntryRaw(raw,rva,out configFacts);EntryPhase="prior-custody";
   // Each already-loaded reference is provisionally owned in the retained ledger before predicates.
   bool acquired=GetModuleHandleExW(0,path,out o.Module);o.ModuleOwned=acquired&&Valid(o.Module);Need(o.ModuleOwned);
   o.Export=GetProcAddress(o.Module,"NtCreateFile");Need(Valid(o.Export));
   acquired=GetModuleHandleExAddress(4,o.Export,out o.AddressModule);o.AddressOwned=acquired&&Valid(o.AddressModule);Need(o.AddressOwned&&o.AddressModule==o.Module);
   ModuleCheck(o.Module,o.AddressModule,o.Export,o.Stream,path,final,volume,id,nt,rva,imageSize);RecheckDirs(o.Pins);
   ExactEntryRead(o,raw,entryAt);ModuleCheck(o.Module,o.AddressModule,o.Export,o.Stream,path,final,volume,id,nt,rva,imageSize);
   o.Stream.Position=0;Observation sig;
   if(embedded){
    sig=ObserveSignature(path,o.Handle,sha);
    Need(sig!=null&&!sig.IndependentSignerPin&&!sig.RuntimeQualified&&o.SignatureClosed&&!o.SignatureAdded&&o.SignatureBuffer==IntPtr.Zero);
   }else{
    Need(!o.SignatureAdded&&!o.SignatureInitialized&&!o.VerifyReturned&&!o.CloseAttempted&&!o.SignatureClosed&&o.SignatureBuffer==IntPtr.Zero&&o.SignatureData.StateData==IntPtr.Zero);
    sig=new Observation("embedded-absent-skipped","",false,false);
   }
   Stable(o.Stream,path,final,id,bytes,sha);ModuleCheck(o.Module,o.AddressModule,o.Export,o.Stream,path,final,volume,id,nt,rva,imageSize);RecheckDirs(o.Pins);
   ExactEntryRead(o,raw,entryAt);Stable(o.Stream,path,final,id,bytes,sha);ModuleCheck(o.Module,o.AddressModule,o.Export,o.Stream,path,final,volume,id,nt,rva,imageSize);RecheckDirs(o.Pins);
   var row=new Row(sha,bytes,embedded,sig,configFacts);
   // Known normal retirement only. Managed Dispose/IsClosed is not independent native CloseHandle success proof.
   // On any contradiction/failure stop immediately and park remaining owned state.
   Need(o.AddressOwned&&FreeLibrary(o.AddressModule));o.AddressOwned=false;o.AddressModule=IntPtr.Zero;
   Need(o.ModuleOwned&&FreeLibrary(o.Module));o.ModuleOwned=false;o.Module=IntPtr.Zero;o.Export=IntPtr.Zero;
   o.Stream.Dispose();Need(o.Handle.IsClosed);o.Stream=null;o.Handle=null;
   foreach(var pin in o.Pins.Values)CloseAux(pin.Handle);
   Need(o.Aux.Count==0&&o.Fresh.Count==0);o.Pins.Clear();
   retained=null;return row;
  }catch{o.Parked=true;throw;}
 }

}
