using System;
using System.Text;
using System.Runtime.InteropServices;

// Hosted disposable-account fixture only. This uses the ordinary wizard button.
// The caller still must bind the protected run, process image, standard token, and tree.
public sealed class HubHostedNormalConfirm {
    private int attempted;
    [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr dialog,int id);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window,StringBuilder s,int max);
    [DllImport("user32.dll",EntryPoint="SendMessageTimeoutW",ExactSpelling=true,CharSet=CharSet.Unicode)] private static extern IntPtr Read(IntPtr window,uint message,UIntPtr wParam,StringBuilder lParam,uint flags,uint timeout,out UIntPtr value);
    [DllImport("user32.dll",SetLastError=true)] private static extern bool PostMessage(IntPtr window,uint message,IntPtr wParam,IntPtr lParam);
    [DllImport("kernel32.dll")] private static extern uint GetProcessId(IntPtr process);
    private static bool OwnedButton(IntPtr outer,IntPtr button,uint pid) {
        var type=new StringBuilder(32);
        return button!=IntPtr.Zero&&GetParent(button)==outer&&IsWindowVisible(button)&&IsWindowEnabled(button)&&
            GetWindowThreadProcessId(button,out uint observed)!=0&&observed==pid&&
            GetClassName(button,type,type.Capacity)==6&&type.ToString()=="Button";
    }
    private static string ButtonText(IntPtr button) {
        var value=new StringBuilder(64);
        IntPtr ok=Read(button,0x000d,(UIntPtr)value.Capacity,value,2,150,out UIntPtr copied);
        string raw=value.ToString();
        ulong length=copied.ToUInt64();
        return ok==IntPtr.Zero||length==0||length>=(ulong)value.Capacity-1||length!=(ulong)raw.Length ? "" : raw.Replace("&","");
    }
    public bool ClickReviewedUninstall(IntPtr retained,long started,
        string exactOwnedRoot,Func<IntPtr,long,IntPtr,string,bool> confirmText,
        Func<bool> exactHostedIdentity) {
        if(!OperatingSystem.IsWindows()||System.Threading.Volatile.Read(ref attempted)!=0||retained==IntPtr.Zero||started<=0||
           string.IsNullOrWhiteSpace(exactOwnedRoot)||exactOwnedRoot.Length>240||
           confirmText==null||exactHostedIdentity==null||!exactHostedIdentity()) return false;
        uint pid=GetProcessId(retained);
        IntPtr outer=HubReadOnlyUninstallWindow.FindOwnedWizardForReadOnlyContent(retained,started);
        if(outer==IntPtr.Zero||pid==0) return false;
        IntPtr inner=HubReadOnlyUninstallWindow.FindInner(retained,started,outer);
        IntPtr button=GetDlgItem(outer,1);
        if(inner==IntPtr.Zero||!OwnedButton(outer,button,pid)||ButtonText(button)!="Uninstall"||
           !confirmText(retained,started,inner,exactOwnedRoot)||!exactHostedIdentity()) return false;
        if(HubReadOnlyUninstallWindow.FindOwnedWizardForReadOnlyContent(retained,started)!=outer||
           HubReadOnlyUninstallWindow.FindInner(retained,started,outer)!=inner||
           GetDlgItem(outer,1)!=button||!OwnedButton(outer,button,pid)||ButtonText(button)!="Uninstall") return false;
        // This latch is set before posting. A false return must never be retried.
        if(!exactHostedIdentity()||System.Threading.Interlocked.CompareExchange(ref attempted,1,0)!=0)return false;
        return PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero);
    }
}
