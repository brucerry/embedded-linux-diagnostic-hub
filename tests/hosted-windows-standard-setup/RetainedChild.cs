using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

// A read-only pin for the isolated hosted runner. It neither launches nor clicks anything.
public sealed class HubRetainedUninstallChild : IDisposable {
    [DllImport("kernel32.dll",SetLastError=true)] static extern SafeProcessHandle OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessTimes(IntPtr h,out long created,out long exit,out long kernel,out long user);
    [DllImport("kernel32.dll")] static extern uint GetProcessId(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h,uint timeout);
    [DllImport("kernel32.dll")] static extern bool ProcessIdToSessionId(uint pid,out uint session);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h,out uint code);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,uint flags,StringBuilder name,ref uint length);
    readonly HubNormalUninstallJob job;
    readonly SafeProcessHandle handle;
    readonly uint pid,session;
    readonly string image,sid;
    public long Creation {get;}
    public IntPtr Handle => handle.IsClosed ? IntPtr.Zero : handle.DangerousGetHandle();
    HubRetainedUninstallChild(HubNormalUninstallJob j, SafeProcessHandle h,uint p,uint sess,long c,string s,string i){
        job=j; handle=h; pid=p; session=sess; Creation=c; sid=s; image=i;
    }
    static string Image(IntPtr h) {
        var b=new StringBuilder(512); uint n=(uint)b.Capacity;
        return QueryFullProcessImageName(h,0,b,ref n)&&n>0&&n<b.Capacity ? b.ToString() : null;
    }
    bool SameAge(IntPtr h) => h!=IntPtr.Zero && GetProcessId(h)==pid &&
        GetProcessTimes(h,out long c,out _,out _,out _) && c==Creation;
    public bool IsOwnedLive() {
        IntPtr h=Handle;
        return SameAge(h)&&job.Owns(h)&&WaitForSingleObject(h,0)==258&&
            ProcessIdToSessionId(pid,out uint peer)&&peer==session&&
            String.Equals(Image(h),image,StringComparison.OrdinalIgnoreCase)&&
            HubHostedTargetToken.RequireStandardEvent(h,pid,Creation,sid,image);
    }
    public string ObservePinnedConfirm(IntPtr dialog,string exactRoot,Func<SafeProcessHandle,long,IntPtr,string,string> witness) {
        if(dialog==IntPtr.Zero || witness==null || !IsOwnedLive())return "window-not-admitted";
        // The bounded witness retains the actual owning handle across any delayed UIA callback.
        return witness(handle,Creation,dialog,exactRoot);
    }
    public bool ExitedCleanly() {
        IntPtr h=Handle;
        return SameAge(h)&&WaitForSingleObject(h,0)==0&&GetExitCodeProcess(h,out uint status)&&status==0;
    }
    public static HubRetainedUninstallChild TryAcquire(HubNormalUninstallJob job,string temp,string sid,long bytes,string digest,Func<bool> hostedScope) {
        if(!OperatingSystem.IsWindows()||IntPtr.Size!=8||job==null||hostedScope==null||
           bytes<=0||bytes>268435456||digest==null||!Regex.IsMatch(digest,@"\A[0-9a-fA-F]{64}\z")||
           sid==null||!Regex.IsMatch(sid,@"\AS-1-5-21-(?:[0-9]{1,10}-){3}[0-9]{1,10}\z")||!hostedScope()) return null;
        uint session=(uint)Process.GetCurrentProcess().SessionId;
        if(session==0)return null;
        HubRetainedUninstallChild match=null;
        bool transfer=false;
        try {
            foreach(uint member in job.SnapshotMembers()){
                if(member==job.LauncherId)continue;
                var h=OpenProcess(0x00101000,false,member);
                bool keep=false;
                try {
                    if(h.IsInvalid) return null;
                    IntPtr raw=h.DangerousGetHandle();
                    if(!job.Owns(raw)||WaitForSingleObject(raw,0)!=258||
                       !ProcessIdToSessionId(member,out uint peer)||peer!=session) return null;
                    string image=Image(raw);
                    if(image==null)return null;
                    if(!HubConfirmRelocation.IsChildPath(image,temp))continue;
                    if(match!=null||!GetProcessTimes(raw,out long age,out _,out _,out _)||age<=0) return null;
                    if(!HubHostedTargetToken.RequireStandardEvent(raw,member,age,sid,image))return null;
                    using(var f=new FileStream(image,FileMode.Open,FileAccess.Read,FileShare.Read)){
                        if(f.Length!=bytes||!String.Equals(Convert.ToHexString(SHA256.HashData(f)),digest,StringComparison.OrdinalIgnoreCase))return null;
                    }
                    match=new HubRetainedUninstallChild(job,h,member,session,age,sid,image);
                    keep=true;
                } finally { if(!keep) h.Dispose(); }
            }
            if(match==null||!match.IsOwnedLive()||!hostedScope())return null;
            transfer=true;
            return match;
        } finally {if(!transfer&&match!=null)match.Dispose();}
    }
    public void Dispose(){handle.Dispose();}
}
