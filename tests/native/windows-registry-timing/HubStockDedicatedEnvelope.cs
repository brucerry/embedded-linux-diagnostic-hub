// Dormant pure canonical envelope parser for a dedicated inert console.
// This validates syntax/bindings only. No IO, process, environment or native calls.
using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

public static class HubStockDedicatedEnvelope {
 const int MaxBytes=8192;
 const string FixtureSHA="2063ffa15d6c3a803323fb03d22f5baed555d041a8bd3f259817dc3bb680dd6f";
 const string NodeSHA="ba93f9a70bd86fce3ebbb39ec758501458453467aa92a34a0a3602d1e3fc2b9c";
 static readonly string[] Keys={"run","sourceCommit","sourceTree","sourceSet","runtimeManifest","compilerManifest","controllerSHA","fixtureSHA","nodeSHA","nodeReceipt","planSHA","workspace","inertRoot","controllerRoot","deadlineTicks"};
 public sealed class Envelope {
  public readonly string Run,SourceCommit,SourceTree,SourceSet,RuntimeManifest,CompilerManifest,ControllerSHA,FixtureSHA256,NodeSHA256,NodeReceipt,PlanSHA,Workspace,InertRoot,ControllerRoot,EnvelopeSHA;
  public readonly long DeadlineTicks;
  internal Envelope(string[] v,string sha,long ticks){
   Run=v[0];SourceCommit=v[1];SourceTree=v[2];SourceSet=v[3];RuntimeManifest=v[4];CompilerManifest=v[5];ControllerSHA=v[6];FixtureSHA256=v[7];NodeSHA256=v[8];NodeReceipt=v[9];PlanSHA=v[10];Workspace=v[11];InertRoot=v[12];ControllerRoot=v[13];DeadlineTicks=ticks;EnvelopeSHA=sha;
  }
 }
 static void Need(bool ok){if(!ok)throw new InvalidOperationException("Dedicated inert envelope refused.");}
 static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.Ordinal);}
 static bool Fold(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
 static bool Sha(string s,int n){return s!=null&&s.Length==n&&Regex.IsMatch(s,@"\A[a-f0-9]+\z");}
 static string Digest(byte[] raw){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(raw)).Replace("-","").ToLowerInvariant();}
 static string Local(string p){
  Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&!p.EndsWith("\\"));
  foreach(string c in p.Substring(3).Split('\\')){
   Need(c.Length>0&&c!="."&&c!=".."&&!c.StartsWith(" ")&&!c.EndsWith(" ")&&!c.EndsWith("."));
   foreach(char ch in c)Need(ch>=32&&ch<=126&&"<>:\"/|?*~;%&!^".IndexOf(ch)<0);
   Need(!Regex.IsMatch(c.Split('.')[0].TrimEnd(),@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
  }
  return p;
 }
 static bool Disjoint(string a,string b){return !Fold(a,b)&&!a.StartsWith(b+"\\",StringComparison.OrdinalIgnoreCase)&&!b.StartsWith(a+"\\",StringComparison.OrdinalIgnoreCase);}
 static string Parent(string p){int end=p.LastIndexOf('\\');Need(end>2);return p.Substring(0,end);}
 // expectedSHA is the independent launch-plan pin; it is not authentication.
 // The outer and dedicated file holders must independently establish custody.
 public static Envelope Parse(byte[] raw,string expectedSHA){
  Need(raw!=null&&raw.Length>0&&raw.Length<=MaxBytes&&Sha(expectedSHA,64)&&Eq(Digest(raw),expectedSHA));
  foreach(byte b in raw)Need(b==10||(b>=32&&b<=126));
  string[] lines=Encoding.ASCII.GetString(raw).Split('\n');
  Need(lines.Length==Keys.Length+2&&Eq(lines[0],"HUB-INERT-DEDICATED-V1")&&lines[lines.Length-1].Length==0);
  string[] v=new string[Keys.Length];
  for(int i=0;i<Keys.Length;i++){string prefix=Keys[i]+"=";Need(lines[i+1].StartsWith(prefix,StringComparison.Ordinal));v[i]=lines[i+1].Substring(prefix.Length);Need(v[i].Length>0);}
  Need(Regex.IsMatch(v[0],@"\A[1-9][0-9]{0,19}\z")&&Sha(v[1],40)&&Sha(v[2],40));
  for(int i=3;i<=10;i++)Need(Sha(v[i],64));
  Need(Eq(v[7],FixtureSHA)&&Eq(v[8],NodeSHA));
  string workspace=Local(v[11]),inertRoot=Local(v[12]),controllerRoot=Local(v[13]);
  string temp=Parent(inertRoot);Need(Eq(temp,Parent(controllerRoot))&&Eq(inertRoot,temp+"\\HubStockJobInert-"+v[0]+"-1")&&Eq(controllerRoot,temp+"\\HubStockDedicated-"+v[0]+"-1"));
  Need(Disjoint(workspace,inertRoot)&&Disjoint(workspace,controllerRoot)&&Disjoint(inertRoot,controllerRoot));
  long ticks=0;Need(Regex.IsMatch(v[14],@"\A[1-9][0-9]{0,18}\z")&&long.TryParse(v[14],NumberStyles.None,CultureInfo.InvariantCulture,out ticks)&&ticks>0);
  return new Envelope(v,expectedSHA,ticks);
 }
 // No IO, runtime facts or native calls: synthetic syntax only.
 static byte[] Raw(string s){return Encoding.ASCII.GetBytes(s);}
 static void Refuse(string s){bool refused=false;byte[] raw=Raw(s);try{Parse(raw,Digest(raw));}catch(InvalidOperationException){refused=true;}Need(refused);}
 public static void RunPureControls(){
  string good="HUB-INERT-DEDICATED-V1\nrun=123\nsourceCommit="+new string('a',40)+"\nsourceTree="+new string('b',40)+"\nsourceSet="+new string('c',64)+"\nruntimeManifest="+new string('d',64)+"\ncompilerManifest="+new string('e',64)+"\ncontrollerSHA="+new string('f',64)+"\nfixtureSHA="+FixtureSHA+"\nnodeSHA="+NodeSHA+"\nnodeReceipt="+new string('1',64)+"\nplanSHA="+new string('2',64)+"\nworkspace=C:\\work\\hub\ninertRoot=D:\\tmp\\HubStockJobInert-123-1\ncontrollerRoot=D:\\tmp\\HubStockDedicated-123-1\ndeadlineTicks=123456\n";
  var raw=Raw(good);var e=Parse(raw,Digest(raw));Need(e.Run=="123"&&e.DeadlineTicks==123456L&&e.FixtureSHA256==FixtureSHA&&e.NodeSHA256==NodeSHA&&e.EnvelopeSHA==Digest(raw));
  Refuse(good.Replace("run=123","run=0123"));Refuse(good.Replace("run=123","run=124"));Refuse(good.Replace("sourceTree=","sourceCommit="));
  Refuse(good.Replace("sourceTree=","extra=x\nsourceTree="));Refuse(good.TrimEnd('\n'));Refuse(good.Replace("\n","\r\n"));
  Refuse(good.Replace("fixtureSHA="+FixtureSHA,"fixtureSHA="+new string('a',64)));Refuse(good.Replace("nodeSHA="+NodeSHA,"nodeSHA="+new string('b',64)));
  Refuse(good.Replace("workspace=C:\\work\\hub","workspace=D:\\tmp"));Refuse(good.Replace("workspace=C:\\work\\hub","workspace=C:\\work\\CON .txt"));Refuse(good.Replace("workspace=C:\\work\\hub","workspace=C:\\work\\HUB~1"));
  Refuse(good.Replace("controllerRoot=D:\\tmp","controllerRoot=E:\\tmp"));Refuse(good.Replace("deadlineTicks=123456","deadlineTicks=9223372036854775808"));
  bool badDigest=false;try{Parse(raw,new string('0',64));}catch(InvalidOperationException){badDigest=true;}Need(badDigest);
 }
}
