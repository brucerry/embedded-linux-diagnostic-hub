// Pure C# parity controls for index parsing only. No native API invoked.
using System;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
public static class HubStockSourceCustodyIndexControls {
 static void Need(bool b){if(!b)throw new InvalidOperationException("Stock index control refused.");}
 static byte[] Hex(string x){var b=new byte[x.Length/2];for(int i=0;i<b.Length;i++)b[i]=Byte.Parse(x.Substring(i*2,2),NumberStyles.HexNumber,CultureInfo.InvariantCulture);return b;}
 static void U32(byte[] b,int at,uint n){b[at]=(byte)(n>>24);b[at+1]=(byte)(n>>16);b[at+2]=(byte)(n>>8);b[at+3]=(byte)n;}
 static void U16(byte[] b,int at,int n){b[at]=(byte)(n>>8);b[at+1]=(byte)n;}
 static byte[] Checksum(byte[] b){using(var sha=SHA1.Create()){byte[] h=sha.ComputeHash(b),all=new byte[b.Length+h.Length];Buffer.BlockCopy(b,0,all,0,b.Length);Buffer.BlockCopy(h,0,all,b.Length,h.Length);return all;}}
 static byte[] Fixture(HubStockSourceCustody.Entry[] rows,uint version=2){
  using(var m=new MemoryStream()){
   byte[] h=new byte[12];U32(h,0,0x44495243);U32(h,4,version);U32(h,8,(uint)rows.Length);m.Write(h,0,h.Length);
   foreach(var row in rows){byte[] name=Encoding.ASCII.GetBytes(row.Name),entry=new byte[((62+name.Length+1+7)/8)*8];
    U32(entry,24,row.Mode=="100644"?0x81a4u:0x81edu);Buffer.BlockCopy(Hex(row.Oid),0,entry,40,20);U16(entry,60,Math.Min(name.Length,0x0fff));Buffer.BlockCopy(name,0,entry,62,name.Length);m.Write(entry,0,entry.Length);}
   return Checksum(m.ToArray());
  }
 }
 static void Refuse(Action a){bool refused=false;try{a();}catch(InvalidOperationException){refused=true;}Need(refused);}
 public static void Run(){
  string commit="1234567890abcdef1234567890abcdef12345678",tree="27f20d415b314463dd835f3590d3aa3143fde8dd";
  byte[] head=Encoding.ASCII.GetBytes(commit+"\n");
  var rows=new HubStockSourceCustody.Entry[]{
   new HubStockSourceCustody.Entry{Name="README.md",Mode="100644",Oid="ce013625030ba8dba906f756967f9e9ca394464a"},
   new HubStockSourceCustody.Entry{Name="scripts/a.sh",Mode="100755",Oid="039e4d0069c5c26909f86c505b9de66182e6d1f3"},
   new HubStockSourceCustody.Entry{Name="scripts/b.txt",Mode="100644",Oid="1269488f7fb1f4b56a8c0e5eb48cecbfadfa9219"}
  };
  var good=HubStockSourceCustody.ParseIndex(Fixture(rows),head,commit,tree);Need(good.Length==rows.Length);
  for(int i=0;i<rows.Length;i++)Need(good[i].Name==rows[i].Name&&good[i].Mode==rows[i].Mode&&good[i].Oid==rows[i].Oid);
  Need(HubStockSourceCustody.ParseIndex(Fixture(rows,3),Encoding.ASCII.GetBytes(commit+"\r\n"),commit,tree).Length==rows.Length);
  Refuse(()=>HubStockSourceCustody.ParseIndex(Fixture(rows),head,commit,new string('f',40)));
  Refuse(()=>HubStockSourceCustody.ParseIndex(Fixture(rows),Encoding.ASCII.GetBytes("ref: refs/heads/main\n"),commit,tree));
  Refuse(()=>HubStockSourceCustody.ParseIndex(Fixture(rows,4),head,commit,tree));
  var alias=new HubStockSourceCustody.Entry{Name="PROGRA~1/file",Mode="100644",Oid=rows[0].Oid};
  var device=new HubStockSourceCustody.Entry{Name="CON .txt",Mode="100644",Oid=rows[0].Oid};
  Refuse(()=>HubStockSourceCustody.ParseIndex(Fixture(new[]{alias}),head,commit,"13e36706228bc6dc937ed5c07100093c9d191868"));
  Refuse(()=>HubStockSourceCustody.ParseIndex(Fixture(new[]{device}),head,commit,"cc1ea9e14683aa4811f740d42210c4e024ad8279"));
 }
}
