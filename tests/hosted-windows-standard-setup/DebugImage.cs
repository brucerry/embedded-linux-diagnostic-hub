using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Win32.SafeHandles;

public static class HubDebugImageWitness {
    [StructLayout(LayoutKind.Sequential)]
    private struct Info {
        public uint attributes,creationLow,creationHigh,accessLow,accessHigh,writeLow,writeHigh,
            volume,sizeHigh,sizeLow,links,idHigh,idLow;
        public long Bytes { get { return ((long)sizeHigh<<32) | sizeLow; } }
    }
    [DllImport("kernel32.dll",SetLastError=true)] private static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info i);
    private static Info Read(SafeFileHandle handle,long expectedBytes) {
        Info i;
        if(!GetFileInformationByHandle(handle,out i) || (i.attributes & 0x410)!=0 ||
            i.links!=1 || (i.idHigh==0 && i.idLow==0) || i.Bytes!=expectedBytes)
            throw new InvalidOperationException("image-handle-not-ordinary");
        return i;
    }
    private static bool Same(Info a,Info b) {
        return a.attributes==b.attributes && a.volume==b.volume && a.idHigh==b.idHigh &&
            a.idLow==b.idLow && a.Bytes==b.Bytes && a.links==b.links &&
            a.writeLow==b.writeLow && a.writeHigh==b.writeHigh &&
            a.creationLow==b.creationLow && a.creationHigh==b.creationHigh;
    }
    // Must be called only on hFile from the current owned CREATE_PROCESS_DEBUG_EVENT.
    // Caller alone closes hFile and continues the debug event.
    public static bool Matches(IntPtr hFile,long expectedBytes,string expectedSha) {
        if(hFile==IntPtr.Zero||hFile==new IntPtr(-1)||expectedBytes<=0||expectedBytes>268435456||
            expectedSha==null||!System.Text.RegularExpressions.Regex.IsMatch(expectedSha,@"\A[0-9a-f]{64}\z")) return false;
        using(var h=new SafeFileHandle(hFile,false)) {
            Info a=Read(h,expectedBytes);
            using(var stream=new FileStream(h,FileAccess.Read,65536,false))
            using(var sha=SHA256.Create()) {
                if(stream.Length!=expectedBytes) return false;
                stream.Position=0;
                string got=BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
                Info b=Read(h,expectedBytes);
                return stream.Position==expectedBytes&&Same(a,b)&&String.Equals(got,expectedSha,StringComparison.Ordinal);
            }
        }
    }
}
