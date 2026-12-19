using System;
using System.Runtime.InteropServices;
using System.Windows.Automation;

// Test-only: caller owns and has independently verified retained child + unique inner #32770 dialog.
// Run inside the existing timed disposable-account child, on a UI Automation-compatible thread.
public static class HubConfirmTextWitness {
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr dialog,int id);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr window);
    [DllImport("kernel32.dll")] static extern uint GetProcessId(IntPtr file);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr process,uint timeout);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr p,out long created,out long exit,out long kern,out long user);
    static bool Own(IntPtr w,uint p) {
        uint owner;
        return w!=IntPtr.Zero&&GetWindowThreadProcessId(w,out owner)!=0&&owner==p;
    }
    static bool Live(IntPtr p,long ticks,uint expected) {
        long create,exit,kern,user;
        return p!=IntPtr.Zero&&expected!=0&&GetProcessId(p)==expected&&WaitForSingleObject(p,0)==258&&
            GetProcessTimes(p,out create,out exit,out kern,out user)&&create==ticks;
    }
    public static bool Observe(IntPtr retained,long ticks,IntPtr inner,string exactOwnedRoot) {
        if(retained==IntPtr.Zero||ticks<=0||String.IsNullOrEmpty(exactOwnedRoot)||exactOwnedRoot.Length>512) return false;
        uint pid=GetProcessId(retained);
        if(!Live(retained,ticks,pid)||!Own(inner,pid)) return false;
        IntPtr text=GetDlgItem(inner,1006), directory=GetDlgItem(inner,1000);
        if(text==directory||!Own(text,pid)||!Own(directory,pid)||GetParent(text)!=inner||GetParent(directory)!=inner) return false;
        var label=AutomationElement.FromHandle(text);
        var edit=AutomationElement.FromHandle(directory);
        object pattern;
        if(label==null||edit==null||!edit.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)||!(pattern is ValuePattern)) return false;
        string line=label.Current.Name;
        if(line==null||line.Length>1024) return false;
        string shown=((ValuePattern)pattern).Current.Value;
        string expected="Remove the owned Diagnostic Hub application from "+exactOwnedRoot+"?\n\n"+
            "Settings and reports will be retained. Close that installation first.";
        return String.Equals(shown,exactOwnedRoot,StringComparison.Ordinal)&&
            String.Equals(line.Replace("\r\n","\n"),expected,StringComparison.Ordinal)&&
            Live(retained,ticks,pid)&&Own(inner,pid)&&Own(text,pid)&&Own(directory,pid)&&
            GetParent(text)==inner&&GetParent(directory)==inner&&GetDlgItem(inner,1006)==text&&GetDlgItem(inner,1000)==directory;
    }
}
