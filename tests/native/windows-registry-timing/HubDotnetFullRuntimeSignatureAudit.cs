// Dormant selected Authenticode signature observation, fixed runtime PE names.
// No process creation, certificate store mutation, online retrieval or execution.
using System;
using System.Formats.Asn1;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

public static class HubDotnetFullRuntimeSignatureAudit {
 static readonly bool FullRuntimeSignatureObservationApproved=true;
 const string LeafA="35e68cd82f647085ef7da13ce37929fa2d298fae6cb1d41c66a00709d00c8eae",LeafB="b89f8f6bf4f50250528995fd16e228f1b24ee0017d8f87b0c756c1b85b82f58c";
 const string RootPin="847df6a78497943f27fc72eb93f9a637320a02b561d0a91b09e87a7807ed7c61",IssuerPin="3dadfaf812dd1bbaef45834ccbd188f3cd97139e2ed1aca69c2dd63082142f8f";
 const string LeafDia="d33927e4dda9b91def9f8ed282549a49217ed8cacf54577a690963cbc5eff3ed",LeafDAC="f97ba62467304494f95e34cf178a7b04a5b444e487c747d86e882c2f83526f16",LeafQuic="c30b441672c82883d92eddac6d24cb57e9960bda4486c7fb5865e74157f35850";
 const string WindowsIssuerPin="fe229efc927f6d77b738896752a21803a59736baa17bf5be9a50c72e219cbcd2",WindowsRootPin="df545bf919a2439c36983b54cdfc903dfa4f37d3996d8d84b4c31eec6f3c163e";
 static readonly string[] ExtraNames={"Microsoft.DiaSymReader.Native.amd64.dll","mscordaccore.dll","mscordaccore_amd64_amd64_10.0.1626.57010.dll","mscordbi.dll","msquic.dll"};
 static readonly string[] ExtraDigests={"ad3e85687b8d2d2eb09d1f097fdf7095372dbb044db5b64179f2d4b8024fed2b","2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398","2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398","276484373714cea887e57bd314811858d93defda68aa9a1ca8321894b331142e","5048afe18f0269735b89913785eee8bc4b33f43dc6341e5a639f30fdae18fcee"};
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
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Runtime signature observation refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
 static string FixedPath(string p){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&Eq(Path.GetFullPath(p),p));
  foreach(string c in p.Substring(3).Split('\\')){
   Need(c.Length>0&&c!="."&&c!=".."&&!c.StartsWith(" ")&&!c.EndsWith(" ")&&!c.EndsWith("."));
   foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
   Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
  }
  Need(Regex.IsMatch(p,@"\\HubStockDotnetFullRuntimeSignature-[1-9][0-9]*-1\\runtime\\(dotnet\.exe|host\\fxr\\10\.0\.16\\hostfxr\.dll|shared\\Microsoft\.NETCore\.App\\10\.0\.16\\[A-Za-z0-9._-]{1,170}\.(dll|exe))\z"));
  return p;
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
 static bool Publisher(X509Certificate2 cert,string expectedCN,int extraRole,out string facts){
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
  if(extraRole>=0)facts+="-dac"+cnDAC.ToString(culture);
  bool cnExact=expectedCN==".NET"?cnDotnet==1:expectedCN=="Microsoft Corporation"?cnMs==1:expectedCN==".NET DAC"&&cnDAC==1;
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
 static string ExpectedLeaf(string p){
  if(p.EndsWith(@"\runtime\shared\Microsoft.NETCore.App\10.0.16\hostpolicy.dll",StringComparison.Ordinal))return LeafB;
  if(p.EndsWith(@"\runtime\dotnet.exe",StringComparison.Ordinal)||p.EndsWith(@"\runtime\host\fxr\10.0.16\hostfxr.dll",StringComparison.Ordinal)||
     p.EndsWith(@"\runtime\shared\Microsoft.NETCore.App\10.0.16\coreclr.dll",StringComparison.Ordinal)||
     p.EndsWith(@"\runtime\shared\Microsoft.NETCore.App\10.0.16\clrjit.dll",StringComparison.Ordinal))return LeafA;
  return null; // non-selected PE must match one of the exact two public archive leaf pins
 }
 static int ExtraRole(string p,string digest){
  Need(digest!=null&&Regex.IsMatch(digest,@"\A[a-f0-9]{64}\z"));
  const string prefix=@"\runtime\shared\Microsoft.NETCore.App\10.0.16\";
  for(int i=0;i<ExtraNames.Length;i++)if(p.EndsWith(prefix+ExtraNames[i],StringComparison.Ordinal)){Need(Eq(digest,ExtraDigests[i]));return i;}
  return -1;
 }
 static string ExtraLeaf(int role){Need(role>=0&&role<5);return role==0?LeafDia:role==4?LeafQuic:LeafDAC;}
 static byte[] CertRaw(IntPtr certProvider){
  Need(certProvider!=IntPtr.Zero&&Marshal.ReadInt32(certProvider)>=16);
  IntPtr pCert=Marshal.ReadIntPtr(certProvider,8);Need(pCert!=IntPtr.Zero);
  var context=Marshal.PtrToStructure<CertContext>(pCert);
  Need((context.Encoding&1)!=0&&context.Encoded!=IntPtr.Zero&&context.EncodedBytes>0&&context.EncodedBytes<=65536);
  var raw=new byte[(int)context.EncodedBytes];Marshal.Copy(context.Encoded,raw,0,raw.Length);return raw;
 }
 static Observation Signer(IntPtr state,string expectedLeaf,int extraRole){
  IntPtr data=WTHelperProvDataFromStateData(state);Need(data!=IntPtr.Zero);
  IntPtr signer=WTHelperGetProvSignerFromChain(data,0,false,0);Need(signer!=IntPtr.Zero);
  if(WTHelperGetProvSignerFromChain(data,1,false,0)!=IntPtr.Zero)return new Observation("selected-signer-ambiguous","",true,false);
  byte[] raw=CertRaw(WTHelperGetProvCertFromChain(signer,0));
  using(var cert=X509CertificateLoader.LoadCertificate(raw)){
   Need(cert.RawData.AsSpan().SequenceEqual(raw));string sha=Hex(SHA256.HashData(raw));
   bool baseLeaf=Eq(sha,LeafA)||Eq(sha,LeafB),exactExtraLeaf=extraRole>=0&&Eq(sha,ExtraLeaf(extraRole));
   // The three additional signer leaves are recognized only for their exact file roles/hash, never other files.
   if(!baseLeaf&&!exactExtraLeaf)return new Observation("selected-other-publisher",sha,true,false);
   bool windowsChain=extraRole>=1&&extraRole<=3;
   string expectedCN=extraRole<0?".NET":windowsChain?".NET DAC":"Microsoft Corporation";
   string facts;bool publisher=Publisher(cert,expectedCN,extraRole,out facts);bool rolePin=expectedLeaf==null?baseLeaf:Eq(sha,expectedLeaf);
   string issuer=new string('0',64),terminal=sha;int count=1;
   bool terminalSelfIssued=cert.SubjectName.RawData.AsSpan().SequenceEqual(cert.IssuerName.RawData),adjacent=true;byte[] prevIssuer=cert.IssuerName.RawData;
   for(uint i=1;i<8;i++){
    IntPtr cp=WTHelperGetProvCertFromChain(signer,i);if(cp==IntPtr.Zero)break;
    byte[] next=CertRaw(cp);terminal=Hex(SHA256.HashData(next));if(i==1)issuer=terminal;
    using(var c=X509CertificateLoader.LoadCertificate(next)){
     Need(c.RawData.AsSpan().SequenceEqual(next));adjacent=adjacent&&prevIssuer.AsSpan().SequenceEqual(c.SubjectName.RawData);prevIssuer=c.IssuerName.RawData;
     terminalSelfIssued=c.SubjectName.RawData.AsSpan().SequenceEqual(prevIssuer);
     if(i==1&&Eq(terminal,IssuerPin)){CAName(c.SubjectName,"Microsoft Code Signing PCA 2024");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2011");}
     if(i==2&&Eq(terminal,RootPin)){CAName(c.SubjectName,"Microsoft Root Certificate Authority 2011");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2011");}
     if(i==1&&Eq(terminal,WindowsIssuerPin)){CAName(c.SubjectName,"Microsoft Windows Code Signing PCA 2024");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2010");}
     if(i==2&&Eq(terminal,WindowsRootPin)){CAName(c.SubjectName,"Microsoft Root Certificate Authority 2010");CAName(c.IssuerName,"Microsoft Root Certificate Authority 2010");}
    }
    count++;
   }
   Need(WTHelperGetProvCertFromChain(signer,8)==IntPtr.Zero);
   bool chainPin=count==3&&terminalSelfIssued&&adjacent&&Eq(issuer,windowsChain?WindowsIssuerPin:IssuerPin)&&Eq(terminal,windowsChain?WindowsRootPin:RootPin);bool ms=publisher&&rolePin&&chainPin;
   // Independent CA DER/TBS names corroborated in separate data-only job; leaf pins are exact public archive observations, not independent leaf attestation.
   facts+="-n"+count.ToString(System.Globalization.CultureInfo.InvariantCulture)+"-self"+(terminalSelfIssued?"1":"0")+"-role"+(rolePin?"1":"0")+"-chain"+(chainPin?"1":"0")+"-leaf"+sha+"-issuer"+issuer+"-term"+terminal;
   return new Observation(ms?"selected-microsoft-publisher":"selected-other-publisher",sha,true,ms,facts);
  }
 }
 // Caller owns exact archive-extracted held file identity and pre/post hash.
 // Passing both the held handle and fixed name does not replace that custody.
 public static Observation Observe(string namedPath,SafeFileHandle held,string fileDigest){
  Need(FullRuntimeSignatureObservationApproved&&RuntimeInformation.ProcessArchitecture==Architecture.X64&&RuntimeInformation.OSArchitecture==Architecture.X64&&
   Marshal.SizeOf<FileInfoNative>()==32&&Marshal.SizeOf<TrustData>()==88&&Marshal.SizeOf<CertContext>()==40);
  namedPath=FixedPath(namedPath);int extraRole=ExtraRole(namedPath,fileDigest);string expectedLeaf=extraRole<0?ExpectedLeaf(namedPath):ExtraLeaf(extraRole);Need(held!=null&&!held.IsInvalid&&!held.IsClosed);
  bool added=false;IntPtr p=IntPtr.Zero;bool initialized=false,verifyReturned=false;var action=Action;Observation result=null;
  TrustData data=default(TrustData);
  try{
   held.DangerousAddRef(ref added);Need(added&&!held.IsInvalid&&!held.IsClosed);
   var file=new FileInfoNative{Size=32,Path=namedPath,File=held.DangerousGetHandle(),KnownSubject=IntPtr.Zero};
   p=Marshal.AllocHGlobal(32);Marshal.StructureToPtr(file,p,false);initialized=true;
   data=new TrustData{Size=88,UiChoice=UiNone,Revocation=RevokeWholeChain,UnionChoice=ChoiceFile,FileInfo=p,StateAction=StateVerify,
    ProviderFlags=ChainExcludeRoot|CacheOnlyUrlRetrieval|DisableMD2MD4};
   int status=WinVerifyTrust(new IntPtr(-1),ref action,ref data);verifyReturned=true;
   if(status==0){Need(data.StateData!=IntPtr.Zero);result=Signer(data.StateData,expectedLeaf,extraRole);}
   else result=new Observation(Status(status),"",false,false);
  }finally{
   try{
    if(verifyReturned||data.StateData!=IntPtr.Zero){data.StateAction=StateClose;Need(WinVerifyTrust(new IntPtr(-1),ref action,ref data)==0);}
   }finally{
    if(p!=IntPtr.Zero){if(initialized)Marshal.DestroyStructure<FileInfoNative>(p);Marshal.FreeHGlobal(p);}
    if(added)held.DangerousRelease();
   }
  }
  Need(result!=null);return result;
 }
}
