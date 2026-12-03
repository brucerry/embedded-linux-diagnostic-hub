using System;
using System.Runtime.InteropServices;
using System.Text;

public static class HubHostedInstall {
    private const string Title = "Diagnostic Hub Setup 0.6.0";
    private const string FinishHeading = "Completing Diagnostic Hub 0.6.0 Setup";
    private delegate bool Visitor(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll", SetLastError=true)]
    private static extern bool EnumWindows(Visitor visit, IntPtr param);
    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr hwnd, Visitor visit, IntPtr param);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    private static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hwnd, StringBuilder text, int n);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int n);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, UIntPtr wp,
        StringBuilder text, uint flags, uint ms, out UIntPtr result);
    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    [DllImport("user32.dll")]
    private static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
    [DllImport("user32.dll")]
    private static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll", SetLastError=true)]
    private static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wp, IntPtr lp);
    private static bool Owned(IntPtr hwnd, int pid) {
        return hwnd != IntPtr.Zero && IsWindowVisible(hwnd) &&
            GetWindowThreadProcessId(hwnd, out uint owner) != 0 && owner == (uint)pid;
    }
    private static string ClassOf(IntPtr hwnd) {
        var b = new StringBuilder(64);
        return GetClassName(hwnd, b, b.Capacity) == 0 ? "" : b.ToString();
    }
    private static string Caption(IntPtr hwnd) {
        var b = new StringBuilder(128);
        return GetWindowText(hwnd, b, b.Capacity) == 0 ? "" : b.ToString();
    }
    private static string ControlText(IntPtr hwnd) {
        var b = new StringBuilder(768);
        return SendMessageTimeout(hwnd, 0x000d, (UIntPtr)b.Capacity, b, 2, 150, out _) == IntPtr.Zero
            ? "" : b.ToString();
    }
    private static bool ContainsStatic(IntPtr parent, int pid, string text) {
        bool found = false;
        EnumChildWindows(parent, (child, context) => {
            if (Owned(child, pid) && ClassOf(child) == "Static" &&
                ControlText(child).IndexOf(text, StringComparison.OrdinalIgnoreCase) >= 0) {
                found = true;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }
    [DllImport("user32.dll")]
    private static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool SetProp(IntPtr hwnd, string key, IntPtr value);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr GetProp(IntPtr hwnd, string key);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr RemoveProp(IntPtr hwnd, string key);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", SetLastError=true)]
    private static extern IntPtr SendValue(IntPtr hwnd, uint msg, UIntPtr wp,
        IntPtr lp, uint flags, uint ms, out UIntPtr result);
    private const string Intent = "DiagnosticHub.SetupObserver.v1";

    // The pinned MUI2 Finish page appends a literal single space to the base
    // caption. Recognize that variant only while verifying the Finish page.
    public static bool ExpectedCaption(string caption, bool finish) {
        return String.Equals(caption,Title,StringComparison.Ordinal) ||
            (finish && String.Equals(caption,Title+" ",StringComparison.Ordinal));
    }
    public static IntPtr Find(int pid, bool finish = false) {
        IntPtr handle = IntPtr.Zero;
        bool duplicate = false;
        if (!EnumWindows((hwnd, ignored) => {
            if (Root(hwnd, pid,finish)) { duplicate |= handle != IntPtr.Zero; handle = hwnd; }
            return true;
        }, IntPtr.Zero) || duplicate) throw new InvalidOperationException("Nonunique Setup dialog");
        return handle;
    }
    private static bool Root(IntPtr hwnd, int pid, bool finish = false) {
        return Owned(hwnd,pid) && ClassOf(hwnd)=="#32770" && ExpectedCaption(Caption(hwnd),finish) &&
               GetWindow(hwnd,4)==IntPtr.Zero && IsWindowEnabled(hwnd);
    }
    private static IntPtr FindChild(IntPtr root,int pid,string cls,int id,string text) {
        IntPtr match=IntPtr.Zero; bool duplicate=false;
        EnumChildWindows(root,(hwnd,ignored)=>{
            if (Owned(hwnd,pid) && String.Equals(ClassOf(hwnd),cls,StringComparison.OrdinalIgnoreCase) &&
                (id<0 || GetDlgCtrlID(hwnd)==id) && ControlText(hwnd)==text) {
                duplicate |= match!=IntPtr.Zero; match=hwnd;
            }
            return true;
        },IntPtr.Zero);
        return duplicate ? IntPtr.Zero : match;
    }
    private static bool Checked(IntPtr hwnd, bool want) {
        return hwnd != IntPtr.Zero &&
               SendValue(hwnd,0x00f0,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr v) != IntPtr.Zero &&
               v.ToUInt64()==(want ? 1UL : 0UL);
    }
    private static string CheckState(IntPtr hwnd) {
        if (hwnd == IntPtr.Zero) return "missing";
        if (SendValue(hwnd,0x00f0,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr value) == IntPtr.Zero)
            return "unreadable";
        switch (value.ToUInt64()) {
            case 0: return "off";
            case 1: return "on";
            default: return "other";
        }
    }
    private static string ModalReason(IntPtr modal,int pid) {
        if (ContainsStatic(modal,pid,"Run setup as your ordinary user, without administrator elevation."))
            return "elevated-user";
        if (ContainsStatic(modal,pid,"Setup could not verify this operation."))
            return "worker-no-result";
        if (ContainsStatic(modal,pid,"Choose an ordinary folder within your user profile.") ||
            ContainsStatic(modal,pid,"Choose a short absolute local installation folder."))
            return "location-refused";
        if (ContainsStatic(modal,pid,"The setup package does not match its native version/platform.") ||
            ContainsStatic(modal,pid,"Package bytes failed verification:"))
            return "payload-refused";
        if (ContainsStatic(modal,pid,"A Diagnostic Hub process cannot be inspected"))
            return "process-inspection-refused";
        if (ContainsStatic(modal,pid,"Cannot attest setup process."))
            return "worker-identity-refused";
        if (ContainsStatic(modal,pid,"Another setup worker is using this installation."))
            return "worker-lock-refused";
        if (ContainsStatic(modal,pid,"Insufficient space for verified staging and recovery."))
            return "staging-space-refused";
        if (ContainsStatic(modal,pid,"Uninstaller must be the setup-owned embedded payload."))
            return "embedded-uninstaller-refused";
        if (ContainsStatic(modal,pid,"Another verified setup is using this location."))
            return "maintenance-lock-refused";
        if (ContainsStatic(modal,pid,"Review and confirm the selected setup operation."))
            return "consent-refused";
        if (ContainsStatic(modal,pid,"Choose a valid setup operation and location."))
            return "request-refused";
        return "unclassified";
    }
    // Read-only diagnostic. Never emit captions, paths, or raw worker text.
    public static string OptionsObservation(int pid, bool finish = false) {
        if (pid <= 0) return "invalid-pid";
        IntPtr root=IntPtr.Zero, modal=IntPtr.Zero;
        int roots=0, modals=0;
        if (!EnumWindows((hwnd, ignored) => {
            if (Owned(hwnd,pid) && ClassOf(hwnd)=="#32770" && ExpectedCaption(Caption(hwnd),finish) &&
                    GetWindow(hwnd,4)==IntPtr.Zero) { roots++; root=hwnd; }
            return true;
        }, IntPtr.Zero)) return "root-enumeration-failed";
        if (roots!=1) return roots==0 ? "root-missing" : "root-ambiguous";
        if (!EnumWindows((hwnd, ignored) => {
            if (Owned(hwnd,pid) && ClassOf(hwnd)=="#32770" &&
                    GetWindow(hwnd,4)==root) { modals++; modal=hwnd; }
            return true;
        }, IntPtr.Zero)) return "modal-enumeration-failed";
        if (modals!=0) return modals==1 ? "owned-modal:" + ModalReason(modal,pid) : "modal-ambiguous";
        if (!IsWindowEnabled(root)) return "root-disabled-without-modal";
        if (ContainsStatic(root,pid,"Choose an action")) {
            return "options:menu=" + CheckState(FindChild(root,pid,"Button",-1,"Create a Start menu shortcut (recommended)")) +
                ",desktop=" + CheckState(FindChild(root,pid,"Button",-1,"Create a desktop shortcut")) +
                ",launch=" + CheckState(FindChild(root,pid,"Button",-1,"Launch after install, update or repair"));
        }
        if (ContainsStatic(root,pid,"Choose an empty folder within your user profile")) return "location-still-visible";
        if (ContainsStatic(root,pid,"Install Diagnostic Hub") && FindChild(root,pid,"Static",61002,"Start menu: No    Desktop: No    Launch: No")!=IntPtr.Zero)
            return "review-still-visible";
        if (finish && FindChild(root,pid,"Static",-1,FinishHeading)!=IntPtr.Zero) return "finish-visible";
        if (finish) {
            var next = GetDlgItem(root,1);
            if (Owned(next,pid) && GetParent(next)==root && ClassOf(next)=="Button" &&
                ControlText(next).Replace("&","").Trim()=="Finish")
                return "finish-button-without-exact-heading";
        }
        if (ContainsStatic(root,pid,"Installing")) return "apply-visible";
        return "root-stage-unclassified";
    }
    public static int MenuOff(IntPtr w,int pid) {
        if (!Root(w,pid) || !ContainsStatic(w,pid,"Choose an action")) return 0;
        var menu=FindChild(w,pid,"Button",-1,"Create a Start menu shortcut (recommended)");
        if (Checked(menu,false)) return 1;
        return Checked(menu,true) && IsWindowEnabled(menu) &&
            PostMessage(menu,0x00f5,IntPtr.Zero,IntPtr.Zero) ? 2 : 0;
    }
    public static bool Ready(IntPtr w,int pid,string phase,string root) {
        if (!Root(w,pid,phase=="finish")) return false;
        switch (phase) {
            case "welcome": return ContainsStatic(w,pid,"Install Diagnostic Hub for your current user.");
            case "location": return ContainsStatic(w,pid,"Choose an empty folder within your user profile") &&
                                   FindChild(w,pid,"Edit",-1,root)!=IntPtr.Zero;
            case "options": return ContainsStatic(w,pid,"Choose an action") &&
                   Checked(FindChild(w,pid,"Button",-1,"Create a Start menu shortcut (recommended)"),false) &&
                   Checked(FindChild(w,pid,"Button",-1,"Create a desktop shortcut"),false) &&
                   Checked(FindChild(w,pid,"Button",-1,"Launch after install, update or repair"),false);
            case "review": return FindChild(w,pid,"Edit",61001,root)!=IntPtr.Zero &&
                   FindChild(w,pid,"Static",61002,"Start menu: No    Desktop: No    Launch: No")!=IntPtr.Zero &&
                   FindChild(w,pid,"Static",-1,"Install Diagnostic Hub")!=IntPtr.Zero;
            case "finish": return FindChild(w,pid,"Static",-1,FinishHeading)!=IntPtr.Zero &&
                   ContainsStatic(w,pid,"Application: "+root);
            default: return false;
        }
    }
    public static bool Advance(IntPtr w,int pid,string phase,string root) {
        if (!Ready(w,pid,phase,root) || Find(pid,phase=="finish")!=w) return false;
        string expected=phase=="review" ? "Install" : phase=="finish" ? "Finish" : "Next >";
        IntPtr button=GetDlgItem(w,1);
        if (!Owned(button,pid) || GetParent(button)!=w || ClassOf(button)!="Button" ||
            !IsWindowEnabled(button) || ControlText(button).Replace("&","").Trim()!=expected) return false;
        int value=phase=="review" ? 1 : phase=="finish" ? 2 : 0;
        IntPtr prior = value==2 ? (IntPtr)1 : IntPtr.Zero;
        if (value!=0) {
            if (GetProp(w,Intent)!=prior || !SetProp(w,Intent,(IntPtr)value) ||
                GetProp(w,Intent)!=(IntPtr)value) return false;
        }
        bool sent=PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero);
        if (!sent && value==1) RemoveProp(w,Intent);
        if (!sent && value==2) SetProp(w,Intent,prior);
        return sent;
    }
}
