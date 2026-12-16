using System;
using System.Runtime.InteropServices;
using System.Threading;

// Controller must retire only its owned processes on timeout and not issue a second UIA query.
public static class HubBoundedConfirmQuery {
    public static string Run(SafeHandle retained, long created, IntPtr dialog, string root) {
        if(retained==null||retained.IsClosed||retained.IsInvalid||dialog==IntPtr.Zero) return "window-not-admitted";
        bool referenced=false;
        retained.DangerousAddRef(ref referenced);
        if(!referenced) return "handle-not-retained";
        IntPtr native=retained.DangerousGetHandle();
        string result="unobserved";
        var worker=new Thread(()=>{
            try {
                result=HubConfirmTextWitness.Observe(native,created,dialog,root) ? "page-matched" : "page-unverified";
            } catch(Exception) {
                result="uia-unavailable";
            } finally {
                retained.DangerousRelease();
            }
        });
        bool started=false;
        try {
            worker.IsBackground=true;
            worker.SetApartmentState(ApartmentState.MTA);
            worker.Start();
            started=true;
            return worker.Join(3500) ? result : "uia-timeout";
        } finally {
            if(!started) retained.DangerousRelease();
        }
    }
}
