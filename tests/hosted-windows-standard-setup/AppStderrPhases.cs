using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
public sealed class HubAppStderrPhases {
    readonly object sync = new object();
    readonly char[] retained = new char[16384];
    int count;
    bool overflow;
    public readonly Task Drain;
    public HubAppStderrPhases(TextReader reader) {
        if (reader == null) throw new ArgumentNullException(nameof(reader));
        Drain = Collect(reader);
    }
    async Task Collect(TextReader r) {
        var chunk = new char[256];
        try {
            int n;
            while ((n = await r.ReadAsync(chunk,0,chunk.Length).ConfigureAwait(false)) != 0) {
                lock(sync) {
                    if (n > retained.Length-count) overflow = true;
                    if (!overflow) {
                        Array.Copy(chunk,0,retained,count,n);
                        count += n;
                    }
                }
            }
        } finally { Array.Clear(chunk,0,chunk.Length); }
    }
    public int SampleCount() {
        lock(sync) {
            if (overflow) throw new InvalidOperationException("App stderr observer overflow.");
            return count;
        }
    }
    public string Complete(int timeoutMs) {
        if(timeoutMs<1 || timeoutMs>5000 || !Drain.Wait(timeoutMs))
            throw new InvalidOperationException("App stderr observer did not retire.");
        lock(sync) {
            if (overflow) throw new InvalidOperationException("App stderr observer overflow.");
            string result = new string(retained,0,count);
            Array.Clear(retained,0,retained.Length);
            count=0;
            return result;
        }
    }
}
