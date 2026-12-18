using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

// Test-only: a matched caption is NOT a confirmed uninstall wizard page.
public static class HubReadOnlyUninstallWindow {
    public const string StandardConfirmationCaption="Diagnostic Hub 0.6.0 Uninstall: Confirmation";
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
    public static uint ClassifyDiagnosticSurface(bool visible,bool enabled,bool dialog,string title) {
        uint flags=1;
        if(visible)flags|=2;
        if(enabled)flags|=4;
        if(dialog)flags|=8;
        if(String.Equals(title,StandardConfirmationCaption,StringComparison.Ordinal))flags|=16;
        else if(String.Equals(title,"Diagnostic Hub Setup 0.6.0",StringComparison.Ordinal))flags|=32;
        else if(!String.IsNullOrEmpty(title))flags|=64;
        else flags|=128;
        if(visible&&enabled&&dialog){
            if((flags&16u)!=0)flags|=256u;
            else if((flags&32u)!=0)flags|=512u;
            else flags|=1024u;
        }
        return flags;
    }
    public static uint DiagnosticDialogShape(bool exactTitle,bool modalOwner,bool validInner,
        bool ok,bool cancel,bool back,bool label) {
        uint flags=1;
        if(exactTitle)flags|=2;
        if(modalOwner)flags|=4;
        if(validInner)flags|=8;
        if(ok&&cancel&&back)flags|=16;
        if(ok&&!cancel&&!back&&label)flags|=32;
        if(validInner&&ok&&cancel&&back&&!modalOwner)flags|=64;
        return flags;
    }
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window,uint command);
    public static uint ObserveOwnedDialogShape(IntPtr retained,long created) {
        if(!OperatingSystem.IsWindows())return 128u;
        uint pid=GetProcessId(retained),aggregate=0,count=0,matched=0;
        if(!Live(retained,pid,created))return 128u;
        if(!EnumWindows((hwnd,unused)=>{
            if(++count>4096)return false;
            if(!Own(hwnd,pid)||!IsWindowVisible(hwnd)||!IsWindowEnabled(hwnd))return true;
            var cls=new StringBuilder(32);
            if(GetClassName(hwnd,cls,cls.Capacity)!=6||cls.ToString()!="#32770")return true;
            if(++matched>16)return false;
            var owner=GetWindow(hwnd,4); // GW_OWNER, not parent injection.
            bool exact=Candidate(hwnd,pid,StandardConfirmationCaption);
            bool inpage=false;
            try { inpage=FindInner(retained,created,hwnd)!=IntPtr.Zero; }
            catch(InvalidOperationException) { aggregate|=128u; }
            bool id1=Own(GetDlgItem(hwnd,1),pid),id2=Own(GetDlgItem(hwnd,2),pid);
            bool back=Own(GetDlgItem(hwnd,3),pid),staticLabel=Own(GetDlgItem(hwnd,-1),pid);
            if(Own(hwnd,pid)&&Live(retained,pid,created))
                aggregate|=DiagnosticDialogShape(exact,Own(owner,pid),inpage,id1,id2,back,staticLabel);
            return true;
        },IntPtr.Zero)||!Live(retained,pid,created))return 128u;
        return aggregate|256u;
    }
    // Diagnostics only. Never supply or change the existing action-admission handle.
    public static uint ClassifyOwnedSurfaces(IntPtr handle,long created) {
        if(!OperatingSystem.IsWindows())return 2048u;
        uint pid=GetProcessId(handle), aggregate=0, scanned=0, matches=0;
        if(!Live(handle,pid,created))return 2048u;
        if(!EnumWindows((hwnd,unused)=>{
            if(++scanned>4096)return false;
            if(!Own(hwnd,pid))return true;
            if(++matches>32)return false;
            var cls=new StringBuilder(32);var caption=new StringBuilder(256);
            bool dialog=GetClassName(hwnd,cls,cls.Capacity)==6&&cls.ToString()=="#32770";
            int chars=GetWindowText(hwnd,caption,caption.Capacity);
            if(Own(hwnd,pid))
                aggregate|=ClassifyDiagnosticSurface(IsWindowVisible(hwnd),IsWindowEnabled(hwnd),dialog,
                   chars>0?caption.ToString():null);
            return true;
        },IntPtr.Zero)||!Live(handle,pid,created))return 2048u;
        return aggregate|4096u;
    }
    // Read-only classification for a verified process. Never use for action admission.
    public static IntPtr FindOwnedWizardForReadOnlyContent(IntPtr retained,long created) {
        if(!OperatingSystem.IsWindows())return IntPtr.Zero;
        uint pid=GetProcessId(retained);
        if(!Live(retained,pid,created))return IntPtr.Zero;
        var matches=new List<IntPtr>();
        uint windows=0;
        bool Shape(IntPtr hwnd){
            var cls=new StringBuilder(32);
            if(!Own(hwnd,pid)||!IsWindowVisible(hwnd)||!IsWindowEnabled(hwnd)||
               GetClassName(hwnd,cls,cls.Capacity)!=6||cls.ToString()!="#32770"||
               GetWindow(hwnd,4)!=IntPtr.Zero) return false;
            foreach(int id in new[]{1,2,3}) {
                var button=GetDlgItem(hwnd,id);var type=new StringBuilder(32);
                if(!Own(button,pid)||GetParent(button)!=hwnd||
                   GetClassName(button,type,type.Capacity)!=6||type.ToString()!="Button")return false;
            }
            return FindInner(retained,created,hwnd)!=IntPtr.Zero;
        }
        if(!EnumWindows((hwnd,unused)=>{
            if(++windows>4096)return false;
            if(Shape(hwnd))matches.Add(hwnd);
            return matches.Count<2;
        },IntPtr.Zero)||matches.Count!=1||!Live(retained,pid,created))return IntPtr.Zero;
        return Shape(matches[0])&&Live(retained,pid,created)?matches[0]:IntPtr.Zero;
    }
    public static IntPtr Find(IntPtr retainedPidHandle,long created,string fixedCaption) {
        if(fixedCaption==null||fixedCaption.Length<3||fixedCaption.Length>120||
            !fixedCaption.StartsWith("Diagnostic Hub",StringComparison.Ordinal)||
            (!fixedCaption.EndsWith("Uninstall",StringComparison.Ordinal)&&fixedCaption!=StandardConfirmationCaption)) throw new InvalidOperationException("unreviewed-caption");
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
