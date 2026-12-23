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
export type MaintenanceIdentityStage =
    | 'identity-root'
    | 'identity-image'
    | 'identity-spawn'
    | 'identity-timeout'
    | 'identity-nonzero'
    | 'identity-query'
    | 'identity-module'
    | 'identity-time'
    | 'identity-serialize'
    | 'identity-nonjson'
    | 'identity-shape'
    | 'identity-pid'
    | 'identity-path'
    | 'identity-time-reply'
    | 'identity-absent'
    | 'identity-self-path'
    | 'identity-lock-serialize';

export function maintenanceIdentityFailure(text: string): MaintenanceIdentityStage | undefined {
    switch (text) {
        case 'HUB_IDENTITY_QUERY':
            return 'identity-query';
        case 'HUB_IDENTITY_MODULE':
            return 'identity-module';
        case 'HUB_IDENTITY_TIME':
            return 'identity-time';
        case 'HUB_IDENTITY_SERIALIZE':
            return 'identity-serialize';
        default:
            return undefined;
    }
}

export function windowsMaintenanceIdentityScript(pid: number, diagnostic = false) {
    if (!Number.isSafeInteger(pid) || pid < 1 || pid > 0x7fffffff)
        throw Error('Invalid native process identity.');
    if (diagnostic)
        return (
            '$ErrorActionPreference="Stop";try{$owned=Get-Process -Id ' +
            pid +
            ' -ErrorAction Stop}catch{if($_.FullyQualifiedErrorId -eq "NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand"){Write-Output "null";exit 0};Write-Output "HUB_IDENTITY_QUERY";exit 0};' +
            'try{$module=$owned.MainModule;$executable=$module.FileName;if(!$executable){throw "Unavailable identity"}}catch{Write-Output "HUB_IDENTITY_MODULE";exit 0};' +
            'try{$createdAt=$owned.StartTime.ToUniversalTime().ToString("o",[Globalization.CultureInfo]::InvariantCulture);if(!$createdAt){throw "Unavailable identity"}}catch{Write-Output "HUB_IDENTITY_TIME";exit 0};' +
            'try{[pscustomobject]@{pid=$owned.Id;executable=$executable;createdAt=$createdAt}|ConvertTo-Json -Compress}catch{Write-Output "HUB_IDENTITY_SERIALIZE";exit 0};exit 0'
        );
    return (
        '$ErrorActionPreference="Stop";try{$owned=Get-Process -Id ' +
        pid +
        ' -ErrorAction Stop}catch{if($_.FullyQualifiedErrorId -eq "NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand"){Write-Output "null";exit 0};throw};' +
        '$module=$owned.MainModule;$executable=$module.FileName;$createdAt=$owned.StartTime.ToUniversalTime().ToString("o",[Globalization.CultureInfo]::InvariantCulture);' +
        'if(!$executable -or !$createdAt){throw "Unavailable process identity"};' +
        '[pscustomobject]@{pid=$owned.Id;executable=$executable;createdAt=$createdAt}|ConvertTo-Json -Compress;exit 0'
    );
}

export function parseWindowsMaintenanceIdentity(
    text: string,
    pid: number,
    mark?: (stage: MaintenanceIdentityStage) => void,
) {
    if (!Number.isSafeInteger(pid) || pid < 1 || pid > 0x7fffffff)
        throw Error('Invalid native process identity.');
    mark?.('identity-nonjson');
    if (mark && Buffer.byteLength(text, 'utf8') > 16384)
        throw Error('Invalid native process identity.');
    const value: unknown = JSON.parse(text);
    if (value === null) return null;
    mark?.('identity-shape');
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw Error('Invalid native process identity.');
    const identity = value as { pid?: unknown; executable?: unknown; createdAt?: unknown };
    if (Object.keys(identity).sort().join(',') !== 'createdAt,executable,pid')
        throw Error('Invalid native process identity.');
    mark?.('identity-pid');
    if (identity.pid !== pid) throw Error('Invalid native process identity.');
    mark?.('identity-path');
    if (
        typeof identity.executable !== 'string' ||
        !/^[a-z]:\\[^\\]/i.test(identity.executable) ||
        /[\x00-\x1f\x7f"<>|?*]/.test(identity.executable) ||
        identity.executable.slice(2).includes(':') ||
        path.win32.normalize(identity.executable) !== identity.executable
    )
        throw Error('Invalid native process identity.');
    mark?.('identity-time-reply');
    if (
        typeof identity.createdAt !== 'string' ||
        identity.createdAt.length !== 28 ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}Z$/.test(identity.createdAt) ||
        !Number.isFinite(Date.parse(identity.createdAt))
    )
        throw Error('Invalid native process identity.');
    return { pid, executable: identity.executable, createdAt: identity.createdAt };
}
