using System;
using System.Diagnostics;

public static class HubOwnedInertFixture {
    public static int Main(string[] args) {
        if (args.Length == 1 && args[0] == "--child") return 0;
        if (args.Length != 1 || args[0] != "--parent") return 2;
        using (var self = Process.GetCurrentProcess())
        using (var child = Process.Start(new ProcessStartInfo {
            FileName = self.MainModule.FileName,
            Arguments = "--child",
            UseShellExecute = false,
            CreateNoWindow = true
        })) {
            if (child == null || !child.WaitForExit(8000)) return 3;
            return child.ExitCode;
        }
    }
}
