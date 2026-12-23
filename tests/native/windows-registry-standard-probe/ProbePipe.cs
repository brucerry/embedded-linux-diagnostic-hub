// Bounded finite stdout/stderr observer for the inert standard-user probe only.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading.Tasks;

public sealed class RegistryStandardProbeLine {
    private readonly object gate=new object();
    private readonly List<byte> bytes=new List<byte>();
    private bool bad,eof,line;
    private string marker="none";
    private static readonly HashSet<string> Phases=new HashSet<string>(StringComparer.Ordinal) {
      "config","config-args","config-file","config-hash","config-parse","config-fields","config-inputs","token","go","profile","pins-compile","token-compile","sentinel","registry-compile","registry-probe","registry-hkcu-open-missing","registry-hkcu-open-denied","registry-hkcu-open-other","registry-ancestor1-open-missing","registry-ancestor1-open-denied","registry-ancestor1-open-other","registry-ancestor1-link-present","registry-ancestor1-link-denied","registry-ancestor1-link-other","registry-ancestor2-open-missing","registry-ancestor2-open-denied","registry-ancestor2-open-other","registry-ancestor2-link-present","registry-ancestor2-link-denied","registry-ancestor2-link-other","registry-ancestor3-open-missing","registry-ancestor3-open-denied","registry-ancestor3-open-other","registry-ancestor3-link-present","registry-ancestor3-link-denied","registry-ancestor3-link-other","registry-ancestor4-open-missing","registry-ancestor4-open-denied","registry-ancestor4-open-other","registry-ancestor4-link-present","registry-ancestor4-link-denied","registry-ancestor4-link-other","registry-ancestor5-open-missing","registry-ancestor5-open-denied","registry-ancestor5-open-other","registry-ancestor5-link-present","registry-ancestor5-link-denied","registry-ancestor5-link-other","registry-close","registry-transport","registry-repeat"
    };
    private static string Classify(string text) {
      if(text=="HUB_REGISTRY_ANCESTOR_PROBE_PASS noApp=true registryReadOnly=true registryMutation=false")return "pass";
      const string prefix="HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase=";
      if(text.StartsWith(prefix,StringComparison.Ordinal)){
        string phase=text.Substring(prefix.Length);
        if(Phases.Contains(phase))return "refused-"+phase;
      }
      return "unknown";
    }
    public void Add(byte[] input,int count) {
      lock(gate){
        if(eof||count<0||count>input.Length){bad=true;return;}
        for(int i=0;i<count;i++){
          byte b=input[i];
          if(bad)continue;
          if(line||bytes.Count>=256||b>127||(b<32&&b!=13&&b!=10)){bad=true;continue;}
          bytes.Add(b);
          if(b==10){
            line=true;
            int n=bytes.Count-1;if(n>0&&bytes[n-1]==13)n--;
            for(int j=0;j<n;j++)if(bytes[j]<32){bad=true;break;}
            if(!bad){marker=Classify(Encoding.ASCII.GetString(bytes.ToArray(),0,n));if(marker=="unknown")bad=true;}
          }
        }
      }
    }
    public void Finish(bool normalEof){lock(gate){if(eof||!normalEof)bad=true;eof=true;}}
    // Interim refusal only: never expose a candidate pass before actual stream EOF.
    public string ObservedRefusal(){lock(gate){return !eof&&!bad&&line&&marker.StartsWith("refused-",StringComparison.Ordinal)?marker:"none";}}
    public string Final(){
      lock(gate){
        if(!eof||bad)return "unknown";
        if(bytes.Count==0)return "empty";
        return line?marker:"unknown";
      }
    }
    public static void SelfTest(){
      var a=new RegistryStandardProbeLine();var pass=Encoding.ASCII.GetBytes("HUB_REGISTRY_ANCESTOR_PROBE_PASS noApp=true registryReadOnly=true registryMutation=false\r\n");
      a.Add(pass,pass.Length);if(a.Final()!="unknown"||a.ObservedRefusal()!="none")throw new InvalidOperationException("Early pass");
      a.Finish(true);if(a.Final()!="pass")throw new InvalidOperationException("Pass");
      var b=new RegistryStandardProbeLine();var refuse=Encoding.ASCII.GetBytes("HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase=sentinel\n");
      b.Add(refuse,refuse.Length);if(b.ObservedRefusal()!="refused-sentinel"||b.Final()!="unknown")throw new InvalidOperationException("Interim");
      b.Add(new byte[]{65},1);b.Finish(true);if(b.Final()!="unknown"||b.ObservedRefusal()!="none")throw new InvalidOperationException("Extra");
      var afterEof=new RegistryStandardProbeLine();afterEof.Add(refuse,refuse.Length);afterEof.Finish(true);if(afterEof.ObservedRefusal()!="none"||afterEof.Final()!="refused-sentinel")throw new InvalidOperationException("Refusal after EOF");
    var c=new RegistryStandardProbeLine();c.Add(pass,pass.Length);c.Finish(false);if(c.Final()!="unknown")throw new InvalidOperationException("Uncertain");
      var d=new RegistryStandardProbeLine();d.Finish(true);if(d.Final()!="empty")throw new InvalidOperationException("Empty");
      var e=new RegistryStandardProbeLine();var foreign=Encoding.ASCII.GetBytes("HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase=private\n");e.Add(foreign,foreign.Length);e.Finish(true);if(e.Final()!="unknown")throw new InvalidOperationException("Foreign");
      foreach(string phase in new[]{"config-args","config-file","config-hash","config-parse","config-fields","config-inputs"}){
        var reason=new RegistryStandardProbeLine();var bReason=Encoding.ASCII.GetBytes("HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase="+phase+"\n");
        reason.Add(bReason,bReason.Length);if(reason.ObservedRefusal()!="refused-"+phase||reason.Final()!="unknown")throw new InvalidOperationException("Config phase");
        reason.Finish(true);if(reason.ObservedRefusal()!="none"||reason.Final()!="refused-"+phase)throw new InvalidOperationException("Config final");
      }
      foreach(string phase in new[]{"registry-compile","registry-probe","registry-hkcu-open-missing","registry-hkcu-open-denied","registry-hkcu-open-other","registry-ancestor1-open-missing","registry-ancestor1-open-denied","registry-ancestor1-open-other","registry-ancestor1-link-present","registry-ancestor1-link-denied","registry-ancestor1-link-other","registry-ancestor2-open-missing","registry-ancestor2-open-denied","registry-ancestor2-open-other","registry-ancestor2-link-present","registry-ancestor2-link-denied","registry-ancestor2-link-other","registry-ancestor3-open-missing","registry-ancestor3-open-denied","registry-ancestor3-open-other","registry-ancestor3-link-present","registry-ancestor3-link-denied","registry-ancestor3-link-other","registry-ancestor4-open-missing","registry-ancestor4-open-denied","registry-ancestor4-open-other","registry-ancestor4-link-present","registry-ancestor4-link-denied","registry-ancestor4-link-other","registry-ancestor5-open-missing","registry-ancestor5-open-denied","registry-ancestor5-open-other","registry-ancestor5-link-present","registry-ancestor5-link-denied","registry-ancestor5-link-other","registry-close","registry-transport","registry-repeat"}){
        var sample=new RegistryStandardProbeLine();var raw=Encoding.ASCII.GetBytes("HUB_REGISTRY_ANCESTOR_PROBE_REFUSED phase="+phase+"\n");
        sample.Add(raw,raw.Length);if(sample.ObservedRefusal()!="refused-"+phase||sample.Final()!="unknown")throw new InvalidOperationException("Read-only prerequisite phase");
        sample.Finish(true);if(sample.ObservedRefusal()!="none"||sample.Final()!="refused-"+phase)throw new InvalidOperationException("Read-only prerequisite final");
      }
      var f=new RegistryStandardProbeLine();var overflow=new byte[257];for(int i=0;i<overflow.Length;i++)overflow[i]=65;f.Add(overflow,overflow.Length);f.Finish(true);if(f.Final()!="unknown")throw new InvalidOperationException("Bound");
    }
}
public sealed class RegistryStandardProbePipe {
    private readonly RegistryStandardProbeLine line=new RegistryStandardProbeLine();
    private readonly Task completed;
    public RegistryStandardProbePipe(Stream stream){completed=Read(stream);}
    private async Task Read(Stream stream){
      var b=new byte[64];bool normal=false;
      try{for(;;){int n=await stream.ReadAsync(b,0,b.Length).ConfigureAwait(false);if(n==0){normal=true;break;}line.Add(b,n);}}
      finally{line.Finish(normal);}
    }
    public bool IsComplete{get{return completed.IsCompleted;}}
    public string ObservedRefusal(){return line.ObservedRefusal();}
    public string Final(){return completed.IsCompletedSuccessfully?line.Final():"unknown";}
}
