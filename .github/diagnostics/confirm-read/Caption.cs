using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

// Test-only: a matched caption is NOT a confirmed uninstall wizard page.
public static class HubReadOnlyUninstallWindow {
    delegate bool WindowCallback(IntPtr h,IntPtr unused);
    [DllImport("user32.dll",SetLastError=true)] static extern bool EnumWindows(WindowCallback callback,IntPtr unused);
    [DllImport("user32.dll",SetLastError=true)] static extern uint GetWindowThreadProcessId(IntPtr h,out uint process);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder b,int maximum);
    [DllImport("kernel32.dll")] static extern uint GetProcessId(IntPtr handle);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessTimes(IntPtr handle,out long creation,out long exit,out long kernel,out long user);
    static bool Live(IntPtr h,uint pid,long created) {
        long actual,exit,kernel,user;
        return h!=IntPtr.Zero&&pid!=0&&created>0&&GetProcessId(h)==pid&&
            WaitForSingleObject(h,0)==258&&GetProcessTimes(h,out actual,out exit,out kernel,out user)&&actual==created;
    }
    static bool Candidate(IntPtr hwnd,uint pid,string fixedCaption) {
        uint owner;
        if(GetWindowThreadProcessId(hwnd,out owner)==0||owner!=pid||!IsWindowVisible(hwnd)||!IsWindowEnabled(hwnd)) return false;
        var b=new StringBuilder(256);
        int n=GetWindowText(hwnd,b,b.Capacity);
        uint again;
        return n>0&&n<255&&String.Equals(b.ToString(),fixedCaption,StringComparison.Ordinal)&&
            GetWindowThreadProcessId(hwnd,out again)!=0&&again==pid;
    }
    public static IntPtr Find(IntPtr retainedPidHandle,long created,string fixedCaption) {
        if(fixedCaption==null||fixedCaption.Length<3||fixedCaption.Length>120||
            !fixedCaption.StartsWith("Diagnostic Hub",StringComparison.Ordinal)||
            !fixedCaption.EndsWith("Uninstall",StringComparison.Ordinal)) throw new InvalidOperationException("unreviewed-caption");
        uint pid=GetProcessId(retainedPidHandle);
        if(!Live(retainedPidHandle,pid,created)) throw new InvalidOperationException("owned-process-unavailable");
        var matches=new List<IntPtr>();
        if(!EnumWindows((hwnd,unused)=>{
            if(Candidate(hwnd,pid,fixedCaption)) matches.Add(hwnd);
            return true;
        },IntPtr.Zero)) throw new InvalidOperationException("caption-enumeration-failed");
        if(!Live(retainedPidHandle,pid,created)) throw new InvalidOperationException("owned-process-changed");
        if(matches.Count>1) throw new InvalidOperationException("owned-caption-ambiguous");
        if(matches.Count==0) return IntPtr.Zero;
        if(!Candidate(matches[0],pid,fixedCaption)||!Live(retainedPidHandle,pid,created)) throw new InvalidOperationException("owned-window-changed");
        return matches[0];
    }
}
