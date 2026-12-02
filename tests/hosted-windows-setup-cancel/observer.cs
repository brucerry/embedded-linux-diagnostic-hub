using System;
using System.Runtime.InteropServices;
using System.Text;

public static class HubWelcomeCancel {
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
    public static IntPtr Find(int pid, IntPtr owner) {
        IntPtr found = IntPtr.Zero;
        bool duplicate = false;
        bool complete = EnumWindows((hwnd, context) => {
            if (Owned(hwnd, pid) && ClassOf(hwnd) == "#32770" &&
                GetWindow(hwnd, 4) == owner && (owner != IntPtr.Zero || Caption(hwnd) == Title)) {
                if (found != IntPtr.Zero) duplicate = true;
                found = hwnd;
            }
            return true;
        }, IntPtr.Zero);
        if (!complete || duplicate) throw new InvalidOperationException("Setup dialog was not unique.");
        return found;
    }
    public static string RootObservation(int pid, IntPtr owner) {
        bool ownedVisible = false, dialogClass = false, expectedOwner = false, expectedTitle = false;
        bool listed = EnumWindows((hwnd, context) => {
            if (!Owned(hwnd, pid)) return true;
            ownedVisible = true;
            if (ClassOf(hwnd) != "#32770") return true;
            dialogClass = true;
            if (GetWindow(hwnd, 4) != owner) return true;
            expectedOwner = true;
            if (owner != IntPtr.Zero || Caption(hwnd) == Title) expectedTitle = true;
            return true;
        }, IntPtr.Zero);
        if (!listed) return "enumeration-incomplete";
        if (!ownedVisible) return "no-owned-visible-window";
        if (!dialogClass) return "owned-visible-window-other-class";
        if (!expectedOwner) return "dialog-owner-mismatch";
        return expectedTitle ? "candidate-detected" : "dialog-title-mismatch";
    }
    public static string StepObservation(IntPtr dialog, IntPtr owner, int pid, bool warning) {
        if (!Owned(dialog, pid)) return "dialog-not-visible-or-owned";
        if (ClassOf(dialog) != "#32770") return "dialog-class-mismatch";
        if (!IsWindowEnabled(dialog)) return "dialog-disabled";
        if (!warning && (owner != IntPtr.Zero || Caption(dialog) != Title)) return "wizard-identity-mismatch";
        if (!warning && !ContainsStatic(dialog, pid, "Install Diagnostic Hub for your current user."))
            return "welcome-label-not-observed";
        if (warning && (!Owned(owner, pid) || GetWindow(dialog, 4) != owner))
            return "abort-owner-mismatch";
        if (warning && !ContainsStatic(dialog, pid, "sure you want to quit"))
            return "abort-label-not-observed";
        IntPtr button = GetDlgItem(dialog, warning ? 6 : 2);
        if (!Owned(button, pid) || GetParent(button) != dialog) return "button-not-visible-or-owned";
        if (ClassOf(button) != "Button" || !IsWindowEnabled(button)) return "button-class-or-enabled-mismatch";
        return String.Equals(ControlText(button).Replace("&",""), warning ? "Yes" : "Cancel", StringComparison.Ordinal)
            ? "confirmed" : "button-label-mismatch";
    }
    public static bool ConfirmStep(IntPtr dialog, IntPtr owner, int pid, bool warning) {
        return StepObservation(dialog, owner, pid, warning) == "confirmed";
    }
    public static bool CancelOnly(IntPtr dialog, IntPtr owner, int pid, bool warning) {
        if (!ConfirmStep(dialog, owner, pid, warning) || Find(pid, owner) != dialog) return false;
        IntPtr button = GetDlgItem(dialog, warning ? 6 : 2);
        return Owned(button, pid) && GetParent(button) == dialog &&
            PostMessage(button, 0x00f5, IntPtr.Zero, IntPtr.Zero);
    }
}
