using System;
using System.Runtime.InteropServices;
using System.Text;
public static class HubRemoveObserver {
    private delegate bool Visit(IntPtr h,IntPtr p);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr p,Visit cb,IntPtr arg);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr w,int i);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h,StringBuilder s,int count);
    [DllImport("user32.dll",CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW")]
    private static extern IntPtr ReadText(IntPtr h,uint msg,UIntPtr count,StringBuilder data,uint flags,uint ms,out UIntPtr returned);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visit cb, IntPtr arg);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW")]
    private static extern IntPtr BoundedSend(IntPtr h,uint msg,UIntPtr w,IntPtr l,uint flags,uint ms,out UIntPtr r);
    private static bool Owned(IntPtr h,int pid) {
        return h!=IntPtr.Zero&&pid>0&&GetWindowThreadProcessId(h,out uint p)!=0&&p==(uint)pid;
    }
    private static string Class(IntPtr h) {
        var s=new StringBuilder(64);return GetClassName(h,s,s.Capacity)>0?s.ToString():"";
    }
    private static string Text(IntPtr h) {
        var s=new StringBuilder(1024);
        if(ReadText(h,13,(UIntPtr)s.Capacity,s,2,150,out UIntPtr n)==IntPtr.Zero||n.ToUInt64()>=1023)return "";
        return s.ToString();
    }
    public static bool ConfirmationText(string text,string root) {
        if(String.IsNullOrEmpty(root)||root.IndexOfAny(new[]{'\n','\r','\t','?'})>=0||text==null)return false;
        var expected="Remove the owned Diagnostic Hub application from "+root+"?\n\nSettings and reports will be retained. Close that installation first.";
        return String.Equals(text.Replace("\r\n","\n"),expected,StringComparison.Ordinal);
    }
    // Caller must first bind pid to the launched standard-token uninstaller or a proven descendant.
    // This probe does not post input or kill processes.
    public static bool ConfirmReady(IntPtr w,int pid,string root) {
        if(!Owned(w,pid)||!IsWindowVisible(w)||!IsWindowEnabled(w)||Class(w)!="#32770")return false;
        var b=GetDlgItem(w,1);
        if(!Owned(b,pid)||!IsWindowVisible(b)||!IsWindowEnabled(b)||Class(b)!="Button"||Text(b).Replace("&","")!="Uninstall")return false;
        int exact=0;
        EnumChildWindows(w,(c,q)=>{
            if(Owned(c,pid)&&IsWindowVisible(c)&&Class(c)=="Static"&&ConfirmationText(Text(c),root))exact++;
            return exact<2;
        },IntPtr.Zero);
        return exact==1&&Owned(w,pid)&&GetDlgItem(w,1)==b&&Owned(b,pid)&&IsWindowEnabled(b);
    }

    // Process and image identity remain the caller's responsibility. The diagnostic
    // may only close an exact confirmation, never confirm or kill an uninstaller.
    public static IntPtr FindUniqueConfirmation(int pid,string root) {
        var selected=IntPtr.Zero;
        int n=0;
        EnumWindows((h,arg)=>{
            if(ConfirmReady(h,pid,root)) {
                n++;
                selected=h;
            }
            return n<2;
        },IntPtr.Zero);
        return n==1?selected:IntPtr.Zero;
    }
    public static bool CancelBoundConfirmation(IntPtr w,int pid,string root) {
        if(w==IntPtr.Zero||FindUniqueConfirmation(pid,root)!=w)return false;
        var b=GetDlgItem(w,2);
        if(!Owned(b,pid)||!IsWindowVisible(b)||!IsWindowEnabled(b)||
           Class(b)!="Button"||Text(b).Replace("&","")!="Cancel")return false;
        if(!ConfirmReady(w,pid,root)||GetDlgItem(w,2)!=b||!Owned(b,pid)||!IsWindowEnabled(b))return false;
        return BoundedSend(b,0xf5,UIntPtr.Zero,IntPtr.Zero,2,1500,out UIntPtr ignored)!=IntPtr.Zero;
    }

    [DllImport("user32.dll",EntryPoint="GetPropW",CharSet=CharSet.Unicode)]
    private static extern IntPtr GetProp(IntPtr h,string name);
    [DllImport("user32.dll",EntryPoint="SetPropW",CharSet=CharSet.Unicode)]
    private static extern bool SetProp(IntPtr h,string name,IntPtr value);
    [DllImport("user32.dll",EntryPoint="PostMessageW")]
    private static extern bool PostMessage(IntPtr h,uint message,UIntPtr w,IntPtr l);
    private const string Intent="DiagnosticHub.CI.NormalRemovalOnce.v1";

    public static bool ExactLabels(string observedHeading,string observedBody,string expectedHeading,string expectedBody) {
        if (String.IsNullOrEmpty(expectedHeading)||String.IsNullOrEmpty(expectedBody)||
            expectedHeading.Length>240||expectedBody.Length>768||observedHeading==null||observedBody==null||
            expectedHeading.IndexOfAny(new[]{'\r','\n','\0'})>=0||expectedBody.Contains("\0"))
            return false;
        return String.Equals(observedHeading,expectedHeading,StringComparison.Ordinal) &&
            String.Equals(observedBody.Replace("\r\n","\n"),expectedBody.Replace("\r\n","\n"),StringComparison.Ordinal);
    }
    // Required before either action: fresh held process identity from the
    // disposable runner controller. It also validates original/child bytes
    // and closes the read lock on the original before allowing confirmation.
    public static bool ConfirmOwnedRemovalOnce(IntPtr w,int pid,string root) {
        if(w==IntPtr.Zero||FindUniqueConfirmation(pid,root)!=w||GetProp(w,Intent)!=IntPtr.Zero)return false;
        var b=GetDlgItem(w,1);
        if(!Owned(b,pid)||!IsWindowEnabled(b)||Class(b)!="Button"||Text(b).Replace("&","")!="Uninstall")return false;
        if(!SetProp(w,Intent,new IntPtr(1))||GetProp(w,Intent)!=new IntPtr(1))return false;
        if(!ConfirmReady(w,pid,root)||GetDlgItem(w,1)!=b||!Owned(b,pid))return false;
        // Don't clear the marker or retry if a post was ambiguous.
        return PostMessage(b,0xf5,UIntPtr.Zero,IntPtr.Zero);
    }
    // Generated from the lock-selected NSIS 3.0.4.1 English MUI file,
    // expanding the exact frozen Setup Name and version.
    private const string FinishHeading = "Completing Diagnostic Hub 0.6.0 Uninstall";
    private const string FinishBody = "Diagnostic Hub 0.6.0 has been uninstalled from your computer.\n\nClick Finish to close Setup.";
    public static bool KnownExactFinish(string heading,string body) =>
        ExactLabels(heading,body,FinishHeading,FinishBody);
    public static bool FinishOwnedRemovalOnce(IntPtr w,int pid) {
        const string heading=FinishHeading, body=FinishBody;
        if(w==IntPtr.Zero||!Owned(w,pid)||Class(w)!="#32770"||!IsWindowVisible(w)||
           !IsWindowEnabled(w)||GetProp(w,Intent)!=new IntPtr(1)||String.IsNullOrEmpty(heading)||
           String.IsNullOrEmpty(body)||!ExactLabels(heading,body,heading,body))return false;
        int title=0,detail=0;
        EnumChildWindows(w,(child,ignored)=>{
            if(Owned(child,pid)&&Class(child)=="Static"&&IsWindowVisible(child)) {
                var text=Text(child);
                if(text==heading)title++;
                if(text.Replace("\r\n","\n")==body.Replace("\r\n","\n"))detail++;
            }
            return title<2&&detail<2;
        },IntPtr.Zero);
        var b=GetDlgItem(w,1);
        if(title!=1||detail!=1||!Owned(b,pid)||!IsWindowVisible(b)||!IsWindowEnabled(b)||
           Class(b)!="Button"||Text(b).Replace("&","")!="Finish"||!Owned(w,pid)||
           GetProp(w,Intent)!=new IntPtr(1))return false;
        if(!SetProp(w,Intent,new IntPtr(2))||GetProp(w,Intent)!=new IntPtr(2)||GetDlgItem(w,1)!=b||!Owned(b,pid))return false;
        return PostMessage(b,0xf5,UIntPtr.Zero,IntPtr.Zero);
    }
}
