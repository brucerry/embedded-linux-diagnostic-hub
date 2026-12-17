using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

public static class HubConfirmProbe {
    private static readonly UnicodeEncoding StrictUtf16 = new UnicodeEncoding(false,false,true);
    private static void Need(bool state) {
        if(!state) throw new InvalidOperationException("Uninstall probe scope rejected.");
    }
    private static bool Eq(string a,string b) {
        return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);
    }
    // Keeps probe admission separate from registry-derived command data. Path, argv and create-event
    // image bytes must independently be admitted by the event coordinator before continuation.
    public static bool ProbeRequest(string image,string ownedTemp,string ownedInstall) {
        if(!OperatingSystem.IsWindows()) return false;
        Need(!String.IsNullOrEmpty(image) && !String.IsNullOrEmpty(ownedTemp) && !String.IsNullOrEmpty(ownedInstall));
        Need(image.Length<=240 && ownedTemp.Length<=160 && ownedInstall.Length<=230);
        Need(Eq(image,Path.GetFullPath(image)) && Eq(ownedTemp,Path.GetFullPath(ownedTemp)) &&
            Eq(ownedInstall,Path.GetFullPath(ownedInstall)));
        Need(Eq(Path.GetFileName(image),"Diagnostic Hub.exe"));
        string payload=Path.GetDirectoryName(image), plugin=Path.GetDirectoryName(payload);
        Need(Eq(Path.GetFileName(payload),"payload") && Eq(Path.GetDirectoryName(plugin),ownedTemp));
        Need(Regex.IsMatch(Path.GetFileName(plugin),@"\Ans[a-zA-Z0-9]{1,24}\.tmp\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant));
        for(var dir=new DirectoryInfo(payload);dir!=null;dir=dir.Parent) {
            Need(dir.Exists && (dir.Attributes&FileAttributes.ReparsePoint)==0);
        }
        var request=new FileInfo(Path.Combine(plugin,"setup-request.ini"));
        Need(request.Exists && (request.Attributes&(FileAttributes.Directory|FileAttributes.ReparsePoint))==0);
        Need(!File.Exists(Path.Combine(plugin,"setup-response.ini")) &&
            !Directory.Exists(Path.Combine(plugin,"setup-response.ini")));
        using(var file=new FileStream(request.FullName,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            Need(file.Length>2 && file.Length<=8192 && file.Length%2==0);
            var bytes=new byte[(int)file.Length];
            file.ReadExactly(bytes);
            Need(file.ReadByte()==-1 && bytes[0]==0xff && bytes[1]==0xfe);
            return MatchBody(StrictUtf16.GetString(bytes,2,bytes.Length-2),
                ownedInstall,Path.Combine(plugin,"Uninstall Diagnostic Hub.exe"));
        }
    }
    public static bool MatchBody(string body,string expectedRoot,string expectedUninstaller) {
        if(body==null||body.Length>4095||expectedRoot==null||expectedUninstaller==null||
           body.IndexOf('\0')>=0||!body.EndsWith("\r\n",StringComparison.Ordinal))return false;
        var rows=body.Split(new[]{"\r\n"},StringSplitOptions.None);
        if(rows.Length!=10||rows[0]!="[setup]"||rows[9]!="")return false;
        var wanted=new Dictionary<string,string>(StringComparer.Ordinal){
            {"operation","probe"},{"root",expectedRoot},{"token",""},{"consent","0"},
            {"startMenu","0"},{"desktop","0"},{"launch","0"},{"uninstaller",expectedUninstaller}
        };
        for(int i=1;i<rows.Length-1;i++){
            int cursor=rows[i].IndexOf('=');
            if(cursor<1||rows[i].IndexOf('\r')>=0||rows[i].IndexOf('\n')>=0)return false;
            string key=rows[i].Substring(0,cursor);
            if(!wanted.TryGetValue(key,out string expected)||
                !String.Equals(rows[i].Substring(cursor+1),expected,StringComparison.Ordinal))return false;
            wanted.Remove(key);
        }
        return wanted.Count==0;
    }
}
