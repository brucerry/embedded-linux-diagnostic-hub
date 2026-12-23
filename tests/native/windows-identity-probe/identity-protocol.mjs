import path from 'node:path';

// Internal IPC only. Never log a native reply, path, or PID.
const unknown = new Set(['INPUT','OPEN','PID','WAIT','TIME','IMAGE','CLOSE']);
export function parseIdentityProbe({ status, stdout }, expectedPid) {
    if (!Number.isInteger(expectedPid) || expectedPid < 1 || expectedPid > 0x7fffffff ||
        typeof stdout !== 'string' || stdout.length > 131200)
        throw Error('invalid native identity response');
    const line = /^(HUBPI1 [\x20-\x7e]+)\r?\n$/.exec(stdout);
    if (!line || line[0] !== stdout) throw Error('invalid native identity response');
    const [version, state, id, at, encoded, ...extra] = line[1].split(' ');
    if (version !== 'HUBPI1' || extra.length) throw Error('invalid native identity response');
    if (state === 'UNKNOWN' && status === 2 && unknown.has(id) && at === undefined &&
        encoded === undefined) return { state: 'unknown', stage: id };
    if (status !== 0 || id !== String(expectedPid)) throw Error('invalid native identity response');
    if (state === 'ENDED' && at === undefined && encoded === undefined) return { state: 'ended' };
    if (state !== 'LIVE' || !at || !encoded ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$/.test(at) ||
        !/^(?:[0-9a-f]{4}){1,32767}$/.test(encoded))
        throw Error('invalid native identity response');
    const millis = at.slice(0, 23) + 'Z';
    const time = new Date(millis);
    if (!Number.isFinite(time.getTime()) || time.toISOString() !== millis ||
        Number(at.slice(0,4)) < 1601 || at === '1601-01-01T00:00:00.0000000Z')
        throw Error('invalid native identity response');
    // Hex groups carry Windows UTF-16 code units unambiguously and preserve spaces.
    const executable = encoded.replace(/.{4}/g, (group) =>
        String.fromCharCode(Number.parseInt(group, 16)));
    if (!/^[a-z]:\\[^\\]/i.test(executable) ||
        /[\x00-\x1f\x7f"<>|?*]/.test(executable) || executable.slice(2).includes(':') ||
        path.win32.normalize(executable) !== executable ||
        executable.slice(3).split('\\').some((piece) => !piece || /[. ]$/.test(piece)))
        throw Error('invalid native identity response');
    return { state: 'live', identity: { pid: expectedPid, executable, createdAt: at } };
}
