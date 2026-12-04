using System;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

public static class HubKnownWritersTraceStats {
    [StructLayout(LayoutKind.Sequential)]
    struct Wnode {
        public UInt32 BufferSize;
        public UInt32 ProviderId;
        public UInt64 HistoricalContext;
        public Int64 TimeStamp;
        public Guid Guid;
        public UInt32 ClientContext;
        public UInt32 Flags;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Properties {
        public Wnode Wnode;
        public UInt32 BufferSize, MinimumBuffers, MaximumBuffers, MaximumFileSize,
            LogFileMode, FlushTimer, EnableFlags;
        public Int32 AgeLimit;
        public UInt32 NumberOfBuffers, FreeBuffers, EventsLost, BuffersWritten,
            LogBuffersLost, RealTimeBuffersLost;
        public IntPtr LoggerThreadId;
        public UInt32 LogFileNameOffset, LoggerNameOffset;
    }
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern UInt32 ControlTraceW(UInt64 handle, string name, IntPtr properties, UInt32 code);
    public static void VerifyLayout() {
        if (IntPtr.Size!=8 || Marshal.SizeOf<Wnode>()!=48 || Marshal.SizeOf<Properties>()!=120 ||
            Marshal.OffsetOf<Properties>("EventsLost").ToInt32()!=88 ||
            Marshal.OffsetOf<Properties>("LogBuffersLost").ToInt32()!=96 ||
            Marshal.OffsetOf<Properties>("RealTimeBuffersLost").ToInt32()!=100 ||
            Marshal.OffsetOf<Properties>("LogFileNameOffset").ToInt32()!=112 ||
            Marshal.OffsetOf<Properties>("LoggerNameOffset").ToInt32()!=116)
            throw new InvalidOperationException("ETW_PROPERTY_LAYOUT_UNSUPPORTED");
    }
    public static UInt32[] Stop(string name) {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ||
            !Regex.IsMatch(name??"", "^HubKnownWriters-[0-9a-f]{32}$"))
            throw new InvalidOperationException("ETW_OWN_SESSION_NAME_REQUIRED");
        VerifyLayout();
        int size=Marshal.SizeOf<Properties>();
        int total=size+4096;
        IntPtr buffer=Marshal.AllocHGlobal(total);
        try {
            Marshal.Copy(new byte[total],0,buffer,total);
            var p=new Properties();
            p.Wnode.BufferSize=(UInt32)total;
            p.LoggerNameOffset=(UInt32)size;
            p.LogFileNameOffset=(UInt32)(size+2048);
            Marshal.StructureToPtr(p,buffer,false);
            UInt32 code=ControlTraceW(0,name,buffer,1);
            if (code!=0) throw new InvalidOperationException("ETW_NATIVE_STOP_REFUSED_"+code);
            p=Marshal.PtrToStructure<Properties>(buffer);
            return new[]{p.EventsLost,p.LogBuffersLost,p.RealTimeBuffersLost,p.BuffersWritten};
        } finally { Marshal.FreeHGlobal(buffer); }
    }
}
