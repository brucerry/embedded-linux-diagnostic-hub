using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class HubFinishWitness {
    [DllImport("user32.dll", SetLastError=true)] private static extern bool PostMessage(IntPtr window,uint message,IntPtr wParam,IntPtr lParam);
    private delegate bool Visitor(IntPtr w,IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor visit,IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr top,Visitor visit,IntPtr unused);
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetDlgItem(IntPtr parent,int id);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window,uint cmd);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window,StringBuilder name,int cap);
    [DllImport("user32.dll",EntryPoint="SendMessageTimeoutW",ExactSpelling=true,CharSet=CharSet.Unicode)] private static extern IntPtr Read(IntPtr window,uint msg,UIntPtr max,StringBuilder value,uint flags,uint timeout,out UIntPtr size);
    [DllImport("kernel32.dll")] private static extern uint GetProcessId(IntPtr p);
    private static bool Owned(IntPtr w,uint pid) =>
        w!=IntPtr.Zero && IsWindowVisible(w) && GetWindowThreadProcessId(w,out uint p)!=0 && p==pid;
    private static bool Type(IntPtr w,string name) {
        var b=new StringBuilder(32);
        return GetClassName(w,b,b.Capacity)==name.Length && b.ToString()==name;
    }
    private static string Text(IntPtr w) {
        var b=new StringBuilder(257);
        return Read(w,0x000D,(UIntPtr)b.Capacity,b,2,100,out UIntPtr used)!=IntPtr.Zero &&
            used.ToUInt64()<256 && used.ToUInt64()==(ulong)b.Length ? b.ToString() : null;
    }
    private static bool Identify(IntPtr top,uint pid) {
        if(!Owned(top,pid)||!IsWindowEnabled(top)||!Type(top,"#32770")||GetWindow(top,4)!=IntPtr.Zero)
            return false;
        IntPtr next=GetDlgItem(top,1);
        if(!Owned(next,pid)||GetParent(next)!=top||!IsWindowEnabled(next)||!Type(next,"Button"))
            return false;
        string button=Text(next);
        if(button!="Finish"&&button!="&Finish")return false;
        var labels=new List<string>(); int n=0; bool bounded=true; bool unfinishedRead=false;
        EnumChildWindows(top,(w,_)=>{
            if(++n>64) { bounded=false;return false; }
            if(Owned(w,pid)&&Type(w,"Static")){
                string value=Text(w);
                if(value==null){unfinishedRead=true;return false;}
                if(value.IndexOf("reboot",StringComparison.OrdinalIgnoreCase)>=0 ||
                   value.IndexOf("must be restarted",StringComparison.OrdinalIgnoreCase)>=0){unfinishedRead=true;return false;}
                if(value.Length!=0)labels.Add(value);
            }
            return true;
        },IntPtr.Zero);
        if(!bounded||unfinishedRead)return false;
        int count=0;
        foreach(string title in labels) foreach(string body in labels)
            if(HubFinishContract.ExactFinish(title,body,button))++count;
        return count==1&&Owned(next,pid)&&GetDlgItem(top,1)==next&&Text(next)==button;
    }
    // No UI action; the callback is required to recheck the pinned live child identity.
    public static IntPtr Find(IntPtr process,Func<bool> ownedIdentity) {
        if(!OperatingSystem.IsWindows()||process==IntPtr.Zero||ownedIdentity==null||!ownedIdentity())
            return IntPtr.Zero;
        uint pid=GetProcessId(process); if(pid==0)return IntPtr.Zero;
        IntPtr match=IntPtr.Zero; int n=0;
        if(!EnumWindows((w,_)=>{
            if(++n>4096)return false;
            if(!Identify(w,pid))return true;
            if(match!=IntPtr.Zero)return false;
            match=w;return true;
        },IntPtr.Zero)||match==IntPtr.Zero||!ownedIdentity()||!Identify(match,pid)||!ownedIdentity())
            return IntPtr.Zero;
        return match;
    }

    // For the hosted test only. Mark a submission before posting; never retry it.
    public sealed class OwnedFinishAction {
        private int attempted;
        public bool ClickOnce(IntPtr process, bool removeIssued,
                              Func<bool> ownedIdentity, Func<bool> afterStateVerified) {
            if(!OperatingSystem.IsWindows() || !removeIssued || process==IntPtr.Zero ||
               ownedIdentity==null || afterStateVerified==null ||
               System.Threading.Volatile.Read(ref attempted)!=0) return false;
            IntPtr top=Find(process,ownedIdentity);
            if(top==IntPtr.Zero || !afterStateVerified()) return false;
            uint pid=GetProcessId(process);
            IntPtr button=GetDlgItem(top,1);
            if(pid==0 || Find(process,ownedIdentity)!=top || GetDlgItem(top,1)!=button ||
               !Owned(button,pid) || GetParent(button)!=top || !IsWindowEnabled(button) ||
               !Type(button,"Button")) return false;
            string label=Text(button);
            if((label!="Finish" && label!="&Finish") || !ownedIdentity() ||
               System.Threading.Interlocked.CompareExchange(ref attempted,1,0)!=0) return false;
            return PostMessage(button,0x00f5,IntPtr.Zero,IntPtr.Zero);
        }
    }
}
