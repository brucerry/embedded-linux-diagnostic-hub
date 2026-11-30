/** Linux procfs exposes the observer PID first, followed by nested PID namespace IDs. */
export function sandboxedLinuxRendererStatus(status: string, expectedPid: number): boolean {
    if (!Number.isSafeInteger(expectedPid) || expectedPid <= 1) return false;
    const fields = new Map<string, string>();
    const names = new Set(['Pid', 'NStgid', 'NoNewPrivs', 'Seccomp', 'CapEff']);
    for (const line of status.split('\n')) {
        const separator = line.indexOf(':');
        if (separator < 0) continue;
        const name = line.slice(0, separator);
        if (!names.has(name)) continue;
        if (fields.has(name)) return false;
        fields.set(name, line.slice(separator + 1).trim());
    }
    const ids = (fields.get('NStgid') ?? '').split(/\s+/);
    return (
        fields.get('Pid') === String(expectedPid) &&
        ids[0] === String(expectedPid) &&
        ids.every((id) => /^[1-9]\d*$/.test(id)) &&
        fields.get('NoNewPrivs') === '1' &&
        fields.get('Seccomp') === '2' &&
        /^0{16}$/.test(fields.get('CapEff') ?? '')
    );
}
