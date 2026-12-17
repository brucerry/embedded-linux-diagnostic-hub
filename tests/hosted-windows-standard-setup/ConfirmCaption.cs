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
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent,WindowCallback callback,IntPtr unused);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window,StringBuilder name,int size);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr window,int id);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr window);
    static bool Own(IntPtr h,uint pid) {
        return h!=IntPtr.Zero && GetWindowThreadProcessId(h,out uint owner)!=0 && owner==pid;
    }
    static bool InnerCandidate(IntPtr d,IntPtr outer,uint pid) {
        var cls=new StringBuilder(32);
        if(!Own(d,pid)||GetParent(d)!=outer||!IsWindowVisible(d)||
           GetClassName(d,cls,cls.Capacity)!=6||cls.ToString()!="#32770")return false;
        var text=GetDlgItem(d,1006); var directory=GetDlgItem(d,1000); var label=GetDlgItem(d,1029);
        return Own(text,pid)&&Own(directory,pid)&&Own(label,pid)&&
           GetParent(text)==d&&GetParent(directory)==d&&GetParent(label)==d&&
           text!=directory&&text!=label&&directory!=label;
    }
    public static IntPtr FindInner(IntPtr retained,long created,IntPtr outer) {
        uint pid=GetProcessId(retained);
        if(!Live(retained,pid,created)||!Own(outer,pid))return IntPtr.Zero;
        var matches=new List<IntPtr>();
        uint count=0;
        EnumChildWindows(outer,(h,unused)=>{
            if(++count>256)return false;
            if(InnerCandidate(h,outer,pid))matches.Add(h);
            return true;
        },IntPtr.Zero);
        if(count>256||matches.Count>1)throw new InvalidOperationException("confirm-child-ambiguity");
        if(matches.Count==0)return IntPtr.Zero;
        return Live(retained,pid,created)&&Own(outer,pid)&&InnerCandidate(matches[0],outer,pid)?matches[0]:IntPtr.Zero;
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
