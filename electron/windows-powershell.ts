import path from 'node:path';

/** Windows x64 Setup uses the OS PowerShell, never PATH or the working directory. */
export function windowsPowerShellPath(systemRoot: string | undefined, windir: string | undefined) {
    function canonicalRoot(value: string | undefined) {
        if (
            typeof value !== 'string' ||
            !/^[a-z]:\\[^\\]/i.test(value) ||
            /[\x00-\x1f\x7f"/<>|?*%]/.test(value) ||
            value.slice(2).includes(':')
        )
            throw Error('Windows system directory is unavailable or invalid.');
        // Reject ambiguous names, relative components, aliases and noncanonical separators.
        const root = value.replace(/\\$/, '');
        if (
            path.win32.normalize(root) !== root ||
            root
                .slice(3)
                .split('\\')
                .some((part) => !part || /[. ]$/.test(part))
        )
            throw Error('Windows system directory is unavailable or invalid.');
        return root;
    }
    const root = canonicalRoot(systemRoot);
    if (windir !== undefined && canonicalRoot(windir).toLowerCase() !== root.toLowerCase())
        throw Error('Windows system directory is unavailable or invalid.');
    return path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** Maintenance locks need only process identity, never window state or a C# compiler. */
export function windowsMaintenanceIdentityScript(pid: number) {
    if (!Number.isSafeInteger(pid) || pid < 1 || pid > 0x7fffffff)
        throw Error('Invalid native process identity.');
    return (
        '$ErrorActionPreference="Stop";try{$owned=Get-Process -Id ' +
        pid +
        ' -ErrorAction Stop}catch{if($_.FullyQualifiedErrorId -eq "NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand"){Write-Output "null";exit 0};throw};' +
        '$module=$owned.MainModule;$executable=$module.FileName;$createdAt=$owned.StartTime.ToUniversalTime().ToString("o",[Globalization.CultureInfo]::InvariantCulture);' +
        'if(!$executable -or !$createdAt){throw "Unavailable process identity"};' +
        '[pscustomobject]@{pid=$owned.Id;executable=$executable;createdAt=$createdAt}|ConvertTo-Json -Compress;exit 0'
    );
}

export function parseWindowsMaintenanceIdentity(text: string, pid: number) {
    if (!Number.isSafeInteger(pid) || pid < 1 || pid > 0x7fffffff)
        throw Error('Invalid native process identity.');
    const value: unknown = JSON.parse(text);
    if (value === null) return null;
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw Error('Invalid native process identity.');
    const identity = value as { pid?: unknown; executable?: unknown; createdAt?: unknown };
    if (
        Object.keys(identity).sort().join(',') !== 'createdAt,executable,pid' ||
        identity.pid !== pid ||
        typeof identity.executable !== 'string' ||
        !/^[a-z]:\\[^\\]/i.test(identity.executable) ||
        /[\x00-\x1f\x7f"<>|?*]/.test(identity.executable) ||
        identity.executable.slice(2).includes(':') ||
        path.win32.normalize(identity.executable) !== identity.executable ||
        typeof identity.createdAt !== 'string' ||
        identity.createdAt.length !== 28 ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/.test(identity.createdAt) ||
        !Number.isFinite(Date.parse(identity.createdAt))
    )
        throw Error('Invalid native process identity.');
    return { pid, executable: identity.executable, createdAt: identity.createdAt };
}
