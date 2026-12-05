using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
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

public sealed class HubStderrObservation {
    private int closeRequested, observed, firstRead, hasNonWhitespace;
    private int characters, lineEnds, otherCharacter, lastCharacter;
    public void ObserveShape(char[] data, int length) {
        // Thresholded aggregates only. Never publish input lines, filenames or IDs.
        characters = Math.Min(16385, characters + length);
        for (var i = 0; i < length; i++) {
            char c=data[i];
            if (!char.IsWhiteSpace(c)) hasNonWhitespace=1;
            if (c=='\n') lineEnds=Math.Min(5,lineEnds+1);
            else if ((c<32 && c!='\r' && c!='\t') || c>126) otherCharacter=1;
        }
        if (length>0) lastCharacter=data[length-1];
    }
    public string Shape() =>
        (characters==0 ? "empty" : characters<=128 ? "short" : characters<=1024 ? "medium" : characters<=16384 ? "large" : "overflow") + "/" +
        (lineEnds==0 ? "none" : lineEnds==1 ? "one" : lineEnds<5 ? "few" : "many") + "/" +
        (otherCharacter==0 ? "ascii" : "other") + "/" +
        (characters>0 && lastCharacter=='\n' ? "terminated" : "partial");
    int sawNodeInternalFrame, sawGeneralStackFrame, sawRuntimeHeader, sawChromiumSeverity;
    static readonly Regex InternalFrame = new Regex(@"\A[ \t]+at .{1,180} \(node:internal/[a-zA-Z0-9_/.\-]+:[0-9]+:[0-9]+\)\z",RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(30));
    static readonly Regex StackFrame = new Regex(@"\A[ \t]+at .{1,240}:[0-9]+:[0-9]+\)?\z",RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(30));
    static readonly Regex RuntimeHeader = new Regex(@"\A(?:Error|TypeError|RangeError|ReferenceError|SyntaxError|AggregateError|URIError|AssertionError)(?: \[[A-Z0-9_]{1,40}\])?: ",RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(30));
    static readonly Regex ChromiumSeverity = new Regex(@"\A\[[0-9:/\.]{8,64}:(?:ERROR|WARNING|FATAL|INFO):",RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(30));
    int ipcRejection, ipcQuitRefusal, ipcMissingHandler, ipcRendererChanged, ipcUntrustedFrame;
    static readonly Regex IpcRejectLine = new Regex(@"\AError occurred in handler for '([a-zA-Z0-9_.:\-]{1,80})': (?:[A-Za-z]+Error|Error): (.{1,600})\z",
        RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(30));
    public string IpcRejectFlags() => (ipcRejection==1?"1":"0")+(ipcQuitRefusal==1?"1":"0")+(ipcMissingHandler==1?"1":"0")+(ipcRendererChanged==1?"1":"0")+(ipcUntrustedFrame==1?"1":"0");
    public void ObserveLineEnvelope(string value) {
        var ipc = IpcRejectLine.Match(value);
        if (ipc.Success) {
            ipcRejection=1;
            var reason=ipc.Groups[2].Value;
            if (ipc.Groups[1].Value.StartsWith("hub:",StringComparison.Ordinal) &&
                reason=="Diagnostic Hub is shutting down.") ipcQuitRefusal=1;
            if (reason=="No handler registered for '"+ipc.Groups[1].Value+"'") ipcMissingHandler=1;
            if (ipc.Groups[1].Value=="hub:capture" && reason=="Renderer changed during capture initialization.")
                ipcRendererChanged=1;
            if (ipc.Groups[1].Value.StartsWith("hub:",StringComparison.Ordinal) && reason=="Untrusted application frame.")
                ipcUntrustedFrame=1;
        }
        if (InternalFrame.IsMatch(value)) sawNodeInternalFrame=1;
        if (StackFrame.IsMatch(value)) sawGeneralStackFrame=1;
        if (RuntimeHeader.IsMatch(value)) sawRuntimeHeader=1;
        if (ChromiumSeverity.IsMatch(value)) sawChromiumSeverity=1;
    }
    public string LineEnvelopeFlags() =>
        (sawRuntimeHeader==1?"1":"0")+(sawNodeInternalFrame==1?"1":"0")+
        (sawGeneralStackFrame==1?"1":"0")+(sawChromiumSeverity==1?"1":"0");
    public void NoteCloseRequested() => Volatile.Write(ref closeRequested, 1);
    public void NoteRead() {
        int phase = Volatile.Read(ref closeRequested) == 0 ? 1 : 2;
        Interlocked.CompareExchange(ref firstRead, phase, 0);
        Interlocked.Or(ref observed, phase);
    }
    public string FirstReadTiming() {
        switch (Volatile.Read(ref firstRead)) {
            case 1: return "before-close-request";
            case 2: return "after-close-request";
            default: return "empty";
        }
    }
    public string CharacterForm() => characters==0 ? "empty" : hasNonWhitespace==0 ? "whitespace-only" : "non-whitespace";
    public string Timing() {
        switch (Volatile.Read(ref observed)) {
            case 0: return "empty";
            case 1: return "before-close-request";
            case 2: return "after-close-request";
            default: return "on-both-sides";
        }
    }
}

public static class HubStderrClassifier {
    static readonly Regex ChromiumEnvelope = new Regex(
        @"\A\[[0-9]{1,10}:[0-9]{1,10}:[0-9]{4}/[0-9]{6}\.[0-9]{1,9}:(?:WARNING|ERROR|FATAL):[a-z0-9_./\\-]{1,160}\([0-9]{1,8}\)\] ",
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(30));
    // Chromium 152.0.7977.130 base/logging.cc LogMessage::Init writes filename:line.
    // This recognizes a header shape only, not an authenticated process or benign output.
    static readonly Regex ChromiumColonEnvelope = new Regex(
        @"\A\[(?:[0-9]{1,10}:){0,2}[0-9]{4}/[0-9]{6}\.[0-9]{3}:(WARNING|ERROR|FATAL|INFO):([a-zA-Z0-9_./\\-]{1,160}):([0-9]{1,8})\] ",
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(30));
    static readonly Regex NodeWarning = new Regex(
        @"\A\(node:([1-9][0-9]{0,9})\) (?:\[[A-Z0-9_]{1,40}\] )?(?:Warning|DeprecationWarning|ExperimentalWarning): ",
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(30));
    const string NodeWarningHint = "(Use `node --trace-warnings ...` to show where the warning was created)";
    const string NodeDeprecationHint = "(Use `node --trace-deprecation ...` to show where the warning was created)";
    static int Mark(string line) {
        if (line.StartsWith("Quit cleanup blocked: ", StringComparison.Ordinal) ||
            line.StartsWith("Console reader cleanup: ", StringComparison.Ordinal) ||
            line.StartsWith("Capture cleanup: ", StringComparison.Ordinal) ||
            line.StartsWith("Connection attempt ended before quit: ", StringComparison.Ordinal)) return 1;
        if (line.StartsWith("Setup worker refused: ", StringComparison.Ordinal) ||
            line.StartsWith("Setup acknowledgement unavailable: ", StringComparison.Ordinal)) return 2;
        if (ChromiumEnvelope.IsMatch(line)) return 4;
        var colon = ChromiumColonEnvelope.Match(line);
        if (colon.Success) {
            string file = colon.Groups[2].Value.Replace('\\', '/');
            if (colon.Groups[1].Value == "WARNING" && colon.Groups[3].Value == "181" &&
                (file == "sqlite_persistent_store_backend_base.cc" ||
                 file == "net/extras/sqlite/sqlite_persistent_store_backend_base.cc"))
                return 32;
            return 16;
        }
        return 8;
    }
    // Never emit input; all states other than empty remain unacceptable for release.
    public static async Task<string> Classify(TextReader reader, HubStderrObservation observation = null, int expectedAppPid = 0) {
        char[] b = new char[256];
        var line = new StringBuilder(256);
        int total = 0, kinds = 0, lineCount = 0;
        bool nodeAppPid = false;
        void Record(string value) {
            lineCount++;
            observation?.ObserveLineEnvelope(value);
            if (lineCount == 1 && expectedAppPid > 0) {
                var match = NodeWarning.Match(value);
                nodeAppPid = match.Success && match.Groups[1].Value ==
                    expectedAppPid.ToString(System.Globalization.CultureInfo.InvariantCulture);
            } else if (lineCount != 2 || (value != NodeWarningHint && value != NodeDeprecationHint)) {
                nodeAppPid = false;
            }
            kinds |= Mark(value);
        }
        bool overflow = false;
        int n;
        while ((n = await reader.ReadAsync(b, 0, b.Length).ConfigureAwait(false)) != 0) {
            observation?.NoteRead();
            observation?.ObserveShape(b,n);
            if (overflow || n > 16384 - total) { overflow = true; continue; }
            total += n;
            for (int i = 0; i < n; i++) {
                if (b[i] == '\n') {
                    if (line.Length > 0 && line[line.Length - 1] == '\r') line.Length--;
                    Record(line.ToString());
                    line.Clear();
                } else if (line.Length >= 1024) { overflow = true; break; }
                else line.Append(b[i]);
            }
        }
        if (overflow) return "overflow";
        if (line.Length > 0) Record(line.ToString());
        if (nodeAppPid) return "node-warning-app-pid";
        switch (kinds) {
            case 0: return "empty";
            case 1: return "hub-cleanup-prefix";
            case 2: return "hub-setup-prefix";
            case 4: return "chromium-shaped";
            case 8: return "unknown";
            case 16: return "chromium-colon-shaped";
            case 32: return "chromium-sqlite-warning-site-shaped";
            default: return "mixed";
        }
    }
}
