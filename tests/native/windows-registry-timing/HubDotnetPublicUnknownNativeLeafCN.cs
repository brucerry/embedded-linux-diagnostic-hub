// Fixed public release archive only. In-memory PE/CMS certificate bytes; no WinTrust, import, candidate execution or trust verdict.
using System;
using System.IO;
using System.Formats.Asn1;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;
using System.Text;

public static class HubDotnetPublicUnknownNativeLeafCN {
 static readonly bool PublicUnknownNativeLeafDataObservationApproved=true;
 const string LeafA="d33927e4dda9b91def9f8ed282549a49217ed8cacf54577a690963cbc5eff3ed",LeafB="f97ba62467304494f95e34cf178a7b04a5b444e487c747d86e882c2f83526f16",LeafC="c30b441672c82883d92eddac6d24cb57e9960bda4486c7fb5865e74157f35850";
 static readonly string[] FilePins={"ad3e85687b8d2d2eb09d1f097fdf7095372dbb044db5b64179f2d4b8024fed2b","2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398","2148bcf82ee5cb627084cefcf6d5a7545ddcfade2da273d8344cc1d5237ef398","276484373714cea887e57bd314811858d93defda68aa9a1ca8321894b331142e","5048afe18f0269735b89913785eee8bc4b33f43dc6341e5a639f30fdae18fcee"};
 public static string LastPhase {get;private set;}="entry";
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Public certificate data refused.");}
 static string Hex(byte[] b){return Convert.ToHexString(b).ToLowerInvariant();}
 static string Sha(byte[] b){return Hex(SHA256.HashData(b));}
 static string CN(byte[] der){
  LastPhase="cn-load";using var cert=X509CertificateLoader.LoadCertificate(der);
  LastPhase="cn-raw";Need(cert.RawData.AsSpan().SequenceEqual(der));
  LastPhase="cn-subject";var a=new AsnReader(cert.SubjectName.RawData,AsnEncodingRules.DER);var seq=a.ReadSequence();Need(!a.HasData);
  int cn=0,org=0,n=0;string result=null;
  while(seq.HasData){LastPhase="cn-set";var set=seq.ReadSetOf();while(set.HasData){
   LastPhase="cn-attribute";Need(++n<=32);var x=set.ReadSequence();string oid=x.ReadObjectIdentifier();
   if(oid=="2.5.4.3"||oid=="2.5.4.10"){
    LastPhase="cn-tag";var tag=x.PeekTag();Need(tag.TagClass==TagClass.Universal&&!tag.IsConstructed&&(tag.TagValue==12||tag.TagValue==19||tag.TagValue==30));
    LastPhase="cn-value";string value=x.ReadCharacterString((UniversalTagNumber)tag.TagValue);
    if(oid=="2.5.4.3"){
     LastPhase="cn-bounded";Need(value.Length>0&&value.Length<=128&&!String.IsNullOrWhiteSpace(value));
     foreach(char ch in value)Need(!Char.IsControl(ch));
     LastPhase="cn-utf8";var utf8=new UTF8Encoding(false,true);byte[] exact=utf8.GetBytes(value);
     Need(exact.Length>0&&exact.Length<=512&&String.Equals(utf8.GetString(exact),value,StringComparison.Ordinal));
     LastPhase="cn-count";Need(++cn==1);result=Hex(exact);
    }else{
     LastPhase="org-grammar";Need(Regex.IsMatch(value,@"\A[A-Za-z0-9][A-Za-z0-9 .,_()&+/-]{0,127}\z",RegexOptions.CultureInvariant));
     LastPhase="org-exact";Need(++org==1&&value=="Microsoft Corporation");
    }
   }else{LastPhase="cn-other-attribute";x.ReadEncodedValue();}
   LastPhase="cn-attribute-tail";Need(!x.HasData);
  }}
  LastPhase="cn-final";Need(cn==1&&org==1);return result;
 }
 static string Find(ReadOnlyMemory<byte> data,string expected){
  LastPhase="cms-content";var reader=new AsnReader(data,AsnEncodingRules.BER);var content=reader.ReadSequence();Need(!reader.HasData&&content.ReadObjectIdentifier()=="1.2.840.113549.1.7.2");
  LastPhase="cms-wrapper";var wrapped=content.ReadSequence(new Asn1Tag(TagClass.ContextSpecific,0,true));Need(!content.HasData);
  LastPhase="cms-signed";var signed=wrapped.ReadSequence();Need(!wrapped.HasData);
  LastPhase="cms-version";signed.ReadInteger();LastPhase="cms-digests";signed.ReadSetOf(true);LastPhase="cms-encapsulated";signed.ReadSequence();
  LastPhase="cms-cert-set";var certs=signed.ReadSetOf(true,new Asn1Tag(TagClass.ContextSpecific,0,true));int count=0;string result=null;
  while(certs.HasData){
   LastPhase="cms-cert-record";Need(++count<=32);var cert=certs.ReadEncodedValue();Need(cert.Length>0&&cert.Length<=65536);
   LastPhase="cms-cert-digest";var der=cert.ToArray();var digest=Sha(der);
   if(digest==expected){LastPhase="cms-exact-duplicate";Need(result==null);result=CN(der);}else{LastPhase="cms-other-known-leaf";Need(digest!=LeafA&&digest!=LeafB&&digest!=LeafC);}
  }
  LastPhase="cms-crls";if(signed.HasData&&signed.PeekTag().HasSameClassAndValue(new Asn1Tag(TagClass.ContextSpecific,1,true)))signed.ReadEncodedValue();
  LastPhase="cms-signerinfos";var signerInfos=signed.ReadSetOf(true);Need(signerInfos.HasData&&!signed.HasData);
  return result;
 }
 public static string Observe(byte[] raw,int role){
  LastPhase="entry";Need(PublicUnknownNativeLeafDataObservationApproved&&role>=0&&role<5&&raw!=null&&raw.Length>0&&raw.Length<=67108864);
  LastPhase="file-sha";Need(Sha(raw)==FilePins[role]);
  string expected=role==0?LeafA:role==4?LeafC:LeafB;string result=null;
  LastPhase="pe-open";using var m=new MemoryStream(raw,false);using var pe=new PEReader(m,PEStreamOptions.LeaveOpen);
  LastPhase="pe-header";var h=pe.PEHeaders;Need(h.PEHeader!=null&&h.CoffHeader.Machine==Machine.Amd64&&!pe.HasMetadata&&h.CorHeader==null);
  LastPhase="pe-directory";var d=h.PEHeader.CertificateTableDirectory;int at=d.RelativeVirtualAddress,size=d.Size;
  Need(at>0&&at%8==0&&size>=8&&size<=4194304&&at<=raw.Length-size);
  int end=at+size,count=0;
  while(at<end){
   LastPhase="win-cert-count";Need(++count<=8&&end-at>=8);
   LastPhase="win-cert-header";uint len=BitConverter.ToUInt32(raw,at);Need(len>=8&&len<=(uint)(end-at)&&BitConverter.ToUInt16(raw,at+4)==0x0200&&BitConverter.ToUInt16(raw,at+6)==2);
   LastPhase="win-cert-align";int n=(int)len;int aligned=(n+7)&~7;Need(aligned<=end-at);
   // WIN_CERTIFICATE dwLength may include zero padding. Consume exactly one ASN.1 object and only zero trailing bytes.
   LastPhase="win-cert-asn";var record=new ReadOnlyMemory<byte>(raw,at+8,n-8);var r=new AsnReader(record,AsnEncodingRules.BER);
   var cms=r.ReadEncodedValue();LastPhase="win-cert-asn-tail";Need(cms.Length>0&&record.Length-cms.Length<=7);
   LastPhase="win-cert-padding-inner";for(int j=cms.Length;j<record.Length;j++)Need(record.Span[j]==0);
   LastPhase="win-cert-padding-outer";for(int j=n;j<aligned;j++)Need(raw[at+j]==0);
   string cn=Find(cms,expected);if(cn!=null){LastPhase="win-cert-exact-duplicate";Need(result==null);result=cn;}
   at+=aligned;
  }
  LastPhase="win-cert-final-offset";Need(at==end);LastPhase="win-cert-no-exact-leaf";Need(result!=null);LastPhase="complete";return result;
 }
}
