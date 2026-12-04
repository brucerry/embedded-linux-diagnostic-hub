using System;
using System.Linq;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Threading;

public sealed class HubNamedPipeControl {
    [DllImport("kernel32.dll", ExactSpelling=true)]
    static extern uint GetCurrentThreadId();
    public int pid { get; private set; }
    public uint thread { get; private set; }
    public int bytes { get; private set; }
    public long start_ns { get; private set; }
    public long end_ns { get; private set; }
    public bool verified { get; private set; }

    static long Now() => checked((DateTime.UtcNow.Ticks-DateTime.UnixEpoch.Ticks)*100);
    public static HubNamedPipeControl Run() {
        var name="hub-known-writers-"+Guid.NewGuid().ToString("N");
        using var server=new NamedPipeServerStream(name, PipeDirection.In,1,
            PipeTransmissionMode.Byte,PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly,4096,4096);
        using var client=new NamedPipeClientStream(".",name,PipeDirection.Out,PipeOptions.None);
        using var stop=new CancellationTokenSource(TimeSpan.FromSeconds(4));
        var accepting=server.WaitForConnectionAsync(stop.Token);
        client.Connect(2000);
        accepting.GetAwaiter().GetResult();
        var data=Enumerable.Repeat((byte)0x6a,113).ToArray();
        var got=new byte[data.Length];
        var reading=server.ReadAsync(got,0,got.Length,stop.Token);
        var thread=RuntimeInformation.IsOSPlatform(OSPlatform.Windows)?GetCurrentThreadId():0;
        var start=Now();
        Thread.Sleep(32);
        client.Write(data,0,data.Length);
        Thread.Sleep(32);
        var end=Now();
        if(reading.GetAwaiter().GetResult()!=data.Length || !data.SequenceEqual(got))
            throw new InvalidOperationException("NAMED_PIPE_PAYLOAD_NOT_VERIFIED");
        return new HubNamedPipeControl {pid=Environment.ProcessId,thread=thread,bytes=data.Length,
            start_ns=start,end_ns=end,verified=true};
    }
}
