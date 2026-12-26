// Pure fixed canonical receipt and controls for the dormant read-only .NET runtime observation.
// No filesystem, process, environment, native or network access.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

internal static class HubDotnetRuntimeObservationReceipt {
 const int Cap=16384;
 const string Tag="HUB_DOTNET_RUNTIME_OBSERVATION_V1";
 internal sealed class Row {
  internal readonly string Nonce,RosterSHA;
  internal readonly int RosterCount,NativeSpecialMask,OsOther;
  internal readonly int[] Native,Managed;
  internal Row(string nonce,int count,string sha,int[] native,int[] managed,int mask,int os){
   Nonce=nonce;RosterCount=count;RosterSHA=sha;Native=(int[])native.Clone();Managed=(int[])managed.Clone();NativeSpecialMask=mask;OsOther=os;
  }
 }
 static void Need(bool b){if(!b)throw new InvalidOperationException("Runtime observation receipt refused.");}
 static bool Hex64(string s){
  if(s==null||s.Length!=64)return false;
  foreach(char c in s)if(!((c>='0'&&c<='9')||(c>='a'&&c<='f')))return false;return true;
 }
 static string Dec(int n){return n.ToString(CultureInfo.InvariantCulture);}
 static int Num(string s,int min,int max){
  Need(s!=null&&s.Length>=1&&s.Length<=10&&(s.Length==1||s[0]!='0'));
  int n=0;foreach(char c in s){Need(c>='0'&&c<='9'&&n<=(max-(c-'0'))/10);n=checked(n*10+(c-'0'));}
  Need(n>=min&&n<=max);return n;
 }
 static void Indices(int[] a,int count,int maxCount){
  Need(a!=null&&a.Length>0&&a.Length<=maxCount);int prev=-1;
  foreach(int n in a){Need(n>prev&&n<count);prev=n;}
 }
 static string List(int[] a){var s=new StringBuilder();foreach(int n in a){if(s.Length>0)s.Append(',');s.Append(Dec(n));}return s.ToString();}
 static int[] ParseList(string s,int count,int cap){
  Need(s!=null&&s.Length>0&&s.Length<=cap*5);
  string[] a=s.Split(',');Need(a.Length>0&&a.Length<=cap);
  var r=new int[a.Length];for(int i=0;i<a.Length;i++)r[i]=Num(a[i],0,count-1);Indices(r,count,cap);return r;
 }
 static void Validate(Row r){
  Need(r!=null&&Hex64(r.Nonce)&&Hex64(r.RosterSHA)&&r.RosterCount>=188&&r.RosterCount<=512&&r.NativeSpecialMask>=0&&r.NativeSpecialMask<=31&&
   (r.NativeSpecialMask&21)==21&&r.OsOther>0&&r.OsOther<=512);
  Indices(r.Native,r.RosterCount,16);Indices(r.Managed,r.RosterCount,172);
  Need(r.Native.Length+r.OsOther<512);int bits=0;for(int mask=r.NativeSpecialMask;mask!=0;mask>>=1)bits+=mask&1;Need(bits<=r.Native.Length);
  var both=new HashSet<int>(r.Native);foreach(int i in r.Managed)Need(both.Add(i));
 }
 internal static byte[] Encode(Row r){
  Validate(r);
  string s=Tag+"\nnonce="+r.Nonce+"\narchitecture=x64\nruntime=10.0.16\nrosterCount="+Dec(r.RosterCount)+"\nrosterSHA="+r.RosterSHA+"\nnative="+List(r.Native)+"\nmanaged="+List(r.Managed)+"\nnativeSpecialMask="+Dec(r.NativeSpecialMask)+"\nosOther="+Dec(r.OsOther)+"\nstatus=nonqualifying-os-boundary\nEND\n";
  Need(s.Length>0&&s.Length<=Cap);return Encoding.ASCII.GetBytes(s);
 }
 static string Field(string s,string prefix){Need(s.StartsWith(prefix,StringComparison.Ordinal));return s.Substring(prefix.Length);}
 internal static Row Parse(byte[] raw,string expectedNonce,int expectedCount,string expectedSHA){
  Need(raw!=null&&raw.Length>0&&raw.Length<=Cap&&Hex64(expectedNonce)&&Hex64(expectedSHA)&&expectedCount>=188&&expectedCount<=512);
  foreach(byte b in raw)Need(b==10||(b>=32&&b<=126));
  string s=Encoding.ASCII.GetString(raw);string[] row=s.Split('\n');
  Need(row.Length==13&&row[0]==Tag&&row[2]=="architecture=x64"&&row[3]=="runtime=10.0.16"&&row[10]=="status=nonqualifying-os-boundary"&&row[11]=="END"&&row[12]=="");
  string nonce=Field(row[1],"nonce="),sha=Field(row[5],"rosterSHA=");int count=Num(Field(row[4],"rosterCount="),188,512);
  Need(nonce==expectedNonce&&count==expectedCount&&sha==expectedSHA);
  var parsed=new Row(nonce,count,sha,ParseList(Field(row[6],"native="),count,16),ParseList(Field(row[7],"managed="),count,172),Num(Field(row[8],"nativeSpecialMask="),0,31),Num(Field(row[9],"osOther="),1,512));
  Validate(parsed);Need(Encode(parsed).AsSpan().SequenceEqual(raw));return parsed;
 }
 // Pure controls: no native or filesystem effects. Exact fixed fixtures and finite error results.
 internal static void PureControls(){
  string nonce=new string('a',64),sha=new string('b',64);
  var a=new Row(nonce,193,sha,new[]{0,3,7},new[]{2,8},21,5);
  byte[] raw=Encode(a);Need(Parse(raw,nonce,193,sha).NativeSpecialMask==21);
  string s=Encoding.ASCII.GetString(raw);
  string[] bad={s.Replace("native=0,3,7","native=0,0,7"),s.Replace("native=0,3,7","native=-1,3,7"),s.Replace("native=0,3,7","native=0,03,7"),
   s.Replace("native=0,3,7","native=0,3,999999999999"),s.Replace("managed=2,8","managed=2,7"),s.Replace("native=0,3,7","native=0,3,193"),
   s.Replace("nonce="+nonce,"nonce="+new string('c',64)),s.Replace("rosterSHA="+sha,"rosterSHA="+new string('c',64)),
   s.Replace("rosterCount=193","rosterCount=192"),s.Replace("nativeSpecialMask=21","nativeSpecialMask=0"),s.Replace("nativeSpecialMask=21","nativeSpecialMask=31"),s.Replace("osOther=5","osOther=0"),s.Replace("osOther=5","osOther=509"),
   s.Replace("status=nonqualifying-os-boundary","status=qualified"),s.Replace("END\n","extra=1\nEND\n"),s.Replace("END\n","END"),s.Replace("\nEND\n","\r\nEND\n")};
  foreach(string x in bad){Need(x!=s);bool refused=false;try{Parse(Encoding.ASCII.GetBytes(x),nonce,193,sha);}catch(InvalidOperationException){refused=true;}Need(refused);}
  var nonAscii=(byte[])raw.Clone();nonAscii[0]=255;bool rejected=false;try{Parse(nonAscii,nonce,193,sha);}catch(InvalidOperationException){rejected=true;}Need(rejected);
 }
}
