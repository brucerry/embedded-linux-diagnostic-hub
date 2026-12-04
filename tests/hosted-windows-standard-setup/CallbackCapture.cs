using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;

public sealed class HubSetupCallbackCapture {
    private readonly object gate=new object();
    private readonly StringBuilder buffer=new StringBuilder(1024);
    private const string Review="DIAGNOSTIC_HUB_SETUP_REVIEW_LEAVE_V1";
    private const string Worker="DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_OK_V1";
    private const string Finish="DIAGNOSTIC_HUB_SETUP_FINISH_LEAVE_V1";
    private bool overflow;
    public Task Completion {get;}
    public HubSetupCallbackCapture(TextReader reader) {
        if (reader==null) throw new ArgumentNullException(nameof(reader));
        Completion=Drain(reader);
    }
    private async Task Drain(TextReader reader) {
        var chunk=new char[128];
        while (true) {
            int n=await reader.ReadAsync(chunk,0,chunk.Length).ConfigureAwait(false);
            if (n==0) return;
            lock(gate) {
                if (!overflow && n<=1024-buffer.Length) buffer.Append(chunk,0,n);
                else { overflow=true; buffer.Clear(); }
            }
        }
    }
    public string SnapshotFlags() {
        lock(gate) {
            if (overflow) return "overflow";
            string s=buffer.ToString();
            int end=s.LastIndexOf('\n');
            if(end<0) return "000";
            bool review=false,worker=false,finish=false;
            foreach(var row in s.Substring(0,end).Split('\n')) {
                var val=row.EndsWith("\r",StringComparison.Ordinal)?row.Substring(0,row.Length-1):row;
                review|=val==Review;worker|=val==Worker;finish|=val==Finish;
            }
            return (review?"1":"0")+(worker?"1":"0")+(finish?"1":"0");
        }
    }
    public string FinalText() {
        lock(gate) {
            if (Completion.Status!=TaskStatus.RanToCompletion || overflow) throw new InvalidOperationException("Unbounded or incomplete callback read");
            return buffer.ToString();
        }
    }
}

// Discard bytes after classification; keep draining so the child never blocks on a full pipe.
public static class HubAppStreamPresence {
    public static async Task<string> Read(TextReader reader) {
        if (reader == null) throw new ArgumentNullException(nameof(reader));
        const int limit = 16384;
        int count = 0;
        var chunk = new char[256];
        while (true) {
            int n = await reader.ReadAsync(chunk, 0, chunk.Length).ConfigureAwait(false);
            if (n == 0) break;
            if (count <= limit) count = Math.Min(limit + 1, count + n);
        }
        return count == 0 ? "empty" : count <= limit ? "present" : "overflow";
    }
}
