// Fixed public release archive only. In-memory PE/CMS certificate bytes; no WinTrust, import, candidate execution or trust verdict.
using System;
using System.IO;
using System.Formats.Asn1;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;

public static class HubDotnetPublicLeafCN {
 static readonly bool PublicLeafDataObservationApproved=true;
 const string LeafA="35e68cd82f647085ef7da13ce37929fa2d298fae6cb1d41c66a00709d00c8eae",LeafB="b89f8f6bf4f50250528995fd16e228f1b24ee0017d8f87b0c756c1b85b82f58c";
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Public certificate data refused.");}
 static string Hex(byte[] b){return Convert.ToHexString(b).ToLowerInvariant();}
 static string Sha(byte[] b){return Hex(SHA256.HashData(b));}
 static string CN(byte[] der){
  using var cert=X509CertificateLoader.LoadCertificate(der);
  Need(cert.RawData.AsSpan().SequenceEqual(der));
  var a=new AsnReader(cert.SubjectName.RawData,AsnEncodingRules.DER);var seq=a.ReadSequence();Need(!a.HasData);
  int cn=0,org=0,n=0;string result=null;
  while(seq.HasData){var set=seq.ReadSetOf();while(set.HasData){
   Need(++n<=32);var x=set.ReadSequence();string oid=x.ReadObjectIdentifier();
   if(oid=="2.5.4.3"||oid=="2.5.4.10"){
    var tag=x.PeekTag();Need(tag.TagClass==TagClass.Universal&&!tag.IsConstructed&&(tag.TagValue==12||tag.TagValue==19||tag.TagValue==30));
    string value=x.ReadCharacterString((UniversalTagNumber)tag.TagValue);
    Need(Regex.IsMatch(value,@"\A[A-Za-z0-9][A-Za-z0-9 .,_()&+/-]{0,127}\z",RegexOptions.CultureInvariant));
    if(oid=="2.5.4.3"){Need(++cn==1);result=value;}else{Need(++org==1&&value=="Microsoft Corporation");}
   }else x.ReadEncodedValue();
   Need(!x.HasData);
  }}
  Need(cn==1&&org==1);return result;
 }
 static string Find(ReadOnlyMemory<byte> data,string expected){
  var reader=new AsnReader(data,AsnEncodingRules.BER);var content=reader.ReadSequence();Need(!reader.HasData&&content.ReadObjectIdentifier()=="1.2.840.113549.1.7.2");
  var wrapped=content.ReadSequence(new Asn1Tag(TagClass.ContextSpecific,0,true));Need(!content.HasData);
  var signed=wrapped.ReadSequence();Need(!wrapped.HasData);
  signed.ReadInteger();signed.ReadSetOf(true);signed.ReadSequence();
  var certs=signed.ReadSetOf(true,new Asn1Tag(TagClass.ContextSpecific,0,true));int count=0;string result=null;
  while(certs.HasData){
   Need(++count<=32);var cert=certs.ReadEncodedValue();Need(cert.Length>0&&cert.Length<=65536);
   var der=cert.ToArray();var digest=Sha(der);
   if(digest==expected){Need(result==null);result=CN(der);}else Need(digest!=LeafA&&digest!=LeafB);
  }
  if(signed.HasData&&signed.PeekTag().HasSameClassAndValue(new Asn1Tag(TagClass.ContextSpecific,1,true)))signed.ReadEncodedValue();
  var signerInfos=signed.ReadSetOf(true);Need(signerInfos.HasData&&!signed.HasData);
  return result;
 }
 public static string Observe(byte[] raw,int role){
  Need(PublicLeafDataObservationApproved&&role>=0&&role<5&&raw!=null&&raw.Length>0&&raw.Length<=67108864);
  string expected=role==3?LeafB:LeafA;string result=null;
  using var m=new MemoryStream(raw,false);using var pe=new PEReader(m,PEStreamOptions.LeaveOpen);
  var h=pe.PEHeaders;Need(h.PEHeader!=null&&h.CoffHeader.Machine==Machine.Amd64&&!pe.HasMetadata&&h.CorHeader==null);
  var d=h.PEHeader.CertificateTableDirectory;int at=d.RelativeVirtualAddress,size=d.Size;
  Need(at>0&&at%8==0&&size>=8&&size<=4194304&&at<=raw.Length-size);
  int end=at+size,count=0;
  while(at<end){
   Need(++count<=8&&end-at>=8);
   uint len=BitConverter.ToUInt32(raw,at);Need(len>=8&&len<=(uint)(end-at)&&BitConverter.ToUInt16(raw,at+4)==0x0200&&BitConverter.ToUInt16(raw,at+6)==2);
   int n=(int)len;int aligned=(n+7)&~7;Need(aligned<=end-at);
   // WIN_CERTIFICATE dwLength may include zero padding. Consume exactly one ASN.1 object and only zero trailing bytes.
   var record=new ReadOnlyMemory<byte>(raw,at+8,n-8);var r=new AsnReader(record,AsnEncodingRules.BER);
   var cms=r.ReadEncodedValue();Need(cms.Length>0&&record.Length-cms.Length<=7);
   for(int j=cms.Length;j<record.Length;j++)Need(record.Span[j]==0);
   for(int j=n;j<aligned;j++)Need(raw[at+j]==0);
   string cn=Find(cms,expected);if(cn!=null){Need(result==null);result=cn;}
   at+=aligned;
  }
  Need(at==end&&result!=null);return result;
 }
}
