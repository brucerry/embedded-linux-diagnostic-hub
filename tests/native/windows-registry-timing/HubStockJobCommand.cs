// Pure fixed stock Node command/environment encoder. No native, OS, filesystem
// or process API. Input strings are lexical only, not proof of held identity.
// The eventual controller must bind each field to exact same-job admitted pins.
using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

public static class HubStockJobCommand {
    public enum Operation {NodeVersion,InstallLock,CacheTypecheck,CacheResolve,CacheVerify,StockBuild,StockDirectory,StockInspect}
    public sealed class Context {
        public string Workspace,PrivateRoot,NodeDirectory,SystemDirectory,ProgramFiles,ProgramData,UserProfile;
        public string ComputerName,UserDomain,UserName,CachePath;
    }
    public sealed class Plan {
        readonly string application,cwd,command,environment;
        readonly bool metadata;
        internal Plan(string a,string w,string c,string e,bool m){application=a;cwd=w;command=c;environment=e;metadata=m;}
        public string Application {get{return application;}}
        public string WorkingDirectory {get{return cwd;}}
        public string CommandLine {get{return command;}}
        // Windows Unicode environment requires an explicit double-NUL block.
        public string EnvironmentBlock {get{return environment;}}
        public bool Metadata {get{return metadata;}}
    }
    static void Need(bool ok){if(!ok)throw new InvalidOperationException("Stock fixed command refused.");}
    static string PathValue(string p){
        Need(p!=null&&p.Length>=4&&p.Length<=240&&p[0]>='A'&&p[0]<='Z'&&p[1]==':'&&p[2]=='\\'&&!p.EndsWith("\\"));
        foreach(string part in p.Substring(3).Split('\\')){
            Need(part.Length>0&&part!="."&&part!=".."&&!part.StartsWith(" ")&&!part.EndsWith(" ")&&!part.EndsWith("."));
            foreach(char c in part)Need(c>=32&&c<=126&&"<>:\"/|?*~;%&!^".IndexOf(c)<0);
            string stem=part.Split('.')[0].TrimEnd();
            Need(!Regex.IsMatch(stem,@"\A(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])\z",RegexOptions.IgnoreCase));
        }
        return p;
    }
    static string IdentityValue(string value){
        Need(value!=null&&value.Length>0&&value.Length<=256&&Regex.IsMatch(value,@"\A[A-Za-z0-9 ._\-]+\z")&&!value.StartsWith(" ")&&!value.EndsWith(" "));
        return value;
    }
    static string Child(string parent,string tail){return PathValue(parent+"\\"+tail);}
    // CRT argument encoding, deliberately quote every argument. No cmd.exe
    // shell expansion is performed by this encoder. The future actual launcher
    // must set lpApplicationName explicitly and pass a writable command buffer.
    internal static string Quote(string arg){
        Need(arg!=null&&arg.Length<=8192&&arg.IndexOf('\0')<0);
        foreach(char c in arg)Need(c=='\t'||(c>=32&&c<=126));
        var b=new StringBuilder();b.Append('"');int slashes=0;
        foreach(char c in arg){
            if(c=='\\'){slashes++;continue;}
            if(c=='"'){b.Append('\\',slashes*2+1);b.Append('"');}
            else {b.Append('\\',slashes);b.Append(c);}
            slashes=0;
        }
        b.Append('\\',slashes*2);b.Append('"');return b.ToString();
    }
    static string BuildLine(string exe,string[] args){
        // argv[0] is a verified ordinary path with no quotes or terminal slash.
        var b=new StringBuilder(Quote(exe));
        foreach(string arg in args){b.Append(' ');b.Append(Quote(arg));}
        Need(b.Length>0&&b.Length<32767);return b.ToString();
    }
    static string BuildEnvironment(Context c,string node,string sys,string root){
        string win=sys.Substring(0,sys.Length-@"\System32".Length);
        var env=new SortedDictionary<string,string>(StringComparer.OrdinalIgnoreCase){
            {"COMPUTERNAME",IdentityValue(c.ComputerName)},{"USERDOMAIN",IdentityValue(c.UserDomain)},{"USERNAME",IdentityValue(c.UserName)},
            {"ProgramFiles",PathValue(c.ProgramFiles)},{"ProgramData",PathValue(c.ProgramData)},{"SystemDrive",sys.Substring(0,2)},{"USERPROFILE",PathValue(c.UserProfile)},
            {"SystemRoot",win},{"WINDIR",win},{"PATH",node+";"+sys+";"+win+";"+Child(c.ProgramFiles,@"Git\cmd")},
            {"ComSpec",Child(sys,"cmd.exe")},{"LOCALAPPDATA",Child(root,"local-appdata")},{"APPDATA",Child(root,"roaming-appdata")},
            {"TEMP",Child(root,"temp")},{"TMP",Child(root,"temp")},{"npm_config_userconfig",Child(root,"user.npmrc")},
            {"npm_config_globalconfig",Child(root,"global.npmrc")},{"npm_config_cache",Child(root,"npm-cache")},
            {"npm_config_registry","https://registry.npmjs.org/"},{"npm_config_fetch_retries","0"},{"npm_config_audit","false"},{"npm_config_fund","false"}
        };
        var b=new StringBuilder();
        foreach(var pair in env){
            Need(pair.Key.Length>0&&pair.Key.IndexOf('=')<0&&pair.Key.IndexOf('\0')<0&&pair.Value.Length>0&&pair.Value.IndexOf('\0')<0);
            b.Append(pair.Key);b.Append('=');b.Append(pair.Value);b.Append('\0');
        }
        b.Append('\0');Need(b.Length>1&&b.Length<=32767);return b.ToString();
    }
    public static Plan Encode(Context c,Operation op){
        Need(c!=null);
        string ws=PathValue(c.Workspace),root=PathValue(c.PrivateRoot),node=PathValue(c.NodeDirectory),sys=PathValue(c.SystemDirectory);
        Need(Regex.IsMatch(sys,@"\A[A-Z]:\\Windows\\System32\z"));
        Need(!String.Equals(ws,root,StringComparison.OrdinalIgnoreCase)&&!root.StartsWith(ws+"\\",StringComparison.OrdinalIgnoreCase)&&!ws.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase));
        Need(node.EndsWith(@"\node\24.22.0\x64",StringComparison.Ordinal)||node==Child(root,@"node-proof\node-verified-24.22.0-x64"));
        string exe=Child(node,"node.exe"),npm=Child(node,@"node_modules\npm\bin\npm-cli.js");
        const string entry="tests/native/windows-registry-timing/electron-cache-entry.mts";
        string[] args;bool meta=false;
        switch(op){
            case Operation.NodeVersion:args=new[]{"-e","if(process.version!==\"v24.22.0\"||process.platform!==\"win32\"||process.arch!==\"x64\")process.exitCode=1"};break;
            case Operation.InstallLock:args=new[]{npm,"ci","--ignore-scripts","--no-audit","--no-fund","--fetch-retries=0","--registry=https://registry.npmjs.org/",
                "--userconfig="+Child(root,"user.npmrc"),"--globalconfig="+Child(root,"global.npmrc"),"--cache="+Child(root,"npm-cache")};break;
            case Operation.CacheTypecheck:args=new[]{Child(ws,@"node_modules\typescript\bin\tsc"),"-p",Child(root,"cache-tsconfig.json"),"--noEmit"};break;
            case Operation.CacheResolve:args=new[]{"--import","tsx",entry,"resolve"};meta=true;break;
            case Operation.CacheVerify:
                string cache=PathValue(c.CachePath);
                Need(cache.StartsWith(Child(root,"local-appdata")+"\\",StringComparison.Ordinal)&&cache.EndsWith(@"\electron-v44.5.1-win32-x64.zip",StringComparison.Ordinal));
                args=new[]{"--import","tsx",entry,"verify",cache};meta=true;break;
            case Operation.StockBuild:args=new[]{npm,"run","build"};break;
            case Operation.StockDirectory:args=new[]{"scripts/package-windows-portable.mjs","--dir"};break;
            case Operation.StockInspect:
                args=new[]{"--import","tsx",Child(ws,@"tests\native\windows-registry-timing\stock-directory-inspect.active.mts")};meta=true;break;
            default:throw new InvalidOperationException("Stock fixed operation refused.");
        }
        return new Plan(exe,ws,BuildLine(exe,args),BuildEnvironment(c,node,sys,root),meta);
    }
    // No inspector typecheck operation is guessed. Exact future private config
    // path and noEmit source preparation must be reviewed before adding it.
}
