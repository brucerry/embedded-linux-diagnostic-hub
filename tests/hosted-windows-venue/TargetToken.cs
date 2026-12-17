using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

// Read-only observer. Accept only a process reference already held by the test.
public static class HubHostedTargetToken
{
    private const uint TokenQuery = 0x0008;
    private const string Administrators = "S-1-5-32-544";
    private enum Kind { User=1, Groups=2, ElevationType=18, Elevation=20, Integrity=25, IsAppContainer=29, RestrictedSids=11 }
    [StructLayout(LayoutKind.Sequential)] private struct Entry { public IntPtr Sid; public uint Attributes; }
    [StructLayout(LayoutKind.Sequential)] private struct Groups { public uint Count; public Entry First; }
    [DllImport("advapi32.dll", SetLastError=true)]
    private static extern bool OpenProcessToken(SafeProcessHandle process, uint access, out SafeAccessTokenHandle token);
    [DllImport("advapi32.dll", SetLastError=true)]
    private static extern bool GetTokenInformation(SafeAccessTokenHandle token, Kind kind, IntPtr buffer, int size, out int needed);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool QueryFullProcessImageName(SafeProcessHandle process, uint flags, StringBuilder text, ref int size);

    private static T Read<T>(SafeAccessTokenHandle token, Kind k, Func<IntPtr,int,T> decode)
    {
        // Elevation is one DWORD; its associated type is a Win32 enum.
        // Their kernel queries reject lengths other than the exact fixed size.
        bool scalar = k == Kind.Elevation || k == Kind.ElevationType || k == Kind.IsAppContainer;
        int size = scalar ? sizeof(uint) : 65536;
        IntPtr buffer=Marshal.AllocHGlobal(size);
        try {
            if (!GetTokenInformation(token,k,buffer,size,out int used))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Target token field unavailable: " + k);
            if (used<4 || used>size || (scalar && used!=size)) throw new InvalidOperationException("Target token metadata length refused: " + k);
            return decode(buffer,used);
        } finally { Marshal.FreeHGlobal(buffer); }
    }

    private static string Sid(IntPtr address,int length) {
        if (length<Marshal.SizeOf<Entry>()) throw new InvalidOperationException("SID metadata truncated");
        var entry=Marshal.PtrToStructure<Entry>(address);
        if (entry.Sid==IntPtr.Zero) throw new InvalidOperationException("Missing SID");
        return new SecurityIdentifier(entry.Sid).Value;
    }

    private static bool HasAdmin(IntPtr address,int length) {
        int offset=Marshal.OffsetOf<Groups>(nameof(Groups.First)).ToInt32();
        int size=Marshal.SizeOf<Entry>();
        int count=Marshal.ReadInt32(address);
        if (count<0 || offset>length || count>(length-offset)/size)
            throw new InvalidOperationException("Group count outside token buffer");
        for(int i=0;i<count;i++)
            if(Sid(IntPtr.Add(address,offset+i*size),size)==Administrators) return true;
        return false;
    }

    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern uint GetProcessId(SafeProcessHandle process);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern uint WaitForSingleObject(SafeProcessHandle process,uint ms);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetProcessTimes(SafeProcessHandle process,out long creation,out long exit,out long kernel,out long user);

    private static bool SameLiveProcess(SafeProcessHandle process,uint pid,long start) {
        return pid!=0 && start>0 && GetProcessId(process)==pid &&
            WaitForSingleObject(process,0)==258 &&
            GetProcessTimes(process,out long observed,out _,out _,out _) && observed==start;
    }

    public static object Observe(Process owned) {
        if(owned==null || owned.HasExited) throw new InvalidOperationException("Expected live owned process");
        return ObserveRetained(owned.SafeHandle,(uint)owned.Id,owned.StartTime.ToFileTimeUtc());
    }

    // No PID lookup: caller borrows a live handle already retained from its owned debug event.
    public static object ObserveEventHandle(IntPtr retained,uint pid,long creation) {
        if(retained==IntPtr.Zero || retained==new IntPtr(-1)) throw new InvalidOperationException("No retained event handle");
        using(var borrowed=new SafeProcessHandle(retained,false)) {
            return ObserveRetained(borrowed,pid,creation);
        }
    }

    public sealed class EventEvidence {
        public int pid { get; set; }
        public string createdFileTime { get; set; }
        public string image { get; set; }
        public TokenEvidence token { get; set; }
    }
    public sealed class TokenEvidence {
        public string userSid { get; set; }
        public bool isElevated { get; set; }
        public int elevationType { get; set; }
        public bool hasAdministratorsSid { get; set; }
        public int integrityRid { get; set; }
    }
    public static bool RequireStandardEvent(IntPtr retained,uint pid,long creation,string sid,string image) {
        if(sid==null || image==null) return false;
        var state=(EventEvidence)ObserveEventHandle(retained,pid,creation);
        return state.pid==(int)pid && String.Equals(state.image,image,StringComparison.OrdinalIgnoreCase) &&
          String.Equals(state.token.userSid,sid,StringComparison.Ordinal) && !state.token.isElevated &&
          !state.token.hasAdministratorsSid && state.token.elevationType==1 && state.token.integrityRid==8192;
    }

    public static string ProtectionCategory(bool? appContainer,int? restrictingSids) {
        if(!appContainer.HasValue||!restrictingSids.HasValue||restrictingSids.Value<0) return "unknown";
        return appContainer.Value ? "appcontainer" : restrictingSids.Value>0 ? "restricted" : "neither";
    }

    public static string ObserveProtection(IntPtr retained,uint pid,long start) {
        if(retained==IntPtr.Zero||retained==new IntPtr(-1)) return "unknown";
        using(var process=new SafeProcessHandle(retained,false)) {
            if(!SameLiveProcess(process,pid,start)||!OpenProcessToken(process,TokenQuery,out var token)) return "unknown";
            using(token) {
                try {
                    int app=Read(token,Kind.IsAppContainer,(b,l)=>Marshal.ReadInt32(b));
                    int count=Read(token,Kind.RestrictedSids,(b,l)=>{
                        int n=Marshal.ReadInt32(b);
                        int offset=Marshal.OffsetOf<Groups>(nameof(Groups.First)).ToInt32();
                        return n==0 || (n>0 && offset<=l && n<=(l-offset)/Marshal.SizeOf<Entry>()) ? n : -1;
                    });
                    if(!SameLiveProcess(process,pid,start)||(app!=0&&app!=1)) return "unknown";
                    return ProtectionCategory(app==1,count);
                } catch(Win32Exception) { return "unknown"; }
                  catch(InvalidOperationException) { return "unknown"; }
            }
        }
    }

    private static object ObserveRetained(SafeProcessHandle process,uint pid,long start) {
        if(process==null || process.IsInvalid || process.IsClosed)
            throw new InvalidOperationException("No retained process handle");
        if(!SameLiveProcess(process,pid,start))
            throw new InvalidOperationException("Owned process identity changed before observation");
        var image=new StringBuilder(32768); int n=image.Capacity;
        if(!QueryFullProcessImageName(process,0,image,ref n) || n<1 || n>=image.Capacity)
            throw new Win32Exception(Marshal.GetLastWin32Error());
        if(!OpenProcessToken(process,TokenQuery,out var token))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        using(token) {
            string userSid=Read(token,Kind.User,Sid);
            bool isElevated=Read(token,Kind.Elevation,(p,l)=>Marshal.ReadInt32(p)!=0);
            int elevationType=Read(token,Kind.ElevationType,(p,l)=>Marshal.ReadInt32(p));
            bool hasAdministratorsSid=Read(token,Kind.Groups,HasAdmin);
            string integrity=Read(token,Kind.Integrity,Sid);
            if (!integrity.StartsWith("S-1-16-",StringComparison.Ordinal) ||
                !Int32.TryParse(integrity.Substring(7),NumberStyles.None,CultureInfo.InvariantCulture,out int integrityRid))
                throw new InvalidOperationException("Unexpected integrity SID");
            if(!SameLiveProcess(process,pid,start))
                throw new InvalidOperationException("Process retired during observation");
            return new EventEvidence {pid=(int)pid,createdFileTime=start.ToString(CultureInfo.InvariantCulture),image=image.ToString(),
                token=new TokenEvidence {userSid=userSid,isElevated=isElevated,elevationType=elevationType,
                    hasAdministratorsSid=hasAdministratorsSid,integrityRid=integrityRid}};
        }
    }
}
