// Dormant synthetic parity controls; no native API or filesystem invocation.
using System;
public static class HubStockPackageFingerprintControls {
 static void Need(bool value){if(!value)throw new InvalidOperationException("Stock package fingerprint control refused.");}
 static HubStockPackageCustody.Row R(string path,long bytes,string sha){return new HubStockPackageCustody.Row{Path=path,Bytes=bytes,SHA256=sha};}
 static void Refuse(params HubStockPackageCustody.Row[] a){bool yes=false;try{HubStockPackageCustody.Fingerprint(a);}catch(InvalidOperationException){yes=true;}Need(yes);}
 public static void Check(){
  var a=new[]{R("Diagnostic Hub.exe",1,"2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881"),R("resources/app.asar",3,"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),R("empty.txt",0,"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")};
  var first=HubStockPackageCustody.Fingerprint(a);Need(first.Count==3&&first.Bytes==4&&first.SHA256=="920b7e337ea389da8910fadca1b1d285b22c80a57dda7edb5da63e2e6fce6d8d");
  Array.Reverse(a);Need(HubStockPackageCustody.Fingerprint(a).SHA256==first.SHA256);
  string h=a[0].SHA256;
  Refuse(R("A.txt",0,h),R("a.txt",0,h));
  Refuse(R("a",0,h),R("a/b",0,h));
  Refuse(R("A/x",0,h),R("a/y",0,h));
  Refuse(R("LONGFI~1.TXT",0,h));
  Refuse(R("CON .txt",0,h));
  Refuse(R("x/../y",0,h));
  Refuse(R("x",2147483648L,h),R("y",1,h));
  Refuse(R("x",0,h.ToUpperInvariant()));
 }
}
