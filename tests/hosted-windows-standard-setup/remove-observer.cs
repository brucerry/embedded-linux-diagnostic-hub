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
}
