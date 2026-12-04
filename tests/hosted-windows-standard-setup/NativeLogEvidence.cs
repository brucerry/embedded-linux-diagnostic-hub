using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

public static class HubNativeLogEvidence {
    private const int MaxBytes = 1 << 20;
    private static readonly Regex Header = new Regex(
        @"\A\[(?:[0-9]{1,10}:){0,2}[0-9]{4}/[0-9]{6}\.[0-9]{1,9}:(?<level>INFO|WARNING|ERROR|FATAL|VERBOSE[0-9]{1,3}):(?:[A-Za-z0-9_.-]{1,100}[/\\]){0,12}(?<file>[A-Za-z][A-Za-z0-9_.-]{0,79}\.(?:cc|cpp|c|mm|h))(?:\((?<line>[0-9]{1,7})\)|:(?<line>[0-9]{1,7}))\][ \t]+(?<body>[^\r\n]*)\z",
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(30));
    public sealed class Entry {
        public string level {get;set;}
        public string file {get;set;}
        public int line {get;set;}
        public string fingerprint {get;set;}
    }
    public sealed class Result {
        public string state {get;set;}
        public int classified {get;set;}
        public int unknown {get;set;}
        public Entry[] entries {get;set;}
    }
    public static Entry ParseLine(string value) {
        if (value == null || value.Length > 4096) return null;
        var m=Header.Match(value);
        if(!m.Success || !int.TryParse(m.Groups["line"].Value,out var n) || n<=0) return null;
        var file=m.Groups["file"].Value;
        var level=m.Groups["level"].Value;
        var body=m.Groups["body"].Value.TrimEnd(' ','\t');
        var tagged=level+"|"+file+"|"+n+"|"+body;
        return new Entry {level=level,file=file,line=n,fingerprint=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(tagged))).ToLowerInvariant()};
    }
    public static byte[] Snapshot(string filename) {
        if(!File.Exists(filename)) return Array.Empty<byte>();
        if((File.GetAttributes(filename)&FileAttributes.ReparsePoint)!=0)
            throw new InvalidOperationException("Native log cannot be a link.");
        using var f=new FileStream(filename,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
        long size=f.Length;
        if(size<0||size>MaxBytes) throw new InvalidOperationException("Native log exceeded observer bound.");
        byte[] data=new byte[(int)size];
        f.ReadExactly(data);
        return data;
    }
    public static Result After(byte[] before, byte[] after) {
        if(before.Length > after.Length || after.Length>MaxBytes ||
            !after.AsSpan(0,before.Length).SequenceEqual(before))
            return new Result{state="prefix-changed",entries=Array.Empty<Entry>()};
        if(before.Length==after.Length) return new Result{state="no-append",entries=Array.Empty<Entry>()};
        if(before.Length>0&&before[before.Length-1]!=(byte)'\n')
            return new Result{state="partial-prefix",entries=Array.Empty<Entry>()};
        if(after[after.Length-1]!=(byte)'\n')
            return new Result{state="partial-final",entries=Array.Empty<Entry>()};
        string suffix;
        try { suffix=new UTF8Encoding(false,true).GetString(after,before.Length,after.Length-before.Length); }
        catch(DecoderFallbackException) { return new Result{state="invalid-utf8",entries=Array.Empty<Entry>()}; }
        var entries=new List<Entry>();
        int unknown=0, records=0;
        foreach(var row in suffix.Split('\n')) {
            var value=row.TrimEnd('\r').TrimStart('\ufeff');
            if(value.Length==0)continue;
            if(++records>80)return new Result{state="over-bound",entries=Array.Empty<Entry>()};
            var r=ParseLine(value);
            if(r==null)unknown++;else entries.Add(r);
        }
        return new Result{state="append",classified=entries.Count,unknown=unknown,entries=entries.ToArray()};
    }
}
