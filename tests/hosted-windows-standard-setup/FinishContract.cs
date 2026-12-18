using System;
public sealed class HubFinishContract {
    private enum Phase { New, ConfirmVerified, RemoveRequested, FinishVerified, FinishRequested, Retired, Failed }
    private Phase phase = Phase.New;
    public bool RecordConfirm(bool ownedUniqueExactConfirmation) {
        if (phase!=Phase.New || !ownedUniqueExactConfirmation) return Refuse();
        phase=Phase.ConfirmVerified; return true;
    }
    public bool RecordRemovePost(bool delivered) {
        if (phase!=Phase.ConfirmVerified || !delivered) return Refuse();
        phase=Phase.RemoveRequested; return true;
    }
    public bool RecordFinish(bool sameOwnedChild, bool retainedProofReady, string title, string body, string button) {
        if (phase!=Phase.RemoveRequested || !sameOwnedChild || !retainedProofReady ||
            !ExactFinish(title,body,button)) return Refuse();
        phase=Phase.FinishVerified; return true;
    }
    public bool RecordFinishPost(bool delivered) {
        if (phase!=Phase.FinishVerified || !delivered) return Refuse();
        phase=Phase.FinishRequested; return true;
    }
    public bool RecordRetirement(int exitCode, bool allGone, bool finalRetentionVerified) {
        if (phase!=Phase.FinishRequested || exitCode!=0 || !allGone || !finalRetentionVerified) return Refuse();
        phase=Phase.Retired; return true;
    }
    public bool Verified => phase==Phase.Retired;
    private bool Refuse(){phase=Phase.Failed;return false;}
    public static bool ExactFinish(string title,string body,string button) {
        return title=="Completing Diagnostic Hub 0.6.0 Uninstall" &&
               body!=null && body.Length<=256 &&
               body.Replace("\r\n","\n")=="Diagnostic Hub 0.6.0 has been uninstalled from your computer.\n\nClick Finish to close Setup." &&
               (button=="Finish" || button=="&Finish");
    }
}
