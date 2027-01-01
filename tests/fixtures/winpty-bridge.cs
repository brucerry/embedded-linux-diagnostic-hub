// Supplemental, test-only transport between the loopback SSH fixture's stdio
// and the Bash console supplied by Git for Windows. No product code imports this.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

public static class HubWinptyFixture
{
    const string Dll = @"C:\Program Files\Git\usr\bin\winpty.dll";
    const string Shell = @"C:\Program Files\Git\usr\bin\bash.exe";
    const CallingConvention C = CallingConvention.Cdecl;
    [DllImport(Dll, CallingConvention=C)] static extern IntPtr winpty_config_new(ulong flags, out IntPtr error);
    [DllImport(Dll, CallingConvention=C)] static extern void winpty_config_free(IntPtr config);
    [DllImport(Dll, CallingConvention=C)] static extern void winpty_config_set_initial_size(IntPtr config, int cols, int rows);
    [DllImport(Dll, CallingConvention=C)] static extern void winpty_config_set_agent_timeout(IntPtr config, uint ms);
    [DllImport(Dll, CallingConvention=C)] static extern IntPtr winpty_open(IntPtr config, out IntPtr error);
    [DllImport(Dll, CallingConvention=C)] static extern IntPtr winpty_agent_process(IntPtr winpty);
    [DllImport(Dll, CallingConvention=C)] static extern IntPtr winpty_conin_name(IntPtr winpty);
    [DllImport(Dll, CallingConvention=C)] static extern IntPtr winpty_conout_name(IntPtr winpty);
    [DllImport(Dll, CallingConvention=C)] static extern void winpty_free(IntPtr winpty);
    [DllImport(Dll, CallingConvention=C, CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern IntPtr winpty_spawn_config_new(ulong flags, string application, string command,
                                                string cwd, IntPtr environment, out IntPtr error);
    [DllImport(Dll, CallingConvention=C)] static extern void winpty_spawn_config_free(IntPtr spawn);
    [DllImport(Dll, CallingConvention=C)]
    static extern bool winpty_spawn(IntPtr winpty, IntPtr spawn, out IntPtr child, IntPtr thread,
                                    out uint createProcessError, out IntPtr error);
    [DllImport(Dll, CallingConvention=C)] static extern void winpty_error_free(IntPtr error);
    [DllImport(Dll, CallingConvention=C)] static extern uint winpty_error_code(IntPtr error);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static void Require(bool success, IntPtr error, string operation)
    {
        if (success) return;
        uint code = error == IntPtr.Zero ? 0 : winpty_error_code(error);
        if (error != IntPtr.Zero) winpty_error_free(error);
        throw new IOException(operation + " failed with code " + code);
    }
    static NamedPipeClientStream Connect(IntPtr address, PipeDirection direction)
    {
        const string prefix = @"\\.\pipe\";
        string path = Marshal.PtrToStringUni(address);
        if (String.IsNullOrEmpty(path) || !path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            throw new IOException("Local WinPTY pipe expected");
        var pipe = new NamedPipeClientStream(".", path.Substring(prefix.Length), direction);
        try { pipe.Connect(1800); return pipe; }
        catch { pipe.Dispose(); throw; }
    }
    static long Pump(Stream from, Stream to)
    {
        long total = 0;
        byte[] block = new byte[4096];
        for (;;)
        {
            int bytes = from.Read(block, 0, block.Length);
            if (bytes == 0) return total;
            to.Write(block, 0, bytes);
            to.Flush();
            total += bytes;
        }
    }

    public static int Run(string command, string directory, int deadlineMs)
    {
        if (command != "\"C:/Program Files/Git/usr/bin/bash.exe\" --noprofile -i" ||
            deadlineMs != 15000 ||
            !String.Equals(Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\'), Path.GetDirectoryName(Path.GetFullPath(directory)), StringComparison.OrdinalIgnoreCase) ||
            !Path.GetFileName(directory).StartsWith("hub-real-pty-", StringComparison.Ordinal) ||
            !File.Exists(Path.Combine(directory, ".bashrc")))
            throw new InvalidOperationException("Only the isolated Windows fixture is supported");

        var clock = Stopwatch.StartNew();
        IntPtr error, config = IntPtr.Zero, wp = IntPtr.Zero, spawn = IntPtr.Zero, process = IntPtr.Zero;
        try
        {
            config = winpty_config_new(0, out error);
            Require(config != IntPtr.Zero, error, "config");
            winpty_config_set_agent_timeout(config, 3000);
            winpty_config_set_initial_size(config, 120, 40);
            wp = winpty_open(config, out error);
            Require(wp != IntPtr.Zero, error, "open");
            IntPtr agent = winpty_agent_process(wp);
            using (var input = Connect(winpty_conin_name(wp), PipeDirection.Out))
            using (var output = Connect(winpty_conout_name(wp), PipeDirection.In))
            {
                // Auto-shutdown after process exit, then exit the agent after draining its pipes.
                spawn = winpty_spawn_config_new(1UL | 2UL, Shell, command, directory, IntPtr.Zero, out error);
                Require(spawn != IntPtr.Zero, error, "spawn config");
                uint createError;
                bool created = winpty_spawn(wp, spawn, out process, IntPtr.Zero, out createError, out error);
                Require(created, error, "spawn " + createError);
                Task<long> streamOut = Task.Factory.StartNew(
                    () => Pump(output, Console.OpenStandardOutput()), TaskCreationOptions.LongRunning);
                Task<long> streamIn = Task.Factory.StartNew(() => {
                    long total = Pump(Console.OpenStandardInput(), input);
                    // Deliver terminal EOF only after the SSH client has closed its real input.
                    input.WriteByte(4);
                    input.Flush();
                    return total;
                }, TaskCreationOptions.LongRunning);
                Func<int> remain = () => Math.Max(0, deadlineMs - (int)clock.ElapsedMilliseconds);
                if (!Task.WaitAll(new Task[] { streamIn, streamOut }, remain()))
                    throw new TimeoutException("Timed out waiting for pipe EOF");
                uint exit;
                if (WaitForSingleObject(process, (uint)remain()) != 0 ||
                    !GetExitCodeProcess(process, out exit) || exit != 0 ||
                    WaitForSingleObject(agent, (uint)remain()) != 0)
                    throw new IOException("Bash or agent did not exit successfully");
                if (streamIn.Result == 0 || streamOut.Result == 0)
                    throw new IOException("Missing terminal traffic");
                Console.Error.WriteLine("HUB_OS_PTY_CLOSE {\"inputBytes\":" + streamIn.Result +
                    ",\"outputBytes\":" + streamOut.Result + ",\"exitCode\":" + exit +
                    ",\"agentExited\":true,\"outputDrained\":true}");
                return 0;
            }
        }
        finally
        {
            if (process != IntPtr.Zero) CloseHandle(process);
            if (spawn != IntPtr.Zero) winpty_spawn_config_free(spawn);
            if (wp != IntPtr.Zero) winpty_free(wp);
            if (config != IntPtr.Zero) winpty_config_free(config);
        }
    }
}
