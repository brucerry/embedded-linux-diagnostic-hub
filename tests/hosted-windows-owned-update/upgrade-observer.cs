using System;
using System.Runtime.InteropServices;
using System.Text;

public static class HubHostedInstall {
    private const string FinishHeading = "Completing Diagnostic Hub 0.6.0 Setup";
    private const string Title = "Diagnostic Hub Setup 0.6.0";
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

    public static IntPtr Find(int pid) {
        IntPtr handle = IntPtr.Zero;
        bool duplicate = false;
        if (!EnumWindows((hwnd, ignored) => {
            if (Root(hwnd, pid)) { duplicate |= handle != IntPtr.Zero; handle = hwnd; }
            return true;
        }, IntPtr.Zero) || duplicate) throw new InvalidOperationException("Nonunique Setup dialog");
        return handle;
    }
    private static bool Root(IntPtr hwnd, int pid) {
        return Owned(hwnd,pid) && ClassOf(hwnd)=="#32770" && Caption(hwnd)==Title &&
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
        if (ContainsStatic(modal,pid,"Installation state changed or that maintenance action is unavailable. Review again.") || ContainsStatic(modal,pid,"Reviewed installation changed while acquiring maintenance. Review again.")) return "review-token-refused";
        if (ContainsStatic(modal,pid,"Close this installation before setup; no process will be terminated.")) return "installed-copy-busy";
        if (ContainsStatic(modal,pid,"The app became active during setup. Close it and review again.")) return "became-active";
        if (ContainsStatic(modal,pid,"Confirm or recover the previous transaction first.")) return "initial-journal-refused";
        if (ContainsStatic(modal,pid,"Unexpected initial recovery material; preserve it.")) return "unexpected-initial-material";
        if (ContainsStatic(modal,pid,"Insufficient space for verified staging and recovery.")) return "space-refused";
        if (ContainsStatic(modal,pid,"Uninstaller must be the setup-owned embedded payload.")) return "uninstaller-refused";
        if (ContainsStatic(modal,pid,"Installation changed during verification.")) return "installed-identity-refused";
        if (ContainsStatic(modal,pid,"The empty destination changed during verification.")) return "destination-refused";
        if (ContainsStatic(modal,pid,"The user uninstall registration belongs to a different location.")) return "registration-refused";
        if (ContainsStatic(modal,pid,"Another setup worker is using this installation.")) return "worker-busy";
        return "unclassified";
    }
    // Read-only diagnostic. Never emit captions, paths, or raw worker text.
    public static string OptionsObservation(int pid) {
        if (pid <= 0) return "invalid-pid";
        IntPtr root=IntPtr.Zero, modal=IntPtr.Zero;
        int roots=0, modals=0;
        if (!EnumWindows((hwnd, ignored) => {
            if (Owned(hwnd,pid) && ClassOf(hwnd)=="#32770" && Caption(hwnd)==Title &&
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
        return "root-stage-unclassified";
    }
    // Describes only the already-owned installer, without sending any UI action or printing text.
    public static string FinishObservation(int pid, string installRoot) {
        string basic=OptionsObservation(pid);
        if (basic!="root-stage-unclassified") return basic.StartsWith("options:",StringComparison.Ordinal) ? "options" : basic;
        var root=Find(pid);
        if (root==IntPtr.Zero) return "root-missing";
        if (Ready(root,pid,"review",installRoot)) return "review-still-visible";
        bool finish=ContainsStatic(root,pid,FinishHeading);
        bool identity=ContainsStatic(root,pid,"Application: "+installRoot);
        if (finish && identity) return "finish-identity-visible";
        if (finish) return "finish-path-not-observed";
        if (identity) return "finish-heading-not-observed";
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
        if (!Root(w,pid)) return false;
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
            case "finish": return ContainsStatic(w,pid,FinishHeading) &&
                   ContainsStatic(w,pid,"Application: "+root);
            default: return false;
        }
    }
    // Diagnostic only. Normal maintenance UI is separate from the existing
    // installer test mode, which intentionally allows only Install.
    public static bool RepairReviewReady(IntPtr w,int pid,string root) {
        if (String.IsNullOrWhiteSpace(root) || !Root(w,pid) || Find(pid)!=w ||
            GetProp(w,Intent)!=IntPtr.Zero) return false;
        var button=GetDlgItem(w,1);
        return FindChild(w,pid,"Edit",61001,root)!=IntPtr.Zero &&
            FindChild(w,pid,"Static",61002,"Start menu: No    Desktop: No    Launch: No")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Repair application")!=IntPtr.Zero &&
            Owned(button,pid) && GetParent(button)==w && ClassOf(button)=="Button" &&
            IsWindowEnabled(button) && ControlText(button).Replace("&","").Trim()=="Repair";
    }
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet=CharSet.Unicode)]
    private static extern IntPtr SendString(IntPtr hwnd,uint msg,UIntPtr wp,string value,uint flags,uint ms,out UIntPtr result);

    public static bool SelectRepairOption(IntPtr w,int pid) {
        if (!Ready(w,pid,"options","") || Find(pid)!=w || GetProp(w,Intent)!=IntPtr.Zero)
            return false;
        IntPtr box=IntPtr.Zero; bool duplicate=false;
        if (!EnumChildWindows(w,(child,ignored)=>{
            if (Owned(child,pid) && ClassOf(child)=="ComboBox" && IsWindowEnabled(child)) {
                duplicate|=box!=IntPtr.Zero;
                box=child;
            }
            return true;
        },IntPtr.Zero) || duplicate || box==IntPtr.Zero) return false;
        if (SendValue(box,0x0146,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr count)==IntPtr.Zero ||
            count.ToUInt64()==0 || count.ToUInt64()>8) return false;
        if (SendString(box,0x0158,UIntPtr.MaxValue,"Repair application",2,150,out UIntPtr index)==IntPtr.Zero ||
            index.ToUInt64()>=count.ToUInt64()) return false;
        // Searching again from the observed index must wrap to the same
        // item. Never select between duplicate Repair entries.
        if (SendString(box,0x0158,index,"Repair application",2,150,out UIntPtr next)==IntPtr.Zero ||
            next!=index || !Owned(box,pid) || !Root(w,pid) || Find(pid)!=w) return false;
        // OptionsLeave explicitly reruns UpdateActionUI; only the displayed
        // selection is changed here. The separate Review page confirms intent.
        return SendValue(box,0x014e,index,IntPtr.Zero,2,150,out UIntPtr selected)!=IntPtr.Zero &&
            selected==index && SendValue(box,0x0147,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr current)!=IntPtr.Zero &&
            current==index && ControlText(box)=="Repair application";
    }
    private const string RepairIntent = "DiagnosticHub.RepairObserver.v1";
    public static bool AdvanceRepairReview(IntPtr w,int pid,string root) {
        if (!RepairReviewReady(w,pid,root) || GetProp(w,RepairIntent)!=IntPtr.Zero) return false;
        IntPtr button=GetDlgItem(w,1);
        if (!SetProp(w,RepairIntent,(IntPtr)1) || GetProp(w,RepairIntent)!=(IntPtr)1) return false;
        if (!RepairReviewReady(w,pid,root) || GetDlgItem(w,1)!=button ||
            !PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) {
            RemoveProp(w,RepairIntent);
            return false;
        }
        return true;
    }

    public static bool RepairFinishReady(IntPtr review,int pid,string root) {
        return Owned(review,pid) && ClassOf(review)=="#32770" &&
            GetWindow(review,4)==IntPtr.Zero && IsWindowEnabled(review) &&
            GetProp(review,Intent)==IntPtr.Zero && GetProp(review,RepairIntent)==(IntPtr)1 &&
            ContainsStatic(review,pid,FinishHeading) && ContainsStatic(review,pid,"Application: "+root);
    }
    public static bool AdvanceRepairFinish(IntPtr review,int pid,string root) {
        if (!RepairFinishReady(review,pid,root)) return false;
        IntPtr button=GetDlgItem(review,1);
        if (!Owned(button,pid) || GetParent(button)!=review || ClassOf(button)!="Button" ||
            !IsWindowEnabled(button) || ControlText(button).Replace("&","").Trim()!="Finish") return false;
        if (!SetProp(review,RepairIntent,(IntPtr)2)) return false;
        if (PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) return true;
        SetProp(review,RepairIntent,(IntPtr)1);
        return false;
    }
    private static bool BoundReviewRoot(IntPtr w,int pid) {
        return Owned(w,pid) && ClassOf(w)=="#32770" && GetWindow(w,4)==IntPtr.Zero &&
               IsWindowEnabled(w) && GetProp(w,Intent)==(IntPtr)1;
    }
    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hwnd);
    // These flags are witness-only. ReadyBoundFinish and AdvanceBoundFinish are unchanged.
    private static bool SameReviewRoot(IntPtr review,int pid) {
        return Owned(review,pid) && ClassOf(review)=="#32770" && GetWindow(review,4)==IntPtr.Zero &&
            GetProp(review,Intent)==(IntPtr)1;
    }

    // Observe a modal attached to the same Review dialog, even if its caption has
    // changed or it is disabled. Never send a command or return dialog text.
    public static string BoundFinishModal(IntPtr review,int pid) {
        if (!SameReviewRoot(review,pid)) return "root-not-bound";
        bool enabled=IsWindowEnabled(review);
        IntPtr match=IntPtr.Zero;
        int count=0;
        if (!EnumWindows((window,ignored)=>{
            if (Owned(window,pid) && ClassOf(window)=="#32770" && GetWindow(window,4)==review) {
                match=window;
                if (++count==2) return false;
            }
            return true;
        },IntPtr.Zero) && count!=2) return "enumeration-failed";
        if (!SameReviewRoot(review,pid) || IsWindowEnabled(review)!=enabled) return "changed";
        if (count>1) return "multiple";
        if (count==0) return enabled ? "enabled-no-modal" : "disabled-no-modal";
        if (!Owned(match,pid) || ClassOf(match)!="#32770" || GetWindow(match,4)!=review) return "changed";
        string reason=ModalReason(match,pid);
        if (!SameReviewRoot(review,pid) || IsWindowEnabled(review)!=enabled ||
            !Owned(match,pid) || ClassOf(match)!="#32770" || GetWindow(match,4)!=review) return "changed";
        return "owned-modal:"+reason;
    }

    public static string BoundFinishFlags(IntPtr review,int pid,string root) {
        if (review==IntPtr.Zero || pid<=0) return "000000000";
        bool exists=IsWindow(review);
        bool owner=exists && GetWindowThreadProcessId(review,out uint observed)!=0 && observed==(uint)pid;
        if (!owner) return (exists ? "1" : "0")+"00000000";
        bool visible=IsWindowVisible(review);
        bool dialog=ClassOf(review)=="#32770" && GetWindow(review,4)==IntPtr.Zero;
        bool enabled=IsWindowEnabled(review);
        bool intent=GetProp(review,Intent)==(IntPtr)1;
        bool heading=ContainsStatic(review,pid,FinishHeading);
        bool path=ContainsStatic(review,pid,"Application: "+root);
        var button=GetDlgItem(review,1);
        bool finish=Owned(button,pid) && GetParent(button)==review && ClassOf(button)=="Button" &&
            IsWindowEnabled(button) && ControlText(button).Replace("&","").Trim()=="Finish";
        if (!IsWindow(review) || GetWindowThreadProcessId(review,out uint finalOwner)==0 || finalOwner!=(uint)pid) return "000000000";
        var bits=new StringBuilder(9);
        foreach(bool value in new[]{exists,owner,visible,dialog,enabled,intent,heading,path,finish}) bits.Append(value ? '1' : '0');
        return bits.ToString();
    }
    public static bool ReadyBoundFinish(IntPtr review,int pid,string root) {
        return BoundReviewRoot(review,pid) && ContainsStatic(review,pid,FinishHeading) &&
            ContainsStatic(review,pid,"Application: "+root);
    }
    public static bool AdvanceBoundFinish(IntPtr review,int pid,string root) {
        if (!ReadyBoundFinish(review,pid,root)) return false;
        return Press(review,pid,"finish");
    }
    public static bool Advance(IntPtr w,int pid,string phase,string root) {
        if (!Ready(w,pid,phase,root) || Find(pid)!=w) return false;
        return Press(w,pid,phase);
    }
    // Distinct fixture: observe the default Start menu checkbox, never toggle it.
    public static string RemovalFixtureChoices(bool menu) =>
        menu ? "Start menu: Yes    Desktop: No    Launch: No" :
               "Start menu: No    Desktop: No    Launch: No";
    public static bool ReadyRemovalFixture(IntPtr w,int pid,string phase,string root) {
        if (phase!="options" && phase!="review") return Ready(w,pid,phase,root);
        if (!Root(w,pid)) return false;
        if (phase=="options") return ContainsStatic(w,pid,"Choose an action") &&
            Checked(FindChild(w,pid,"Button",-1,"Create a Start menu shortcut (recommended)"),true) &&
            Checked(FindChild(w,pid,"Button",-1,"Create a desktop shortcut"),false) &&
            Checked(FindChild(w,pid,"Button",-1,"Launch after install, update or repair"),false);
        return FindChild(w,pid,"Edit",61001,root)!=IntPtr.Zero &&
            FindChild(w,pid,"Static",61002,RemovalFixtureChoices(true))!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Install Diagnostic Hub")!=IntPtr.Zero;
    }
    public static bool AdvanceRemovalFixture(IntPtr w,int pid,string phase,string root) {
        return ReadyRemovalFixture(w,pid,phase,root) && Find(pid)==w && Press(w,pid,phase);
    }
    private static bool Press(IntPtr w,int pid,string phase) {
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
    public static bool UpdateReviewReady(IntPtr w,int pid,string root) {
        if (String.IsNullOrWhiteSpace(root) || !Root(w,pid) || Find(pid)!=w ||
            GetProp(w,Intent)!=IntPtr.Zero) return false;
        var button=GetDlgItem(w,1);
        return FindChild(w,pid,"Edit",61001,root)!=IntPtr.Zero &&
            FindChild(w,pid,"Static",61002,"Start menu: No    Desktop: No    Launch: No")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Update application")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Setup version: 0.6.0    Installed version: 0.6.0-ci.0")!=IntPtr.Zero &&
            Owned(button,pid) && GetParent(button)==w && ClassOf(button)=="Button" &&
            IsWindowEnabled(button) && ControlText(button).Replace("&","").Trim()=="Update";
    }

    public static bool SelectUpdateOption(IntPtr w,int pid) {
        if (!Ready(w,pid,"options","") || Find(pid)!=w || GetProp(w,Intent)!=IntPtr.Zero)
            return false;
        IntPtr box=IntPtr.Zero; bool duplicate=false;
        if (!EnumChildWindows(w,(child,ignored)=>{
            if (Owned(child,pid) && ClassOf(child)=="ComboBox" && IsWindowEnabled(child)) {
                duplicate|=box!=IntPtr.Zero;
                box=child;
            }
            return true;
        },IntPtr.Zero) || duplicate || box==IntPtr.Zero) return false;
        if (SendValue(box,0x0146,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr count)==IntPtr.Zero ||
            count.ToUInt64()==0 || count.ToUInt64()>8) return false;
        if (SendString(box,0x0158,UIntPtr.MaxValue,"Update application",2,150,out UIntPtr index)==IntPtr.Zero ||
            index.ToUInt64()>=count.ToUInt64()) return false;
        // Searching again from the observed index must wrap to the same
        // item. Never select between duplicate Update entries.
        if (SendString(box,0x0158,index,"Update application",2,150,out UIntPtr next)==IntPtr.Zero ||
            next!=index || !Owned(box,pid) || !Root(w,pid) || Find(pid)!=w) return false;
        // OptionsLeave explicitly reruns UpdateActionUI; only the displayed
        // selection is changed here. The separate Review page confirms intent.
        return SendValue(box,0x014e,index,IntPtr.Zero,2,150,out UIntPtr selected)!=IntPtr.Zero &&
            selected==index && SendValue(box,0x0147,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr current)!=IntPtr.Zero &&
            current==index && ControlText(box)=="Update application";
    }
    private const string UpdateIntent = "DiagnosticHub.UpdateObserver.v1";
    public static bool AdvanceUpdateReview(IntPtr w,int pid,string root) {
        if (!UpdateReviewReady(w,pid,root) || GetProp(w,UpdateIntent)!=IntPtr.Zero || !(GetProp(w,FinalizeIntent)==IntPtr.Zero && GetProp(w,RollbackIntent)==IntPtr.Zero)) return false;
        IntPtr button=GetDlgItem(w,1);
        if (!SetProp(w,UpdateIntent,(IntPtr)1) || GetProp(w,UpdateIntent)!=(IntPtr)1) return false;
        if (!UpdateReviewReady(w,pid,root) || GetDlgItem(w,1)!=button ||
            !PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) {
            RemoveProp(w,UpdateIntent);
            return false;
        }
        return true;
    }

    private static bool SameUpdateReviewRoot(IntPtr review,int pid) {
        return Owned(review,pid) && ClassOf(review)=="#32770" &&
            GetWindow(review,4)==IntPtr.Zero && GetProp(review,Intent)==IntPtr.Zero &&
            GetProp(review,UpdateIntent)==(IntPtr)1;
    }
    public static bool UpdateFinishReady(IntPtr review,int pid,string root) {
        // Caption can change when NSIS transitions from Review to Finish.
        // Keep the original owned Review handle, process, intent, and exact Finish controls.
        return !String.IsNullOrWhiteSpace(root) && SameUpdateReviewRoot(review,pid) &&
            IsWindowEnabled(review) && ContainsStatic(review,pid,FinishHeading) &&
            ContainsStatic(review,pid,"Application: "+root);
    }
    public static bool AdvanceUpdateFinish(IntPtr review,int pid,string root) {
        if (!UpdateFinishReady(review,pid,root)) return false;
        IntPtr button=GetDlgItem(review,1);
        if (!Owned(button,pid) || GetParent(button)!=review || ClassOf(button)!="Button" ||
            !IsWindowEnabled(button) || ControlText(button).Replace("&","").Trim()!="Finish" ||
            !UpdateFinishReady(review,pid,root) || GetDlgItem(review,1)!=button) return false;
        if (!SetProp(review,UpdateIntent,(IntPtr)2)) return false;
        if (PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) return true;
        SetProp(review,UpdateIntent,(IntPtr)1);
        return false;
    }
    public static bool FinalizeReviewReady(IntPtr w,int pid,string root) {
        if (String.IsNullOrWhiteSpace(root) || !Root(w,pid) || Find(pid)!=w ||
            GetProp(w,Intent)!=IntPtr.Zero) return false;
        var button=GetDlgItem(w,1);
        return FindChild(w,pid,"Edit",61001,root)!=IntPtr.Zero &&
            FindChild(w,pid,"Static",61002,"Shortcut and launch choices do not apply to this action.")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Confirm update and remove old copy")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Setup version: 0.6.0    Installed version: 0.6.0")!=IntPtr.Zero &&
            Owned(button,pid) && GetParent(button)==w && ClassOf(button)=="Button" &&
            IsWindowEnabled(button) && ControlText(button).Replace("&","").Trim()=="Confirm";
    }

    public static bool SelectFinalizeOption(IntPtr w,int pid) {
        if (!Ready(w,pid,"options","") || Find(pid)!=w || GetProp(w,Intent)!=IntPtr.Zero)
            return false;
        IntPtr box=IntPtr.Zero; bool duplicate=false;
        if (!EnumChildWindows(w,(child,ignored)=>{
            if (Owned(child,pid) && ClassOf(child)=="ComboBox" && IsWindowEnabled(child)) {
                duplicate|=box!=IntPtr.Zero;
                box=child;
            }
            return true;
        },IntPtr.Zero) || duplicate || box==IntPtr.Zero) return false;
        if (SendValue(box,0x0146,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr count)==IntPtr.Zero ||
            count.ToUInt64()==0 || count.ToUInt64()>8) return false;
        if (SendString(box,0x0158,UIntPtr.MaxValue,"Confirm update and remove old copy",2,150,out UIntPtr index)==IntPtr.Zero ||
            index.ToUInt64()>=count.ToUInt64()) return false;
        // Searching again from the observed index must wrap to the same
        // item. Never select between duplicate Finalize entries.
        if (SendString(box,0x0158,index,"Confirm update and remove old copy",2,150,out UIntPtr next)==IntPtr.Zero ||
            next!=index || !Owned(box,pid) || !Root(w,pid) || Find(pid)!=w) return false;
        // OptionsLeave explicitly reruns UpdateActionUI; only the displayed
        // selection is changed here. The separate Review page confirms intent.
        return SendValue(box,0x014e,index,IntPtr.Zero,2,150,out UIntPtr selected)!=IntPtr.Zero &&
            selected==index && SendValue(box,0x0147,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr current)!=IntPtr.Zero &&
            current==index && ControlText(box)=="Confirm update and remove old copy";
    }
    private const string FinalizeIntent = "DiagnosticHub.FinalizeObserver.v1";
    public static bool AdvanceFinalizeReview(IntPtr w,int pid,string root) {
        if (!FinalizeReviewReady(w,pid,root) || GetProp(w,FinalizeIntent)!=IntPtr.Zero || !(GetProp(w,UpdateIntent)==IntPtr.Zero && GetProp(w,RollbackIntent)==IntPtr.Zero)) return false;
        IntPtr button=GetDlgItem(w,1);
        if (!SetProp(w,FinalizeIntent,(IntPtr)1) || GetProp(w,FinalizeIntent)!=(IntPtr)1) return false;
        if (!FinalizeReviewReady(w,pid,root) || GetDlgItem(w,1)!=button ||
            !PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) {
            RemoveProp(w,FinalizeIntent);
            return false;
        }
        return true;
    }

    public static bool FinalizeFinishReady(IntPtr review,int pid,string root) {
        return !String.IsNullOrWhiteSpace(root) && Owned(review,pid) && ClassOf(review)=="#32770" &&
            GetWindow(review,4)==IntPtr.Zero && IsWindowEnabled(review) &&
            GetProp(review,Intent)==IntPtr.Zero && GetProp(review,FinalizeIntent)==(IntPtr)1 &&
            ContainsStatic(review,pid,FinishHeading) && ContainsStatic(review,pid,"Application: "+root);
    }
    public static bool AdvanceFinalizeFinish(IntPtr review,int pid,string root) {
        if (!FinalizeFinishReady(review,pid,root)) return false;
        IntPtr button=GetDlgItem(review,1);
        if (!Owned(button,pid) || GetParent(button)!=review || ClassOf(button)!="Button" ||
            !IsWindowEnabled(button) || ControlText(button).Replace("&","").Trim()!="Finish" ||
            !FinalizeFinishReady(review,pid,root) || GetDlgItem(review,1)!=button) return false;
        if (!SetProp(review,FinalizeIntent,(IntPtr)2)) return false;
        if (PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) return true;
        SetProp(review,FinalizeIntent,(IntPtr)1);
        return false;
    }
    public static bool RollbackReviewReady(IntPtr w,int pid,string root) {
        if (String.IsNullOrWhiteSpace(root) || !Root(w,pid) || Find(pid)!=w ||
            GetProp(w,Intent)!=IntPtr.Zero) return false;
        var button=GetDlgItem(w,1);
        return FindChild(w,pid,"Edit",61001,root)!=IntPtr.Zero &&
            FindChild(w,pid,"Static",61002,"Shortcut and launch choices do not apply to this action.")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Recover previous state")!=IntPtr.Zero &&
            FindChild(w,pid,"Static",-1,"Setup version: 0.6.0    Installed version: 0.6.0")!=IntPtr.Zero &&
            Owned(button,pid) && GetParent(button)==w && ClassOf(button)=="Button" &&
            IsWindowEnabled(button) && ControlText(button).Replace("&","").Trim()=="Recover";
    }

    public static bool SelectRollbackOption(IntPtr w,int pid) {
        if (!Ready(w,pid,"options","") || Find(pid)!=w || GetProp(w,Intent)!=IntPtr.Zero)
            return false;
        IntPtr box=IntPtr.Zero; bool duplicate=false;
        if (!EnumChildWindows(w,(child,ignored)=>{
            if (Owned(child,pid) && ClassOf(child)=="ComboBox" && IsWindowEnabled(child)) {
                duplicate|=box!=IntPtr.Zero;
                box=child;
            }
            return true;
        },IntPtr.Zero) || duplicate || box==IntPtr.Zero) return false;
        if (SendValue(box,0x0146,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr count)==IntPtr.Zero ||
            count.ToUInt64()==0 || count.ToUInt64()>8) return false;
        if (SendString(box,0x0158,UIntPtr.MaxValue,"Recover previous state",2,150,out UIntPtr index)==IntPtr.Zero ||
            index.ToUInt64()>=count.ToUInt64()) return false;
        // Searching again from the observed index must wrap to the same
        // item. Never select between duplicate Rollback entries.
        if (SendString(box,0x0158,index,"Recover previous state",2,150,out UIntPtr next)==IntPtr.Zero ||
            next!=index || !Owned(box,pid) || !Root(w,pid) || Find(pid)!=w) return false;
        // OptionsLeave explicitly reruns UpdateActionUI; only the displayed
        // selection is changed here. The separate Review page confirms intent.
        return SendValue(box,0x014e,index,IntPtr.Zero,2,150,out UIntPtr selected)!=IntPtr.Zero &&
            selected==index && SendValue(box,0x0147,UIntPtr.Zero,IntPtr.Zero,2,150,out UIntPtr current)!=IntPtr.Zero &&
            current==index && ControlText(box)=="Recover previous state";
    }
    private const string RollbackIntent = "DiagnosticHub.RollbackObserver.v1";
    public static bool AdvanceRollbackReview(IntPtr w,int pid,string root) {
        if (!RollbackReviewReady(w,pid,root) || GetProp(w,RollbackIntent)!=IntPtr.Zero || !(GetProp(w,UpdateIntent)==IntPtr.Zero && GetProp(w,FinalizeIntent)==IntPtr.Zero)) return false;
        IntPtr button=GetDlgItem(w,1);
        if (!SetProp(w,RollbackIntent,(IntPtr)1) || GetProp(w,RollbackIntent)!=(IntPtr)1) return false;
        if (!RollbackReviewReady(w,pid,root) || GetDlgItem(w,1)!=button ||
            !PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) {
            RemoveProp(w,RollbackIntent);
            return false;
        }
        return true;
    }

    public static bool RollbackFinishReady(IntPtr review,int pid,string root) {
        return !String.IsNullOrWhiteSpace(root) && Owned(review,pid) && ClassOf(review)=="#32770" &&
            GetWindow(review,4)==IntPtr.Zero && IsWindowEnabled(review) &&
            GetProp(review,Intent)==IntPtr.Zero && GetProp(review,RollbackIntent)==(IntPtr)1 &&
            ContainsStatic(review,pid,FinishHeading) && ContainsStatic(review,pid,"Application: "+root);
    }
    public static bool AdvanceRollbackFinish(IntPtr review,int pid,string root) {
        if (!RollbackFinishReady(review,pid,root)) return false;
        IntPtr button=GetDlgItem(review,1);
        if (!Owned(button,pid) || GetParent(button)!=review || ClassOf(button)!="Button" ||
            !IsWindowEnabled(button) || ControlText(button).Replace("&","").Trim()!="Finish" ||
            !RollbackFinishReady(review,pid,root) || GetDlgItem(review,1)!=button) return false;
        if (!SetProp(review,RollbackIntent,(IntPtr)2)) return false;
        if (PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero)) return true;
        SetProp(review,RollbackIntent,(IntPtr)1);
        return false;
    }
    public static string ObserveUpdateFinish(IntPtr review,int pid,string root) {
        if(!SameUpdateReviewRoot(review,pid)) return "review-handle-changed";
        IntPtr modal=IntPtr.Zero;
        int modals=0;
        if(!EnumWindows((window,ignored)=>{
            if(Owned(window,pid) && ClassOf(window)=="#32770" && GetWindow(window,4)==review){
                modals++; modal=window;
            }
            return true;
        },IntPtr.Zero)) return "modal-enumeration-failed";
        if(!SameUpdateReviewRoot(review,pid)) return "review-handle-changed";
        if(modals>1) return "modal-ambiguous";
        if(modals==1) {
            if(!Owned(modal,pid) || GetWindow(modal,4)!=review) return "review-handle-changed";
            return "owned-modal:"+ModalReason(modal,pid);
        }
        if(!IsWindowEnabled(review)) return "root-disabled-without-modal";
        if(UpdateReviewReady(review,pid,root)) return "update-review-still-visible";
        bool heading=ContainsStatic(review,pid,FinishHeading);
        bool identity=ContainsStatic(review,pid,"Application: "+root);
        if(heading && identity) return "finish-identity-visible";
        if(heading) return "finish-path-not-observed";
        if(identity) return "finish-heading-not-observed";
        var button=GetDlgItem(review,1);
        if(Owned(button,pid) && ControlText(button).Replace("&","").Trim()=="Finish")
            return "finish-button-without-identity";
        return "working-or-unclassified";
    }
}
