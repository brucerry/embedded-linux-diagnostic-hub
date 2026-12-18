using System;
using System.Text;
using System.Runtime.InteropServices;

// Hosted disposable-account fixture only. This uses the ordinary wizard button.
// The caller still must bind the protected run, process image, standard token, and tree.
public sealed class HubHostedNormalConfirm {
    private int attempted;
    public string Stage { get; private set; } = "not-entered";
    [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr dialog,int id);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window,StringBuilder s,int max);
    [DllImport("user32.dll",EntryPoint="SendMessageTimeoutW")] private static extern IntPtr Read(IntPtr window,uint message,UIntPtr wParam,StringBuilder lParam,uint flags,uint timeout,out UIntPtr value);
    [DllImport("kernel32.dll")] private static extern uint GetProcessId(IntPtr process);
    private static bool OwnedButton(IntPtr outer,IntPtr button,uint pid) {
        var type=new StringBuilder(32);
        return button!=IntPtr.Zero&&GetParent(button)==outer&&IsWindowVisible(button)&&IsWindowEnabled(button)&&
            GetWindowThreadProcessId(button,out uint observed)!=0&&observed==pid&&
            GetClassName(button,type,type.Capacity)==6&&type.ToString()=="Button";
    }
    public static string ClassifyCaption(bool transported,ulong count,string raw) {
        if(!transported) return "caption-transport-refused";
        if(count==0) return "caption-empty";
        if(raw==null||count>=63||count!=(ulong)raw.Length) return "caption-boundary";
        string value=raw.Replace("&","");
        if(value=="Uninstall") return "caption-exact";
        if(value=="Remove") return "caption-known-remove";
        if(value=="Next"||value=="Next >") return "caption-known-next";
        if(value=="Cancel"||value=="Close"||value=="Finish") return "caption-known-non-remove";
        return "caption-other";
    }
    private static string ButtonTextWitness(IntPtr button) {
        var value=new StringBuilder(64);
        bool transported=Read(button,0x000d,(UIntPtr)value.Capacity,value,2,150,out UIntPtr copied)!=IntPtr.Zero;
        return ClassifyCaption(transported,copied.ToUInt64(),value.ToString());
    }
    public bool ClickReviewedUninstall(IntPtr retained,long started,
        string exactOwnedRoot,Func<IntPtr,long,IntPtr,string,bool> confirmText,
        Func<bool> exactHostedIdentity) {
        Stage = "scope";
        if(!OperatingSystem.IsWindows()||System.Threading.Volatile.Read(ref attempted)!=0||retained==IntPtr.Zero||started<=0||
           string.IsNullOrWhiteSpace(exactOwnedRoot)||exactOwnedRoot.Length>240||
           confirmText==null||exactHostedIdentity==null||!exactHostedIdentity()) return false;
        Stage = "wizard";
        uint pid=GetProcessId(retained);
        IntPtr outer=HubReadOnlyUninstallWindow.FindOwnedWizardForReadOnlyContent(retained,started);
        if(outer==IntPtr.Zero||pid==0) return false;
        IntPtr inner=HubReadOnlyUninstallWindow.FindInner(retained,started,outer);
        IntPtr button=GetDlgItem(outer,1);
        Stage = "inner";
        if(inner==IntPtr.Zero) return false;
        Stage = "button-identity";
        if(!OwnedButton(outer,button,pid)) return false;
        Stage = "button-label";
        Stage = ButtonTextWitness(button);
        if(Stage!="caption-exact") return false;
        Stage = "page-text";
        if(!confirmText(retained,started,inner,exactOwnedRoot)) return false;
        Stage = "scope-recheck";
        if(!exactHostedIdentity()) return false;
        Stage = "wizard-recheck";
        if(HubReadOnlyUninstallWindow.FindOwnedWizardForReadOnlyContent(retained,started)!=outer||
           HubReadOnlyUninstallWindow.FindInner(retained,started,outer)!=inner||
           GetDlgItem(outer,1)!=button||!OwnedButton(outer,button,pid)||ButtonTextWitness(button)!="caption-exact") return false;
        // This latch is set before posting. A false return must never be retried.
        Stage = "latch";
        if(!exactHostedIdentity()||System.Threading.Interlocked.CompareExchange(ref attempted,1,0)!=0)return false;
        Stage = "ready-no-click";
        return false;
    }
}
