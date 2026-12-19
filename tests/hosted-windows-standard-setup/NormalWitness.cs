using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

// Read-only: never invoke a GUI action and never read processes outside this job.
public static class HubNormalUninstallWitness {
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern SafeProcessHandle OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetProcessTimes(IntPtr h,out long creation,out long exit,out long kernel,out long user);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool ProcessIdToSessionId(uint pid,out uint session);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern uint WaitForSingleObject(IntPtr h,uint timeout);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool QueryFullProcessImageName(IntPtr process,uint flags,StringBuilder name,ref uint size);
    static string Image(IntPtr process) {
        var b=new StringBuilder(512);uint size=(uint)b.Capacity;
        return QueryFullProcessImageName(process,0,b,ref size)&&size>0&&size<b.Capacity ? b.ToString() : null;
    }
    public static string ObserveConfirm(HubNormalUninstallJob job,string temp,string root,
        string sid,long expectedBytes,string expectedHash,Func<SafeProcessHandle,long,IntPtr,string,string> observeText,ref uint stages,ref uint surface,ref uint shape) {
        if(!OperatingSystem.IsWindows()||IntPtr.Size!=8||job==null||observeText==null||
           expectedBytes<=0||expectedBytes>268435456||String.IsNullOrEmpty(expectedHash)||expectedHash.Length!=64)
            return "scope-refused";
        uint thisSession=(uint)Process.GetCurrentProcess().SessionId;
        if(thisSession==0)return "scope-refused";
        int matches=0;
        string matchedResult=null;
        foreach(uint member in job.SnapshotMembers()) {
            if(member==job.LauncherId)continue;
            stages|=1u; // Any non-launcher member, not a trusted identity.
            using(var handle=OpenProcess(0x00101000,false,member)) {
                if(handle.IsInvalid) continue;
                IntPtr raw=handle.DangerousGetHandle();
                if(!job.Owns(raw)||WaitForSingleObject(raw,0)!=258||
                   !ProcessIdToSessionId(member,out uint session)||session!=thisSession||
                   !GetProcessTimes(raw,out long creation,out _,out _,out _)||creation<=0)continue;
                stages|=2u; // Owned live same-session process.
                string image=Image(raw);
                if(!HubConfirmRelocation.IsChildPath(image,temp))continue;
                stages|=4u; // Existing exact relocation shape, no relaxation.
                if(++matches>1)return "relocation-ambiguous";
                if(!HubHostedTargetToken.RequireStandardEvent(raw,member,creation,sid,image))return "identity-refused";
                using(var stream=new FileStream(image,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                    if(stream.Length!=expectedBytes||!String.Equals(Convert.ToHexString(SHA256.HashData(stream)),expectedHash,StringComparison.OrdinalIgnoreCase))
                        return "image-refused";
                    if(!job.Owns(raw)||WaitForSingleObject(raw,0)!=258||
                       !String.Equals(Image(raw),image,StringComparison.OrdinalIgnoreCase))return "process-changed";
                    stages|=8u; // SID, age and binary verified by existing checks.
                    IntPtr outer=HubReadOnlyUninstallWindow.Find(raw,creation,HubReadOnlyUninstallWindow.StandardConfirmationCaption);
                    if(outer!=IntPtr.Zero)stages|=16u;
                    else {
                        surface|=HubReadOnlyUninstallWindow.ClassifyOwnedSurfaces(raw,creation);
                        shape|=HubReadOnlyUninstallWindow.ObserveOwnedDialogShape(raw,creation);
                    }
                    bool independentReadOnly=outer==IntPtr.Zero;
                    if(independentReadOnly)
                        outer=HubReadOnlyUninstallWindow.FindOwnedWizardForReadOnlyContent(raw,creation);
                    IntPtr inner=outer==IntPtr.Zero?IntPtr.Zero:HubReadOnlyUninstallWindow.FindInner(raw,creation,outer);
                    if(inner==IntPtr.Zero){matchedResult="pending";continue;}
                    if(!independentReadOnly)stages|=32u;
                    matchedResult=observeText(handle,creation,inner,root);
                    if(!job.Owns(raw)||WaitForSingleObject(raw,0)!=258||
                       (independentReadOnly?
                           HubReadOnlyUninstallWindow.FindOwnedWizardForReadOnlyContent(raw,creation):
                           HubReadOnlyUninstallWindow.Find(raw,creation,HubReadOnlyUninstallWindow.StandardConfirmationCaption))!=outer||
                       HubReadOnlyUninstallWindow.FindInner(raw,creation,outer)!=inner)
                        return "window-changed";
                    if(independentReadOnly&&matchedResult=="page-matched")
                        matchedResult="page-matched-readonly-structure";
                }
            }
        }
        return matches==0?"pending":(matchedResult ?? "pending");
    }
}
