// Pure controls for x64 ABI and fixed command / synthetic state model only.
// No native API, process, disk, network or actual child-custody effect.
using System;
using System.Collections.Generic;
using System.Text;

public static class HubStockJobPureControls {
    static void Need(bool ok){if(!ok)throw new InvalidOperationException("Stock job pure control refused.");}
    static void Refuse(Action a){bool yes=false;try{a();}catch(InvalidOperationException){yes=true;}Need(yes);}
    static HubStockJobCommand.Context Fixture(){
        return new HubStockJobCommand.Context{
            Workspace=@"D:\work\hub repo",PrivateRoot=@"D:\temp\HubRegistryTimingStockDirectory-123-1",
            NodeDirectory=@"D:\tool cache\node\24.22.0\x64",SystemDirectory=@"C:\Windows\System32",
            ProgramFiles=@"C:\Program Files",ProgramData=@"C:\ProgramData",UserProfile=@"C:\Users\runner",
            ComputerName="TESTHOST",UserDomain="TESTDOMAIN",UserName="runner",
            CachePath=@"D:\temp\HubRegistryTimingStockDirectory-123-1\local-appdata\electron\Cache\abc\electron-v44.5.1-win32-x64.zip"
        };
    }
    static HubStockJobClosureModel Assigned(){
        var m=new HubStockJobClosureModel(4);
        m.FreshJob(0,0,0,0,0);m.Handles(true,true,true,true);m.Suspended(true,true,true,0x00080404);m.Assigned(true,1,1,0);return m;
    }
    static HubStockJobClosureModel Resumed(){var m=Assigned();m.Resume(1);return m;}
    static HubStockJobClosureModel Retired(){var m=Resumed();m.ChildRetired(true,0,true,true,true,true,true);return m;}
    public static void Run(){
        HubStockJobAbi.CheckX64Layout();
        Refuse(HubStockJobAbi.RunDormant);
        Need(HubStockJobCommand.Quote("")=="\"\"");
        Need(HubStockJobCommand.Quote("a b")=="\"a b\"");
        Need(HubStockJobCommand.Quote("a\\")=="\"a\\\\\"");
        Need(HubStockJobCommand.Quote("a\"b")=="\"a\\\"b\"");
        // A slash immediately before a quote is doubled plus one.
        Need(HubStockJobCommand.Quote("a\\\"b")=="\"a\\\\\\\"b\"");
        Refuse(()=>HubStockJobCommand.Quote("bad\0arg"));
        Refuse(()=>HubStockJobCommand.Quote("bad\narg"));
        var c=Fixture();
        var plan=HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockBuild);
        Need(plan.Application==@"D:\tool cache\node\24.22.0\x64\node.exe"&&plan.WorkingDirectory==@"D:\work\hub repo"&&!plan.Metadata);
        Need(plan.CommandLine=="\"D:\\tool cache\\node\\24.22.0\\x64\\node.exe\" \"D:\\tool cache\\node\\24.22.0\\x64\\node_modules\\npm\\bin\\npm-cli.js\" \"run\" \"build\"");
        string[] expected={
            @"APPDATA=D:\temp\HubRegistryTimingStockDirectory-123-1\roaming-appdata",
            "COMPUTERNAME=TESTHOST",
            @"ComSpec=C:\Windows\System32\cmd.exe",
            @"LOCALAPPDATA=D:\temp\HubRegistryTimingStockDirectory-123-1\local-appdata",
            "npm_config_audit=false",
            @"npm_config_cache=D:\temp\HubRegistryTimingStockDirectory-123-1\npm-cache",
            "npm_config_fetch_retries=0","npm_config_fund=false",
            @"npm_config_globalconfig=D:\temp\HubRegistryTimingStockDirectory-123-1\global.npmrc",
            "npm_config_registry=https://registry.npmjs.org/",
            @"npm_config_userconfig=D:\temp\HubRegistryTimingStockDirectory-123-1\user.npmrc",
            @"PATH=D:\tool cache\node\24.22.0\x64;C:\Windows\System32;C:\Windows;C:\Program Files\Git\cmd",
            @"ProgramData=C:\ProgramData",@"ProgramFiles=C:\Program Files","SystemDrive=C:",@"SystemRoot=C:\Windows",
            @"TEMP=D:\temp\HubRegistryTimingStockDirectory-123-1\temp",@"TMP=D:\temp\HubRegistryTimingStockDirectory-123-1\temp",
            "USERDOMAIN=TESTDOMAIN","USERNAME=runner",@"USERPROFILE=C:\Users\runner",@"WINDIR=C:\Windows"
        };
        Need(plan.EnvironmentBlock==String.Join("\0",expected)+"\0\0");
        var dir=HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockDirectory);
        Need(dir.CommandLine=="\"D:\\tool cache\\node\\24.22.0\\x64\\node.exe\" \"scripts/package-windows-portable.mjs\" \"--dir\""&&!dir.Metadata);
        var verify=HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.CacheVerify);
        Need(verify.Metadata&&verify.CommandLine.EndsWith("\""+c.CachePath+"\"",StringComparison.Ordinal));
        Need(HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.CacheResolve).CommandLine.EndsWith("\"resolve\"",StringComparison.Ordinal));
        Need(HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.CacheTypecheck).CommandLine.EndsWith("\"--noEmit\"",StringComparison.Ordinal));
        Need(HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.InstallLock).CommandLine.Contains("\"--ignore-scripts\""));
        Need(HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.NodeVersion).CommandLine.Contains("\\\"v24.22.0\\\""));
        Need(HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockInspect).CommandLine.EndsWith("stock-directory-inspect.active.mts\"",StringComparison.Ordinal));
        c.NodeDirectory=c.PrivateRoot+@"\node-proof\node-verified-24.22.0-x64";
        Need(HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockBuild).Application==c.NodeDirectory+@"\node.exe");
        Refuse(()=>HubStockJobCommand.Encode(c,(HubStockJobCommand.Operation)999));
        c=Fixture();c.NodeDirectory=@"D:\other";Refuse(()=>HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockBuild));
        c=Fixture();c.Workspace=@"D:\work\PROGRA~1";Refuse(()=>HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockBuild));
        c=Fixture();c.PrivateRoot=@"D:\work\hub repo\temp";Refuse(()=>HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockBuild));
        c=Fixture();c.CachePath=@"D:\elsewhere\electron-v44.5.1-win32-x64.zip";Refuse(()=>HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.CacheVerify));
        c=Fixture();c.UserName="bad\0name";Refuse(()=>HubStockJobCommand.Encode(c,HubStockJobCommand.Operation.StockBuild));
        var model=Retired();Need(!model.Qualified&&!model.Refused);model.TreeClosed(3,0,0,true,true,true);Need(model.Qualified);
        model=new HubStockJobClosureModel(4);Refuse(()=>model.Resume(1));Need(model.Refused&&!model.Qualified);Refuse(()=>model.FreshJob(0,0,0,0,0));
        model=new HubStockJobClosureModel(4);Refuse(()=>model.FreshJob(0,0,0,0x2000,0));Need(model.Refused);
        model=new HubStockJobClosureModel(4);model.FreshJob(0,0,0,0,0);Refuse(()=>model.Handles(true,false,true,true));
        model=Assigned();Refuse(()=>model.Resume(2));Need(model.Refused);
        model=Resumed();Refuse(()=>model.Resume(1));Need(model.Refused&&!model.Qualified);
        model=Resumed();Refuse(()=>model.ChildRetired(true,0,true,true,false,true,true));Need(model.Refused);
        model=Retired();Refuse(()=>model.TreeClosed(2,1,0,true,true,true));Need(model.Refused);
        model=Retired();Refuse(()=>model.TreeClosed(5,0,0,true,true,true));Need(model.Refused);
        model=Retired();Refuse(()=>model.TreeClosed(2,0,1,true,true,true));Need(model.Refused);
        model=Retired();Refuse(()=>model.TreeClosed(2,0,0,true,false,true));Need(model.Refused);
        model=Retired();Refuse(()=>model.TreeClosed(2,0,0,true,true,false));Need(model.Refused);
    }
}
