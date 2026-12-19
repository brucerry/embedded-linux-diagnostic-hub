using System;
using System.IO;
using System.Text.RegularExpressions;

public static class HubConfirmRelocation {
    // Fixed NSIS standard-user relocation relationship. A matching name alone is insufficient.
    // Pass only the process image observed through the owned event handle.
    private static bool Ordinary(string value) {
        if(value==null || value.Length<4 || value.Length>230 ||
            !Regex.IsMatch(value,@"\A[A-Za-z]:\\[A-Za-z0-9 _~.\\-]+\z") ||
            !String.Equals(Path.GetFullPath(value),value,StringComparison.Ordinal)) return false;
        foreach(string part in value.Substring(3).Split('\\')) {
            if(part.Length==0 || part[0]=='.' || part[0]==' ' ||
                part[part.Length-1]=='.' || part[part.Length-1]==' ') return false;
        }
        return true;
    }
    public static bool IsChildPath(string actualImage,string ownedTemp) {
        if(!OperatingSystem.IsWindows() || !Ordinary(actualImage) || !Ordinary(ownedTemp)) return false;
        string parent=Path.Combine(ownedTemp,"~nsu.tmp");
        if(!String.Equals(Path.GetDirectoryName(actualImage),parent,StringComparison.OrdinalIgnoreCase) ||
            !Regex.IsMatch(Path.GetFileName(actualImage),@"\AUn_[A-Za-z]\.exe\z",RegexOptions.CultureInvariant)) return false;
        for(var d=new DirectoryInfo(parent);d!=null;d=d.Parent) {
            if(!d.Exists || (d.Attributes&FileAttributes.ReparsePoint)!=0) return false;
        }
        var f=new FileInfo(actualImage);
        return f.Exists && (f.Attributes&(FileAttributes.Directory|FileAttributes.ReparsePoint))==0;
    }
}
