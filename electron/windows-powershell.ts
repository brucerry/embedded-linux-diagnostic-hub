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
