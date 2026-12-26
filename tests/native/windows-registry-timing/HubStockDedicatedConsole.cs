// Dormant dedicated console entrypoint. Compile-only.
// No PowerShell, callbacks, file, process, or native calls.
using System;
public static class HubStockDedicatedConsole {
 static readonly bool DedicatedConsoleOwnerApproved=false;
 public static int Main(string[] args){
  if(!DedicatedConsoleOwnerApproved)return 2;
  throw new InvalidOperationException("Dedicated controller runtime/source/outer custody admission unimplemented.");
 }
}
