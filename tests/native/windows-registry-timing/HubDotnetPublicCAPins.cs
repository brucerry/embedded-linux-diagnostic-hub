// Fixed public Microsoft CA certificate data only. No native trust, store, revocation, or runtime execution.
using System;
using System.Formats.Asn1;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

public static class HubDotnetPublicCAPins {
 static readonly bool PublicCADataObservationApproved=true;
 const string Root="847df6a78497943f27fc72eb93f9a637320a02b561d0a91b09e87a7807ed7c61";
 const string Intermediate="3dadfaf812dd1bbaef45834ccbd188f3cd97139e2ed1aca69c2dd63082142f8f";
 const string IntermediateTbs="b52c1e712cf71d080614ddf95f8258be0738c0722bd8a55f0af4361bacee35b6d73dcacb1b9de10b5fd28508a3a50eae";
 public static string LastPhase {get;private set;}="entry";
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Public CA data refused.");}
 static string Hex(byte[] b){return Convert.ToHexString(b).ToLowerInvariant();}
 static string Sha(byte[] b){return Hex(SHA256.HashData(b));}
 static void Name(X500DistinguishedName name,string expected){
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
 static void Body(byte[] der,bool issuer){
  var r=new AsnReader(der,AsnEncodingRules.DER);var outer=r.ReadSequence();Need(!r.HasData);
  var tbs=outer.ReadEncodedValue();Need(tbs.Length>0&&tbs.Length<=65536);
  var body=new AsnReader(tbs,AsnEncodingRules.DER);var seq=body.ReadSequence();Need(!body.HasData&&seq.HasData);
  var algo=outer.ReadSequence();Need(algo.ReadObjectIdentifier().Length>0);
  if(algo.HasData)algo.ReadEncodedValue();Need(!algo.HasData);
  var signature=outer.ReadBitString(out int unused);Need(unused==0&&signature.Length>0&&signature.Length<=8192&&!outer.HasData);
  if(issuer)Need(Hex(SHA384.HashData(tbs.Span))==IntermediateTbs);
 }
 static void IsCA(X509Certificate2 cert){
  int c=0;foreach(X509Extension e in cert.Extensions)if(e.Oid!=null&&e.Oid.Value=="2.5.29.19"){
   Need(++c==1);var b=new X509BasicConstraintsExtension(e,e.Critical);Need(b.CertificateAuthority);
  }
  Need(c==1);
 }
 public static bool Observe(byte[] root,byte[] intermediate){
  LastPhase="entry";Need(PublicCADataObservationApproved&&root!=null&&intermediate!=null&&root.Length>0&&root.Length<=65536&&intermediate.Length>0&&intermediate.Length<=65536);
  LastPhase="root-sha";Need(Sha(root)==Root);
  LastPhase="intermediate-sha";Need(Sha(intermediate)==Intermediate);
  LastPhase="root-der";Body(root,false);
  LastPhase="intermediate-tbs";Body(intermediate,true);
  LastPhase="certificate-load";using var r=X509CertificateLoader.LoadCertificate(root);using var i=X509CertificateLoader.LoadCertificate(intermediate);
  Need(r.RawData.AsSpan().SequenceEqual(root)&&i.RawData.AsSpan().SequenceEqual(intermediate));
  LastPhase="root-name";Name(r.SubjectName,"Microsoft Root Certificate Authority 2011");Name(r.IssuerName,"Microsoft Root Certificate Authority 2011");
  LastPhase="intermediate-name";Name(i.SubjectName,"Microsoft Code Signing PCA 2024");Name(i.IssuerName,"Microsoft Root Certificate Authority 2011");
  LastPhase="adjacent-name";Need(r.SubjectName.RawData.AsSpan().SequenceEqual(r.IssuerName.RawData)&&i.IssuerName.RawData.AsSpan().SequenceEqual(r.SubjectName.RawData));
  LastPhase="ca-basic";IsCA(r);IsCA(i);
  // The DER/TBS/name observations do not assert a chain signature, revocation or host trust.
  LastPhase="complete";return true;
 }
}
